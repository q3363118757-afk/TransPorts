import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Terminal as TerminalIcon, Plus, X, Maximize2, Minimize2, Trash2, RefreshCw, Send, Copy, Clipboard, CheckSquare } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { showToast } from '../components/Toast.jsx';

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

export default function TerminalView({
  servers,
  settings,
  initialServerId = null,
  onClearInitialServerId,
  isActiveTab = true
}) {
  const terminalFontSize = settings?.terminalFontSize || 14;

  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);
  const [selectedServerId, setSelectedServerId] = useState(servers[0]?.id || '');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);

  // Map of tabId -> { term, fitAddon }
  const terminalInstances = useRef(new Map());
  // Dedicated DOM container per tab so xterm.open() is only ever called once per instance
  const tabContainers = useRef(new Map());

  // Snippets
  const snippets = [
    { label: '进程监控 (htop)', cmd: 'htop\n' },
    { label: '端口占用 (netstat)', cmd: 'netstat -tlpn\n' },
    { label: 'Docker 容器', cmd: 'docker ps\n' },
    { label: '内存使用 (free)', cmd: 'free -h\n' },
    { label: '磁盘空间 (df)', cmd: 'df -h\n' },
    { label: '系统日志 (journalctl)', cmd: 'journalctl -n 50 --no-pager\n' }
  ];

  // Keep selectedServerId synced with loaded servers list
  useEffect(() => {
    if (servers.length === 0) {
      setSelectedServerId('');
    } else if (!selectedServerId || !servers.some((s) => s.id === selectedServerId)) {
      setSelectedServerId(servers[0].id);
    }
  }, [servers, selectedServerId]);

  // Open a new terminal tab for a given server
  const openNewTab = useCallback(
    (srvId) => {
      const server = servers.find((s) => s.id === srvId);
      if (!server) {
        showToast('未找到对应服务器', 'error');
        return;
      }

      const sessionId = `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const newTab = {
        id: sessionId,
        serverId: srvId,
        title: `${server.name}`,
        serverName: server.name,
        host: server.host
      };

      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(sessionId);
    },
    [servers]
  );

  // If passed an initial server to open
  useEffect(() => {
    if (initialServerId && servers.some((s) => s.id === initialServerId)) {
      openNewTab(initialServerId);
      if (onClearInitialServerId) onClearInitialServerId();
    }
  }, [initialServerId, servers, openNewTab, onClearInitialServerId]);

  // Hook global terminal IPC data & close
  useEffect(() => {
    let unsubData = null;
    let unsubClose = null;

    if (window.api?.terminal) {
      unsubData = window.api.terminal.onData((sessionId, data) => {
        const instance = terminalInstances.current.get(sessionId);
        if (instance && instance.term) {
          instance.term.write(data);
        }
      });

      unsubClose = window.api.terminal.onClose((sessionId) => {
        const instance = terminalInstances.current.get(sessionId);
        if (instance && instance.term) {
          instance.term.writeln('\r\n\x1b[31m[SSH 会话已断开或结束，右键可选择“重新连接”]\x1b[0m\r\n');
        }
      });
    }

    return () => {
      if (unsubData) unsubData();
      if (unsubClose) unsubClose();
    };
  }, []);

  // Dynamically apply terminalFontSize setting changes to all open terminals
  useEffect(() => {
    terminalInstances.current.forEach(({ term, fitAddon }) => {
      if (term.options.fontSize !== terminalFontSize) {
        term.options.fontSize = terminalFontSize;
        try {
          fitAddon.fit();
        } catch (e) {}
      }
    });
  }, [terminalFontSize]);

  // Dispose all xterm instances on unmount
  useEffect(() => {
    return () => {
      terminalInstances.current.forEach(({ term }, tabId) => {
        window.api?.terminal?.closeSession(tabId);
        term.dispose();
      });
      terminalInstances.current.clear();
    };
  }, []);

  const fitAndFocusActive = useCallback((tabId) => {
    if (!tabId) return;
    const instance = terminalInstances.current.get(tabId);
    if (!instance) return;
    try {
      instance.fitAddon.fit();
      instance.term.focus();
      window.api?.terminal?.resizeSession(tabId, instance.term.cols, instance.term.rows);
    } catch (e) {}
  }, []);

  // Refit active terminal when switching back to terminal page, changing tab, or toggling fullscreen
  useEffect(() => {
    if (isActiveTab && activeTabId) {
      const timer = setTimeout(() => {
        fitAndFocusActive(activeTabId);
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isActiveTab, activeTabId, isFullscreen, fitAndFocusActive]);

  // Global window resize listener
  useEffect(() => {
    const handleResize = () => {
      if (isActiveTab && activeTabId) {
        fitAndFocusActive(activeTabId);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isActiveTab, activeTabId, fitAndFocusActive]);

  // Global click to dismiss context menu
  useEffect(() => {
    const handleGlobalClick = () => {
      if (contextMenu) setContextMenu(null);
    };
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [contextMenu]);

  const startSessionConnection = useCallback((sessionId, srvId, serverName, host, term) => {
    term.writeln(`\x1b[36mConnecting to ${serverName} (${host})...\x1b[0m\r\n`);
    window.api.terminal
      .createSession(sessionId, srvId, { cols: term.cols || 80, rows: term.rows || 24 })
      .then((res) => {
        if (res && res.error) {
          term.writeln(`\r\n\x1b[31m连接失败: ${res.error}\x1b[0m\r\n`);
        }
      })
      .catch((err) => {
        term.writeln(`\r\n\x1b[31m连接失败: ${getErrorMessage(err)}\x1b[0m\r\n`);
      });
  }, []);

  // Initialize a fresh xterm instance once for each newly created tab inside its own container
  useEffect(() => {
    tabs.forEach((tab) => {
      if (terminalInstances.current.has(tab.id)) return;
      const container = tabContainers.current.get(tab.id);
      if (!container) return;

      const term = new Terminal({
        cursorBlink: true,
        fontFamily: 'JetBrains Mono, Consolas, monospace',
        fontSize: terminalFontSize,
        lineHeight: 1.2,
        theme: {
          background: '#0d1117',
          foreground: '#c9d1d9',
          cursor: '#00d2ff',
          selectionBackground: 'rgba(0, 210, 255, 0.3)',
          black: '#484f58',
          red: '#ff7b72',
          green: '#3fb950',
          yellow: '#d29922',
          blue: '#58a6ff',
          magenta: '#bc8cff',
          cyan: '#39c5cf',
          white: '#b1bac4',
          brightBlack: '#6e7681',
          brightRed: '#ffa198',
          brightGreen: '#56d364',
          brightYellow: '#e3b341',
          brightBlue: '#79c0ff',
          brightMagenta: '#d2a8ff',
          brightCyan: '#56d4dd',
          brightWhite: '#ffffff'
        }
      });

      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);

      container.innerHTML = '';
      term.open(container);
      try {
        fitAddon.fit();
      } catch (e) {}

      // Key event handler for Copy / Paste
      term.attachCustomKeyEventHandler((event) => {
        if ((event.ctrlKey || event.metaKey) && (event.key === 'c' || event.key === 'C')) {
          if (term.hasSelection()) {
            if (event.type === 'keydown') {
              const text = term.getSelection();
              if (window.api?.clipboard?.writeText) {
                window.api.clipboard.writeText(text);
              } else if (navigator.clipboard) {
                navigator.clipboard.writeText(text);
              }
              showToast('已复制选中终端内容', 'info', 1500);
            }
            return false; // Prevent sending SIGINT (^C)
          }
          return true; // Send ^C if no selection
        }

        if ((event.ctrlKey || event.metaKey) && (event.key === 'v' || event.key === 'V')) {
          if (event.type === 'keydown') {
            (async () => {
              let text = '';
              try {
                if (window.api?.clipboard?.readText) {
                  text = await window.api.clipboard.readText();
                } else if (navigator.clipboard) {
                  text = await navigator.clipboard.readText();
                }
              } catch (e) {}

              if (text) {
                window.api.terminal.writeSession(tab.id, text);
              }
            })();
          }
          return false;
        }

        return true;
      });

      // Listen to keystrokes
      term.onData((data) => {
        window.api.terminal.writeSession(tab.id, data);
      });

      // Listen to resize
      term.onResize(({ cols, rows }) => {
        window.api.terminal.resizeSession(tab.id, cols, rows);
      });

      terminalInstances.current.set(tab.id, { term, fitAddon });
      startSessionConnection(tab.id, tab.serverId, tab.serverName, tab.host, term);
      term.focus();
    });
  }, [tabs, terminalFontSize, startSessionConnection]);

  const handleCloseTab = (e, tabId) => {
    e.stopPropagation();
    window.api.terminal.closeSession(tabId);
    const instance = terminalInstances.current.get(tabId);
    if (instance) {
      instance.term.dispose();
      terminalInstances.current.delete(tabId);
    }
    tabContainers.current.delete(tabId);

    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      setActiveTabId(remaining.length > 0 ? remaining[remaining.length - 1].id : null);
    }
  };

  const handleSendSnippet = (cmd) => {
    if (!activeTabId) return;
    window.api.terminal.writeSession(activeTabId, cmd);
  };

  const handleClearTerminal = () => {
    if (!activeTabId) return;
    const inst = terminalInstances.current.get(activeTabId);
    if (inst) {
      inst.term.clear();
    }
    setContextMenu(null);
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    const inst = terminalInstances.current.get(activeTabId);
    const hasSel = inst && inst.term ? inst.term.hasSelection() : false;
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      hasSelection: hasSel
    });
  };

  const handleCopy = async () => {
    const inst = terminalInstances.current.get(activeTabId);
    if (inst && inst.term && inst.term.hasSelection()) {
      const text = inst.term.getSelection();
      if (window.api?.clipboard?.writeText) {
        await window.api.clipboard.writeText(text);
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      showToast('已复制选中内容到剪贴板', 'info', 1500);
    }
    setContextMenu(null);
  };

  const handlePaste = async () => {
    let text = '';
    try {
      if (window.api?.clipboard?.readText) {
        text = await window.api.clipboard.readText();
      } else if (navigator.clipboard) {
        text = await navigator.clipboard.readText();
      }
    } catch (e) {}

    if (text && activeTabId) {
      window.api.terminal.writeSession(activeTabId, text);
    }
    setContextMenu(null);
  };

  const handleSelectAll = () => {
    const inst = terminalInstances.current.get(activeTabId);
    if (inst && inst.term) {
      inst.term.selectAll();
    }
    setContextMenu(null);
  };

  const handleReconnect = () => {
    const inst = terminalInstances.current.get(activeTabId);
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (inst && activeTab) {
      inst.term.writeln('\r\n\x1b[33m正在重新连接 SSH 会话...\x1b[0m\r\n');
      startSessionConnection(activeTabId, activeTab.serverId, activeTab.serverName, activeTab.host, inst.term);
    }
    setContextMenu(null);
  };

  return (
    <div
      className="terminal-view"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        position: isFullscreen ? 'fixed' : 'relative',
        inset: isFullscreen ? 0 : 'auto',
        zIndex: isFullscreen ? 9999 : 'auto',
        background: 'var(--bg-main)',
        padding: isFullscreen ? '10px' : 0
      }}
    >
      <div className="section-header" style={{ marginBottom: isFullscreen ? '10px' : '16px' }}>
        <div>
          <h1 className="section-title">
            <TerminalIcon size={22} color="var(--accent-green)" />
            内置交互式 SSH 终端
          </h1>
          <p className="section-subtitle">
            直接在客户端中与远程服务器建立安全会话，切页不中断；支持 Ctrl+C/V 快捷键与鼠标右键复制粘贴
          </p>
        </div>

        {/* Quick Launch Tab Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {servers.length > 0 && (
            <>
              <select
                className="form-select"
                style={{ width: '180px', padding: '6px 10px', fontSize: '12px' }}
                value={selectedServerId}
                onChange={(e) => setSelectedServerId(e.target.value)}
              >
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.host})
                  </option>
                ))}
              </select>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => openNewTab(selectedServerId || servers[0]?.id)}
              >
                <Plus size={14} /> 新建会话
              </button>
            </>
          )}

          <button
            className="btn btn-secondary btn-icon"
            title={isFullscreen ? '退出全屏' : '全屏终端'}
            onClick={() => setIsFullscreen(!isFullscreen)}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      {tabs.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px 20px', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <TerminalIcon size={44} color="var(--text-dim)" style={{ marginBottom: '16px' }} />
          <h3 style={{ color: '#fff', marginBottom: '8px' }}>尚未打开任何终端会话</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>
            选择一台服务器，开启全彩 ANSI 交互式终端（随时切换其他页面，终端始终保持连接）
          </p>
          {servers.length > 0 ? (
            <button
              className="btn btn-primary"
              onClick={() => openNewTab(selectedServerId || servers[0]?.id)}
            >
              <Plus size={15} /> 立即连接 {servers.find((s) => s.id === selectedServerId)?.name || servers[0]?.name}
            </button>
          ) : (
            <div style={{ fontSize: '12px', color: 'var(--accent-amber)' }}>
              请先在“服务器管理”中配置至少一台服务器
            </div>
          )}
        </div>
      ) : (
        <div className="terminal-view-container" style={{ flex: 1 }}>
          {/* Tab Bar */}
          <div className="terminal-tabs">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  className={`terminal-tab ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveTabId(tab.id)}
                >
                  <TerminalIcon size={12} color={isActive ? 'var(--accent-cyan)' : 'var(--text-dim)'} />
                  <span>{tab.title}</span>
                  <span
                    className="terminal-tab-close"
                    onClick={(e) => handleCloseTab(e, tab.id)}
                    title="关闭此终端会话"
                  >
                    <X size={12} />
                  </span>
                </div>
              );
            })}

            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px', paddingRight: '8px' }}>
              <button
                className="win-btn"
                title="重新连接当前会话"
                onClick={handleReconnect}
              >
                <RefreshCw size={13} />
              </button>
              <button
                className="win-btn"
                title="清空当前终端屏幕"
                onClick={handleClearTerminal}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {/* Per-tab Terminal Canvases */}
          <div
            className="terminal-canvas-wrapper"
            onContextMenu={handleContextMenu}
          >
            {tabs.map((tab) => (
              <div
                key={tab.id}
                ref={(el) => {
                  if (el) {
                    tabContainers.current.set(tab.id, el);
                  }
                }}
                style={{
                  display: tab.id === activeTabId ? 'block' : 'none',
                  width: '100%',
                  height: '100%'
                }}
              />
            ))}
          </div>

          {/* Snippet Bar */}
          <div className="terminal-snippet-bar">
            <span style={{ fontSize: '11px', color: 'var(--text-dim)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Send size={11} /> 常用指令:
            </span>
            {snippets.map((snip) => (
              <button
                key={snip.label}
                className="snippet-chip"
                onClick={() => handleSendSnippet(snip.cmd)}
              >
                {snip.label}
              </button>
            ))}
          </div>

          {/* Right Click Context Menu */}
          {contextMenu && (
            <div
              className="terminal-context-menu"
              style={{
                left: Math.min(contextMenu.x, window.innerWidth - 180),
                top: Math.min(contextMenu.y, window.innerHeight - 200)
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={`ctx-item ${!contextMenu.hasSelection ? 'disabled' : ''}`}
                onClick={handleCopy}
              >
                <Copy size={13} /> 复制 (Ctrl+C)
              </div>
              <div className="ctx-item" onClick={handlePaste}>
                <Clipboard size={13} /> 粘贴 (Ctrl+V)
              </div>
              <div className="ctx-item" onClick={handleSelectAll}>
                <CheckSquare size={13} /> 全选
              </div>
              <div className="ctx-divider" />
              <div className="ctx-item" onClick={handleClearTerminal}>
                <Trash2 size={13} /> 清屏
              </div>
              <div className="ctx-item" onClick={handleReconnect}>
                <RefreshCw size={13} /> 重新连接
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
