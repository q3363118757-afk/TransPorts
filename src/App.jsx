import React, { useState, useEffect, useCallback } from 'react';
import Header from './components/Header.jsx';
import Sidebar from './components/Sidebar.jsx';
import ToastContainer, { showToast } from './components/Toast.jsx';

import TunnelsView from './views/TunnelsView.jsx';
import ServersView from './views/ServersView.jsx';
import RulesView from './views/RulesView.jsx';
import TerminalView from './views/TerminalView.jsx';
import SettingsView from './views/SettingsView.jsx';

const DEFAULT_SETTINGS = {
  theme: 'dark',
  terminalFontSize: 14,
  autoReconnect: true,
  defaultRemoteHost: '127.0.0.1'
};

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

export default function App() {
  const [currentTab, setCurrentTab] = useState('tunnels');
  const [servers, setServers] = useState([]);
  const [rules, setRules] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [tunnelStatuses, setTunnelStatuses] = useState({});
  const [terminalInitialServerId, setTerminalInitialServerId] = useState(null);

  // Load initial data
  const loadData = useCallback(async () => {
    try {
      if (window.api) {
        const [srvList, ruleList, statuses, loadedSettings] = await Promise.all([
          window.api.servers.getServers(),
          window.api.rules.getRules(),
          window.api.tunnels.getStatuses(),
          window.api.settings?.getSettings ? window.api.settings.getSettings() : Promise.resolve(DEFAULT_SETTINGS)
        ]);
        const safeServers = srvList || [];
        const safeRules = ruleList || [];
        setServers(safeServers);
        setRules(safeRules);
        setTunnelStatuses(statuses || {});
        if (loadedSettings) {
          setSettings({ ...DEFAULT_SETTINGS, ...loadedSettings });
        }
        return { servers: safeServers, rules: safeRules };
      }
    } catch (err) {
      console.error('Failed to load data:', err);
    }
    return { servers: [], rules: [] };
  }, []);

  const triggerAutoStartTarget = useCallback(async (target, prefetched = null) => {
    if (!target || !window.api) return;
    // Support both structured `{ kind, id }` and legacy string ruleId
    const normalized = typeof target === 'string' ? { kind: 'rule', id: target } : target;
    if (!normalized.id) return;

    try {
      const ruleList = prefetched?.rules || (await window.api.rules.getRules()) || [];
      const serverList = prefetched?.servers || (await window.api.servers.getServers()) || [];

      if (normalized.kind === 'server') {
        const srv = serverList.find((s) => s.id === normalized.id);
        const srvRules = ruleList.filter((r) => r.serverId === normalized.id);
        if (srvRules.length === 0) {
          showToast(`服务器 [${srv?.name || normalized.id}] 暂无已配置的端口映射`, 'warning');
          return;
        }
        setCurrentTab('tunnels');
        showToast(`正在通过快捷方式批量启动 [${srv?.name || '服务器'}] 的 ${srvRules.length} 组端口转发...`, 'info');
        const res = await window.api.tunnels.startTunnelsBatch(srvRules);
        const okCount = res?.started?.length || 0;
        const failCount = res?.failed?.length || 0;
        if (failCount === 0) {
          showToast(`已成功启动 [${srv?.name || '服务器'}] 全部 ${okCount} 组端口转发（复用单条 SSH 会话）`, 'success', 4500);
        } else {
          showToast(`批量启动完成：成功 ${okCount} 组，失败 ${failCount} 组（${res.failed[0]?.error || ''}）`, okCount > 0 ? 'warning' : 'error', 5000);
        }
        return;
      }

      const targetRule = ruleList.find((r) => r.id === normalized.id);
      if (!targetRule) {
        showToast(`未找到快捷方式对应的转发规则 (${normalized.id})`, 'warning');
        return;
      }
      setCurrentTab('tunnels');
      showToast(`正在通过快捷方式启动 [${targetRule.name}] 端口转发...`, 'info');
      const res = await window.api.tunnels.startTunnel(targetRule);
      if (res && res.error) {
        showToast(`自动启动失败: ${res.error}`, 'error');
      } else {
        showToast(`已成功启动 [${targetRule.name}] 端口转发 :${targetRule.localPort} -> :${targetRule.remotePort}`, 'success');
      }
    } catch (err) {
      showToast(`自动启动失败: ${getErrorMessage(err)}`, 'error');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const loaded = await loadData();
      if (cancelled) return;
      if (window.api?.tunnels?.takePendingAutoStart) {
        try {
          const pendingTarget = await window.api.tunnels.takePendingAutoStart();
          if (!cancelled && pendingTarget) {
            await triggerAutoStartTarget(pendingTarget, loaded);
          }
        } catch (err) {
          console.error('Failed to check pending autostart:', err);
        }
      }
    })();

    let unsubStatus = null;
    let unsubAutoStart = null;

    if (window.api?.tunnels?.onStatusChange) {
      unsubStatus = window.api.tunnels.onStatusChange((statuses) => {
        setTunnelStatuses(statuses || {});
      });
    }

    if (window.api?.tunnels?.onAutoStart) {
      unsubAutoStart = window.api.tunnels.onAutoStart((target) => {
        triggerAutoStartTarget(target);
      });
    }

    return () => {
      cancelled = true;
      if (unsubStatus) unsubStatus();
      if (unsubAutoStart) unsubAutoStart();
    };
  }, [loadData, triggerAutoStartTarget]);

  const activeTunnelsCount = Object.values(tunnelStatuses).filter(
    (t) => t.status === 'running'
  ).length;

  const handleOpenTerminalForServer = (serverId) => {
    setTerminalInitialServerId(serverId);
    setCurrentTab('terminal');
  };

  const handleStartRuleWithServer = async (ruleWithServer) => {
    try {
      const saved = await window.api.rules.saveRule(ruleWithServer);
      await loadData();
      setCurrentTab('tunnels');
      const res = await window.api.tunnels.startTunnel(saved);
      if (res && res.error) {
        showToast(`启动失败: ${res.error}`, 'error');
      } else {
        showToast(`隧道启动成功: :${saved.localPort} -> :${saved.remotePort}`, 'success');
      }
    } catch (err) {
      showToast(`启动失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  return (
    <div className="app-container">
      <Header activeTunnelsCount={activeTunnelsCount} />

      <div className="app-body">
        <Sidebar
          currentTab={currentTab}
          setTab={setCurrentTab}
          activeTunnelsCount={activeTunnelsCount}
          serverCount={servers.length}
        />

        <main className="app-content" style={{ position: 'relative' }}>
          {/* Keep all main views mounted to preserve active terminal sessions and UI state */}
          <div style={{ display: currentTab === 'tunnels' ? 'block' : 'none', height: '100%' }}>
            <TunnelsView
              servers={servers}
              rules={rules}
              settings={settings}
              tunnelStatuses={tunnelStatuses}
              onRefreshRules={loadData}
              onOpenTerminal={handleOpenTerminalForServer}
              onNavigateToServers={() => setCurrentTab('servers')}
            />
          </div>

          <div style={{ display: currentTab === 'servers' ? 'block' : 'none', height: '100%' }}>
            <ServersView
              servers={servers}
              rules={rules}
              onRefresh={loadData}
              onOpenTerminal={handleOpenTerminalForServer}
              onNavigateToTunnels={() => setCurrentTab('tunnels')}
            />
          </div>

          <div style={{ display: currentTab === 'rules' ? 'block' : 'none', height: '100%' }}>
            <RulesView
              rules={rules}
              servers={servers}
              settings={settings}
              onRefreshRules={loadData}
              onStartRuleWithServer={handleStartRuleWithServer}
            />
          </div>

          <div style={{ display: currentTab === 'terminal' ? 'block' : 'none', height: '100%' }}>
            <TerminalView
              servers={servers}
              settings={settings}
              initialServerId={terminalInitialServerId}
              onClearInitialServerId={() => setTerminalInitialServerId(null)}
              isActiveTab={currentTab === 'terminal'}
            />
          </div>

          <div style={{ display: currentTab === 'settings' ? 'block' : 'none', height: '100%' }}>
            <SettingsView
              settings={settings}
              onSettingsChange={setSettings}
            />
          </div>
        </main>
      </div>

      <ToastContainer />
    </div>
  );
}
