import React, { useState, useMemo } from 'react';
import {
  Play,
  Square,
  Plus,
  Server,
  Terminal,
  Trash2,
  Edit3,
  Share2,
  ArrowRight,
  RefreshCw,
  Zap,
  Layers,
  LayoutGrid,
  ChevronDown,
  ChevronRight,
  Link2,
  Globe
} from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { showToast } from '../components/Toast.jsx';

const SERVICE_PRESETS = [
  { name: 'MySQL 数据库', localPort: 33060, remotePort: 3306, category: '数据库' },
  { name: 'Redis 缓存', localPort: 16379, remotePort: 6379, category: '数据库' },
  { name: 'PostgreSQL', localPort: 15432, remotePort: 5432, category: '数据库' },
  { name: 'Web 服务', localPort: 8080, remotePort: 8080, category: 'Web' },
  { name: 'Jupyter Notebook', localPort: 18888, remotePort: 8888, category: '开发环境' },
  { name: 'TensorBoard', localPort: 16006, remotePort: 6006, category: '深度学习/AI' },
  { name: 'MongoDB', localPort: 27017, remotePort: 27017, category: '数据库' }
];

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

let draftRowCounter = 1;
function makeDraftRow(defaultRemoteHost, overrides = {}) {
  return {
    key: `row-${draftRowCounter++}`,
    name: '',
    localHost: '127.0.0.1',
    localPort: 8080,
    remoteHost: defaultRemoteHost || '127.0.0.1',
    remotePort: 8080,
    category: '通用',
    ...overrides
  };
}

export default function TunnelsView({
  servers,
  rules,
  settings,
  tunnelStatuses,
  onRefreshRules,
  onOpenTerminal,
  onNavigateToServers
}) {
  const defaultRemoteHost = settings?.defaultRemoteHost || '127.0.0.1';

  const [viewMode, setViewMode] = useState('grouped'); // 'grouped' | 'grid'
  const [showUnbound, setShowUnbound] = useState(false);

  // Batch / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [isStartingMap, setIsStartingMap] = useState({});
  const [isServerBusyMap, setIsServerBusyMap] = useState({});

  // Shared server selector
  const [serverId, setServerId] = useState('');

  // Batch creation rows
  const [batchRows, setBatchRows] = useState(() => [makeDraftRow(defaultRemoteHost)]);
  const [portRangeInput, setPortRangeInput] = useState('');

  // Single-rule edit form state
  const [editName, setEditName] = useState('');
  const [editLocalHost, setEditLocalHost] = useState('127.0.0.1');
  const [editLocalPort, setEditLocalPort] = useState(8080);
  const [editRemoteHost, setEditRemoteHost] = useState(defaultRemoteHost);
  const [editRemotePort, setEditRemotePort] = useState(8080);

  // Group rules by server
  const { serverGroups, serversWithoutRules, unboundRules } = useMemo(() => {
    const serverMap = new Map(servers.map((s) => [s.id, s]));
    const rulesByServer = new Map();
    const unbound = [];

    for (const rule of rules) {
      if (rule.serverId && serverMap.has(rule.serverId)) {
        if (!rulesByServer.has(rule.serverId)) {
          rulesByServer.set(rule.serverId, []);
        }
        rulesByServer.get(rule.serverId).push(rule);
      } else {
        unbound.push(rule);
      }
    }

    const groups = [];
    const emptyServers = [];
    for (const srv of servers) {
      const list = rulesByServer.get(srv.id) || [];
      if (list.length > 0) {
        groups.push({ server: srv, rules: list });
      } else {
        emptyServers.push(srv);
      }
    }

    return {
      serverGroups: groups,
      serversWithoutRules: emptyServers,
      unboundRules: unbound
    };
  }, [servers, rules]);

  // Existing local ports for collision hints
  const usedLocalPorts = useMemo(() => {
    return new Set(rules.filter((r) => r.serverId).map((r) => Number(r.localPort)));
  }, [rules]);

  const pickNextAvailableLocalPort = (preferred, extraUsed = new Set()) => {
    let candidate = Number(preferred) || 8080;
    while ((usedLocalPorts.has(candidate) || extraUsed.has(candidate)) && candidate < 65535) {
      candidate += 1;
    }
    return candidate;
  };

  const handleOpenBatchModal = (preselectedServerId = null) => {
    if (servers.length === 0) {
      showToast('请先在“服务器管理”中添加至少一台远程服务器', 'warning');
      onNavigateToServers();
      return;
    }
    setEditingRule(null);
    setServerId(preselectedServerId || servers[0].id);
    const firstPort = pickNextAvailableLocalPort(8080);
    setBatchRows([
      makeDraftRow(defaultRemoteHost, {
        localPort: firstPort,
        remotePort: 8080
      })
    ]);
    setPortRangeInput('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (rule) => {
    setEditingRule(rule);
    setEditName(rule.name || '');
    setServerId(rule.serverId || (servers[0]?.id || ''));
    setEditLocalHost(rule.localHost || '127.0.0.1');
    setEditLocalPort(rule.localPort);
    setEditRemoteHost(rule.remoteHost || defaultRemoteHost);
    setEditRemotePort(rule.remotePort);
    setIsModalOpen(true);
  };

  const handleAppendPresetRow = (preset) => {
    setBatchRows((prev) => {
      const currentPorts = new Set(prev.map((r) => Number(r.localPort)));
      // Replace the single untouched default empty row if user hasn't customized it
      if (
        prev.length === 1 &&
        !prev[0].name.trim() &&
        Number(prev[0].remotePort) === 8080 &&
        prev[0].category === '通用'
      ) {
        const lp = pickNextAvailableLocalPort(preset.localPort);
        return [
          makeDraftRow(defaultRemoteHost, {
            name: preset.name,
            localPort: lp,
            remotePort: preset.remotePort,
            category: preset.category
          })
        ];
      }
      const lp = pickNextAvailableLocalPort(preset.localPort, currentPorts);
      return [
        ...prev,
        makeDraftRow(defaultRemoteHost, {
          name: preset.name,
          localPort: lp,
          remotePort: preset.remotePort,
          category: preset.category
        })
      ];
    });
  };

  const handleExpandPortRange = () => {
    const trimmed = portRangeInput.trim();
    const match = trimmed.match(/^(\d{1,5})\s*[-~:]\s*(\d{1,5})$/);
    if (!match) {
      showToast('请输入合法的端口段格式，例如 8000-8003', 'warning');
      return;
    }
    const start = parseInt(match[1], 10);
    const end = parseInt(match[2], 10);
    if (start < 1 || end > 65535 || start > end) {
      showToast('端口范围无效，请确保 1 ≤ 起始端口 ≤ 结束端口 ≤ 65535', 'warning');
      return;
    }
    const count = end - start + 1;
    if (count > 20) {
      showToast('单次最多展开 20 个连续端口，请缩小范围', 'warning');
      return;
    }

    setBatchRows((prev) => {
      const isFreshDefault =
        prev.length === 1 &&
        !prev[0].name.trim() &&
        Number(prev[0].remotePort) === 8080 &&
        prev[0].category === '通用';
      const base = isFreshDefault ? [] : prev;
      const existingSet = new Set(base.map((r) => Number(r.localPort)));
      const added = [];
      for (let p = start; p <= end; p++) {
        const lp = pickNextAvailableLocalPort(p, existingSet);
        existingSet.add(lp);
        added.push(
          makeDraftRow(defaultRemoteHost, {
            name: `服务 :${p}`,
            localPort: lp,
            remotePort: p,
            category: '通用'
          })
        );
      }
      return [...base, ...added];
    });
    setPortRangeInput('');
    showToast(`已展开 ${count} 组端口映射`, 'info', 2000);
  };

  const handleAddBlankRow = () => {
    setBatchRows((prev) => {
      const currentPorts = new Set(prev.map((r) => Number(r.localPort)));
      const last = prev[prev.length - 1];
      const nextLocal = pickNextAvailableLocalPort((Number(last?.localPort) || 8080) + 1, currentPorts);
      const nextRemote = Math.min(65535, (Number(last?.remotePort) || 8080) + 1);
      return [
        ...prev,
        makeDraftRow(defaultRemoteHost, {
          localHost: last?.localHost || '127.0.0.1',
          localPort: nextLocal,
          remoteHost: last?.remoteHost || defaultRemoteHost,
          remotePort: nextRemote
        })
      ];
    });
  };

  const handleUpdateDraftRow = (key, field, value) => {
    setBatchRows((prev) => prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const handleRemoveDraftRow = (key) => {
    setBatchRows((prev) => (prev.length <= 1 ? prev : prev.filter((row) => row.key !== key)));
  };

  // Single tunnel controls
  const handleStartTunnel = async (rule) => {
    setIsStartingMap((prev) => ({ ...prev, [rule.id]: true }));
    try {
      const res = await window.api.tunnels.startTunnel(rule);
      if (res && res.error) {
        showToast(`启动失败: ${res.error}`, 'error');
      } else {
        showToast(
          `隧道启动成功: ${rule.localHost || '127.0.0.1'}:${rule.localPort} -> ${rule.remoteHost}:${rule.remotePort}`,
          'success'
        );
      }
    } catch (err) {
      showToast(`启动失败: ${getErrorMessage(err)}`, 'error');
    } finally {
      setIsStartingMap((prev) => ({ ...prev, [rule.id]: false }));
      if (onRefreshRules) onRefreshRules();
    }
  };

  const handleStopTunnel = async (ruleId) => {
    try {
      await window.api.tunnels.stopTunnel(ruleId);
      showToast('隧道已安全停止', 'info');
    } catch (err) {
      showToast(`停止隧道失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  // Batch server-level controls (all ports share 1 SSH connection!)
  const handleStartServerTunnels = async (server, targetRules) => {
    const toStart = targetRules.filter((r) => {
      const st = tunnelStatuses[r.id]?.status;
      return st !== 'running' && st !== 'connecting';
    });
    if (toStart.length === 0) return;

    setIsServerBusyMap((prev) => ({ ...prev, [server.id]: true }));
    try {
      showToast(`正在为 [${server.name}] 启动 ${toStart.length} 组端口映射（复用单条 SSH 会话）...`, 'info', 2500);
      const res = await window.api.tunnels.startTunnelsBatch(toStart);
      const okCount = res?.started?.length || 0;
      const failList = res?.failed || [];
      if (failList.length === 0) {
        showToast(`[${server.name}] 全部 ${okCount} 组端口已启动！`, 'success');
      } else {
        const firstErr = failList[0];
        showToast(
          `[${server.name}] 成功 ${okCount} 组，失败 ${failList.length} 组（${firstErr.ruleName}: ${firstErr.error}）`,
          okCount > 0 ? 'warning' : 'error',
          5000
        );
      }
    } catch (err) {
      showToast(`批量启动失败: ${getErrorMessage(err)}`, 'error');
    } finally {
      setIsServerBusyMap((prev) => ({ ...prev, [server.id]: false }));
      if (onRefreshRules) onRefreshRules();
    }
  };

  const handleStopServerTunnels = async (server) => {
    setIsServerBusyMap((prev) => ({ ...prev, [server.id]: true }));
    try {
      const count = await window.api.tunnels.stopServerTunnels(server.id);
      showToast(`已停止 [${server.name}] 的 ${count} 组端口转发并断开共享 SSH 会话`, 'info');
    } catch (err) {
      showToast(`批量停止失败: ${getErrorMessage(err)}`, 'error');
    } finally {
      setIsServerBusyMap((prev) => ({ ...prev, [server.id]: false }));
    }
  };

  const handleDeleteRule = async (ruleId, rName) => {
    if (confirm(`确定要删除规则 "${rName}" 吗？`)) {
      try {
        await window.api.tunnels.stopTunnel(ruleId);
        await window.api.rules.deleteRule(ruleId);
        showToast('规则已删除', 'info');
        if (onRefreshRules) onRefreshRules();
      } catch (err) {
        showToast(`删除失败: ${getErrorMessage(err)}`, 'error');
      }
    }
  };

  const handleCreateShortcut = async (rule) => {
    try {
      if (!window.api?.shortcuts?.createDesktopShortcut) {
        showToast('桌面快捷方式功能需在桌面客户端中运行', 'warning');
        return;
      }
      showToast(`正在为 [${rule.name}] 生成桌面快捷方式...`, 'info', 2000);
      const res = await window.api.shortcuts.createDesktopShortcut(rule);
      if (res && res.success) {
        showToast(`已成功生成桌面快捷方式！双击桌面图标即可一键启动转发`, 'success', 4500);
      } else {
        showToast(`生成快捷方式失败: ${res?.error || '未知错误'}`, 'error');
      }
    } catch (err) {
      showToast(`操作异常: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleCreateServerShortcut = async (server, ruleCount) => {
    try {
      if (!window.api?.shortcuts?.createServerShortcut) {
        showToast('桌面快捷方式功能需在桌面客户端中运行', 'warning');
        return;
      }
      showToast(`正在为 [${server.name}] 生成整机一键启动快捷方式...`, 'info', 2000);
      const res = await window.api.shortcuts.createServerShortcut(server, ruleCount);
      if (res && res.success) {
        showToast(`已生成 [${server.name}] 整机桌面快捷方式！双击将一次启动全部 ${ruleCount} 组端口`, 'success', 5000);
      } else {
        showToast(`生成快捷方式失败: ${res?.error || '未知错误'}`, 'error');
      }
    } catch (err) {
      showToast(`操作异常: ${getErrorMessage(err)}`, 'error');
    }
  };

  // Submit single edit
  const handleSubmitEditRule = async (e) => {
    e.preventDefault();
    if (!serverId) {
      showToast('请选择目标服务器', 'warning');
      return;
    }

    const parsedLocalPort = parseInt(editLocalPort, 10);
    const parsedRemotePort = parseInt(editRemotePort, 10);
    if (!Number.isInteger(parsedLocalPort) || parsedLocalPort < 1 || parsedLocalPort > 65535) {
      showToast('请输入有效的本地监听端口 (1-65535)', 'warning');
      return;
    }
    if (!Number.isInteger(parsedRemotePort) || parsedRemotePort < 1 || parsedRemotePort > 65535) {
      showToast('请输入有效的远程目标端口 (1-65535)', 'warning');
      return;
    }

    const normalizedLocalHost = editLocalHost.trim() || '127.0.0.1';
    const normalizedRemoteHost = editRemoteHost.trim() || defaultRemoteHost;

    const isRunning = tunnelStatuses[editingRule.id]?.status === 'running';
    if (isRunning) {
      showToast('正在应用新端口配置并重启隧道...', 'info');
      await window.api.tunnels.stopTunnel(editingRule.id);
    }

    const updatedRule = {
      ...editingRule,
      name: editName.trim() || `转发 :${parsedLocalPort} -> ${normalizedRemoteHost}:${parsedRemotePort}`,
      serverId,
      localHost: normalizedLocalHost,
      localPort: parsedLocalPort,
      remoteHost: normalizedRemoteHost,
      remotePort: parsedRemotePort
    };

    try {
      const saved = await window.api.rules.saveRule(updatedRule);
      showToast('端口映射规则已成功更新', 'success');
      setIsModalOpen(false);
      setEditingRule(null);
      if (onRefreshRules) onRefreshRules();
      if (isRunning) {
        handleStartTunnel(saved);
      }
    } catch (err) {
      showToast(`更新规则失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  // Submit batch creation
  const handleSubmitBatchRules = async (autoStartAfterSave = true) => {
    if (!serverId) {
      showToast('请选择目标服务器', 'warning');
      return;
    }

    const seenLocalPorts = new Set();
    const preparedRules = [];

    for (let i = 0; i < batchRows.length; i++) {
      const row = batchRows[i];
      const lp = parseInt(row.localPort, 10);
      const rp = parseInt(row.remotePort, 10);
      if (!Number.isInteger(lp) || lp < 1 || lp > 65535) {
        showToast(`第 ${i + 1} 行本地端口无效 (1-65535)`, 'warning');
        return;
      }
      if (!Number.isInteger(rp) || rp < 1 || rp > 65535) {
        showToast(`第 ${i + 1} 行远程端口无效 (1-65535)`, 'warning');
        return;
      }
      if (seenLocalPorts.has(lp)) {
        showToast(`表单中存在重复的本地监听端口 :${lp}，请调整后再保存`, 'warning');
        return;
      }
      seenLocalPorts.add(lp);

      const lh = (row.localHost || '').trim() || '127.0.0.1';
      const rh = (row.remoteHost || '').trim() || defaultRemoteHost;
      preparedRules.push({
        id: '',
        name: row.name.trim() || `转发 :${lp} -> ${rh}:${rp}`,
        serverId,
        localHost: lh,
        localPort: lp,
        remoteHost: rh,
        remotePort: rp,
        category: row.category || '通用',
        autoStart: false
      });
    }

    try {
      const savedRules = await window.api.rules.saveRulesBatch(preparedRules);
      setIsModalOpen(false);
      if (onRefreshRules) await onRefreshRules();

      if (!autoStartAfterSave) {
        showToast(`已成功保存 ${savedRules.length} 组端口映射`, 'success');
        return;
      }

      const srv = servers.find((s) => s.id === serverId);
      if (savedRules.length === 1) {
        await handleStartTunnel(savedRules[0]);
      } else {
        await handleStartServerTunnels(srv || { id: serverId, name: '服务器' }, savedRules);
      }
    } catch (err) {
      showToast(`批量保存失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  // Detect duplicate ports inside draft form for inline warning
  const draftDuplicatePorts = useMemo(() => {
    const counts = new Map();
    batchRows.forEach((r) => {
      const p = Number(r.localPort);
      if (p) counts.set(p, (counts.get(p) || 0) + 1);
    });
    return new Set([...counts.entries()].filter(([, c]) => c > 1).map(([p]) => p));
  }, [batchRows]);

  const renderFlatCard = (rule) => {
    const statusInfo = tunnelStatuses[rule.id] || { status: 'stopped' };
    const isRunning = statusInfo.status === 'running';
    const isConnecting = statusInfo.status === 'connecting' || isStartingMap[rule.id];
    const isError = statusInfo.status === 'error';
    const server = servers.find((s) => s.id === rule.serverId);
    const localBind = rule.localHost || '127.0.0.1';

    return (
      <div key={rule.id} className="card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              className={`status-dot ${
                isRunning ? 'active' : isConnecting ? 'connecting' : isError ? 'error' : 'stopped'
              }`}
            />
            <span style={{ fontWeight: 600, color: '#fff', fontSize: '15px' }}>{rule.name}</span>
          </div>

          <span
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              borderRadius: 'var(--radius-sm)',
              background: isRunning ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.05)',
              color: isRunning
                ? 'var(--accent-green)'
                : isError
                  ? 'var(--accent-rose)'
                  : isConnecting
                    ? 'var(--accent-amber)'
                    : 'var(--text-dim)',
              border: `1px solid ${isRunning ? 'rgba(16, 185, 129, 0.3)' : 'transparent'}`
            }}
          >
            {isRunning ? '运行中' : isConnecting ? '连接中...' : isError ? '连接异常' : '已停止'}
          </span>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px' }}>
          <Server size={13} />
          <span>
            {server ? `${server.name} (${server.host})` : <em style={{ color: 'var(--accent-rose)' }}>未绑定有效服务器</em>}
          </span>
        </div>

        <div className="port-route" style={{ marginBottom: '16px' }}>
          <div className="port-pill local">
            {localBind}:{rule.localPort}
          </div>
          <div className="port-arrow">
            <ArrowRight size={14} />
          </div>
          <div className="port-pill remote">
            {rule.remoteHost}:{rule.remotePort}
          </div>
        </div>

        {isConnecting && statusInfo.error && (
          <div
            style={{
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.25)',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 12px',
              color: 'var(--accent-amber)',
              fontSize: '12px',
              marginBottom: '14px'
            }}
          >
            {statusInfo.error}
          </div>
        )}

        {isError && (
          <div
            style={{
              background: 'rgba(244, 63, 94, 0.1)',
              border: '1px solid rgba(244, 63, 94, 0.25)',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 12px',
              color: 'var(--accent-rose)',
              fontSize: '12px',
              marginBottom: '14px'
            }}
          >
            {statusInfo.error || '端口可能被占用或 SSH 连接中断'}
          </div>
        )}

        {isRunning && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11px',
              color: 'var(--text-dim)',
              marginBottom: '16px',
              padding: '6px 10px',
              background: 'rgba(0, 0, 0, 0.25)',
              borderRadius: 'var(--radius-sm)'
            }}
          >
            <span>活跃连接: <strong style={{ color: 'var(--accent-cyan)' }}>{statusInfo.activeConnections || 0}</strong></span>
            <span>下行: <strong>{formatBytes(statusInfo.bytesIn)}</strong></span>
            <span>上行: <strong>{formatBytes(statusInfo.bytesOut)}</strong></span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {isRunning || (isConnecting && statusInfo.status === 'connecting') ? (
            <button
              className="btn btn-danger btn-sm"
              style={{ flex: 1 }}
              onClick={() => handleStopTunnel(rule.id)}
            >
              <Square size={13} />
              {isRunning ? '停止转发' : '取消连接'}
            </button>
          ) : (
            <button
              className="btn btn-success btn-sm"
              style={{ flex: 1 }}
              disabled={isConnecting || !server}
              onClick={() => handleStartTunnel(rule)}
            >
              {isConnecting ? <RefreshCw size={13} className="spin" /> : <Play size={13} />}
              启动转发
            </button>
          )}

          {server && (
            <button
              className="btn btn-secondary btn-icon"
              title="打开该服务器的终端"
              onClick={() => onOpenTerminal(server.id)}
            >
              <Terminal size={14} />
            </button>
          )}

          <button
            className="btn btn-secondary btn-icon"
            title="编辑端口映射规则"
            onClick={() => handleOpenEditModal(rule)}
          >
            <Edit3 size={14} />
          </button>

          <button
            className="btn btn-secondary btn-icon"
            title="在桌面创建一键启动快捷方式 (.lnk)"
            onClick={() => handleCreateShortcut(rule)}
          >
            <Share2 size={14} color="var(--accent-cyan)" />
          </button>

          <button
            className="btn btn-secondary btn-icon"
            title="删除此规则"
            onClick={() => handleDeleteRule(rule.id, rule.name)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="tunnels-view">
      <div className="section-header">
        <div>
          <h1 className="section-title">
            <Zap size={22} color="var(--accent-cyan)" />
            本地端口转发 (SSH Tunnel)
          </h1>
          <p className="section-subtitle">
            同一台服务器的多个端口映射自动复用单条 SSH 会话，支持批量配置、整机一键全启与单行微调
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div className="view-mode-toggle" title="切换展示视图">
            <button
              type="button"
              className={`view-mode-btn ${viewMode === 'grouped' ? 'active' : ''}`}
              onClick={() => setViewMode('grouped')}
            >
              <Layers size={13} /> 按服务器分组
            </button>
            <button
              type="button"
              className={`view-mode-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
            >
              <LayoutGrid size={13} /> 平铺视图
            </button>
          </div>

          <button className="btn btn-primary" onClick={() => handleOpenBatchModal(null)}>
            <Plus size={16} />
            新建 / 批量映射
          </button>
        </div>
      </div>

      {rules.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '50px 20px' }}>
          <div style={{ fontSize: '40px', marginBottom: '14px' }}>🚀</div>
          <h3 style={{ color: '#fff', marginBottom: '8px' }}>暂无端口转发规则</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>
            点击“新建 / 批量映射”，可为一台服务器一次性添加多组端口转发
          </p>
          <button className="btn btn-primary" onClick={() => handleOpenBatchModal(null)}>
            <Plus size={15} /> 立即新建
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="card-grid">{rules.map(renderFlatCard)}</div>
      ) : (
        <div className="server-groups-stack">
          {/* Grouped Server Cards */}
          {serverGroups.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '42px 20px' }}>
              <div style={{ fontSize: '36px', marginBottom: '12px' }}>🔗</div>
              <h3 style={{ color: '#fff', marginBottom: '8px' }}>尚未给服务器绑定端口映射</h3>
              <p style={{ color: 'var(--text-muted)', marginBottom: '18px' }}>
                为任意服务器批量添加多组端口映射，所有端口将自动共享 1 条 SSH 加密会话
              </p>
              <button className="btn btn-primary" onClick={() => handleOpenBatchModal(null)}>
                <Plus size={15} /> 为服务器批量添加端口
              </button>
            </div>
          ) : (
            serverGroups.map(({ server, rules: groupRules }) => {
              let runningCount = 0;
              let connectingCount = 0;
              let errorCount = 0;
              let totalConnections = 0;
              let totalBytesIn = 0;
              let totalBytesOut = 0;

              groupRules.forEach((r) => {
                const st = tunnelStatuses[r.id];
                if (st?.status === 'running') {
                  runningCount += 1;
                  totalConnections += st.activeConnections || 0;
                  totalBytesIn += st.bytesIn || 0;
                  totalBytesOut += st.bytesOut || 0;
                } else if (st?.status === 'connecting' || isStartingMap[r.id]) {
                  connectingCount += 1;
                } else if (st?.status === 'error') {
                  errorCount += 1;
                }
              });

              const hasActive = runningCount > 0 || connectingCount > 0;
              const stoppedCount = groupRules.length - runningCount - connectingCount;
              const isBusy = !!isServerBusyMap[server.id];
              const groupDotClass =
                runningCount > 0
                  ? 'active'
                  : connectingCount > 0
                    ? 'connecting'
                    : errorCount > 0
                      ? 'error'
                      : 'stopped';

              return (
                <div key={server.id} className={`card server-group-card ${runningCount > 0 ? 'has-active' : ''}`}>
                  {/* Server Card Header */}
                  <div className="server-group-header">
                    <div className="server-group-identity">
                      <div className="server-group-icon">
                        <Server size={18} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className={`status-dot ${groupDotClass}`} />
                          <span style={{ fontWeight: 700, color: '#fff', fontSize: '15px' }}>{server.name}</span>
                          {server.tag && <span className="server-tag-pill">{server.tag}</span>}
                          <span className="mux-badge" title="同一服务器的多组端口映射共用 1 条 SSH 会话">
                            <Link2 size={11} />
                            {runningCount > 0
                              ? `SSH 复用中 · ${runningCount}/${groupRules.length} 活跃`
                              : `共 ${groupRules.length} 组端口 · 单连接复用`}
                          </span>
                        </div>
                        <div className="server-group-submeta">
                          <span style={{ fontFamily: 'var(--font-mono)' }}>
                            {server.username}@{server.host}:{server.port}
                          </span>
                          {runningCount > 0 && (
                            <>
                              <span className="meta-sep">•</span>
                              <span>
                                活跃连接 <strong style={{ color: 'var(--accent-cyan)' }}>{totalConnections}</strong>
                              </span>
                              <span className="meta-sep">•</span>
                              <span>
                                下行 <strong>{formatBytes(totalBytesIn)}</strong>
                              </span>
                              <span className="meta-sep">•</span>
                              <span>
                                上行 <strong>{formatBytes(totalBytesOut)}</strong>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Batch Controls */}
                    <div className="server-group-actions">
                      {stoppedCount > 0 && (
                        <button
                          className="btn btn-success btn-sm"
                          disabled={isBusy}
                          onClick={() => handleStartServerTunnels(server, groupRules)}
                        >
                          {isBusy ? <RefreshCw size={13} className="spin" /> : <Play size={13} />}
                          {runningCount > 0 ? `启动剩余 (${stoppedCount})` : '一键全启'}
                        </button>
                      )}

                      {hasActive && (
                        <button
                          className="btn btn-danger btn-sm"
                          disabled={isBusy}
                          onClick={() => handleStopServerTunnels(server)}
                        >
                          <Square size={13} />
                          一键全停
                        </button>
                      )}

                      <button
                        className="btn btn-secondary btn-sm"
                        title="为该服务器批量添加更多端口映射"
                        onClick={() => handleOpenBatchModal(server.id)}
                      >
                        <Plus size={13} /> 加端口
                      </button>

                      <button
                        className="btn btn-secondary btn-icon"
                        title="打开该服务器的 SSH 终端"
                        onClick={() => onOpenTerminal(server.id)}
                      >
                        <Terminal size={14} />
                      </button>

                      <button
                        className="btn btn-secondary btn-icon"
                        title={`创建整机桌面一键启动快捷方式（启动全部 ${groupRules.length} 组端口）`}
                        onClick={() => handleCreateServerShortcut(server, groupRules.length)}
                      >
                        <Share2 size={14} color="var(--accent-cyan)" />
                      </button>
                    </div>
                  </div>

                  {/* Port Mapping Rows */}
                  <div className="port-rows-list">
                    {groupRules.map((rule) => {
                      const statusInfo = tunnelStatuses[rule.id] || { status: 'stopped' };
                      const isRunning = statusInfo.status === 'running';
                      const isConnecting = statusInfo.status === 'connecting' || isStartingMap[rule.id];
                      const isError = statusInfo.status === 'error';
                      const localBind = rule.localHost || '127.0.0.1';
                      const isLanBind = localBind === '0.0.0.0';

                      return (
                        <div key={rule.id} className={`port-row-item ${isRunning ? 'running' : isError ? 'error' : ''}`}>
                          <div className="port-row-main">
                            <span
                              className={`status-dot ${
                                isRunning ? 'active' : isConnecting ? 'connecting' : isError ? 'error' : 'stopped'
                              }`}
                            />

                            <div className="port-row-name" title={rule.name}>
                              {rule.name}
                            </div>

                            <div className="port-row-route">
                              <span className="port-pill local">
                                {isLanBind && <Globe size={11} style={{ marginRight: '4px', verticalAlign: '-1px' }} />}
                                {localBind}:{rule.localPort}
                              </span>
                              <ArrowRight size={13} color="var(--text-dim)" />
                              <span className="port-pill remote">
                                {rule.remoteHost}:{rule.remotePort}
                              </span>
                            </div>

                            <div className="port-row-metrics">
                              {isRunning ? (
                                <>
                                  <span>
                                    连接 <strong style={{ color: 'var(--accent-cyan)' }}>{statusInfo.activeConnections || 0}</strong>
                                  </span>
                                  <span>↓ {formatBytes(statusInfo.bytesIn)}</span>
                                  <span>↑ {formatBytes(statusInfo.bytesOut)}</span>
                                </>
                              ) : isConnecting ? (
                                <span style={{ color: 'var(--accent-amber)' }}>
                                  {statusInfo.error || '正在建立连接...'}
                                </span>
                              ) : isError ? (
                                <span style={{ color: 'var(--accent-rose)' }} title={statusInfo.error || ''}>
                                  {statusInfo.error || '连接异常'}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-dim)' }}>已停止</span>
                              )}
                            </div>
                          </div>

                          <div className="port-row-actions">
                            {isRunning || (isConnecting && statusInfo.status === 'connecting') ? (
                              <button
                                className="btn btn-danger btn-icon"
                                title={isRunning ? '停止该端口' : '取消连接'}
                                onClick={() => handleStopTunnel(rule.id)}
                              >
                                <Square size={12} />
                              </button>
                            ) : (
                              <button
                                className="btn btn-success btn-icon"
                                title="单独启动该端口"
                                disabled={isConnecting}
                                onClick={() => handleStartTunnel(rule)}
                              >
                                {isConnecting ? <RefreshCw size={12} className="spin" /> : <Play size={12} />}
                              </button>
                            )}

                            <button
                              className="btn btn-secondary btn-icon"
                              title="编辑此映射"
                              onClick={() => handleOpenEditModal(rule)}
                            >
                              <Edit3 size={13} />
                            </button>

                            <button
                              className="btn btn-secondary btn-icon"
                              title="为此端口创建单独桌面快捷方式"
                              onClick={() => handleCreateShortcut(rule)}
                            >
                              <Share2 size={13} color="var(--accent-cyan)" />
                            </button>

                            <button
                              className="btn btn-secondary btn-icon"
                              title="删除此映射"
                              onClick={() => handleDeleteRule(rule.id, rule.name)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}

          {/* Servers that currently have 0 rules */}
          {serversWithoutRules.length > 0 && (
            <div className="empty-servers-bar">
              <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 500 }}>
                尚未配置映射的服务器：
              </span>
              {serversWithoutRules.map((srv) => (
                <button
                  key={srv.id}
                  type="button"
                  className="snippet-chip"
                  onClick={() => handleOpenBatchModal(srv.id)}
                >
                  + {srv.name} ({srv.host})
                </button>
              ))}
            </div>
          )}

          {/* Unbound / preset rules collapsible */}
          {unboundRules.length > 0 && (
            <div className="unbound-rules-section">
              <button
                type="button"
                className="unbound-toggle-btn"
                onClick={() => setShowUnbound((v) => !v)}
              >
                {showUnbound ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>未绑定服务器的规则 / 模板 ({unboundRules.length})</span>
                <span style={{ fontSize: '11px', color: 'var(--text-dim)', marginLeft: '6px' }}>
                  可点编辑指定服务器，或前往“规则记忆库”一键部署
                </span>
              </button>

              {showUnbound && (
                <div className="card-grid" style={{ marginTop: '12px' }}>
                  {unboundRules.map(renderFlatCard)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Batch Creation / Single Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingRule(null);
        }}
        width={editingRule ? '560px' : '760px'}
        title={editingRule ? '编辑端口映射规则' : '批量新建本地端口转发 (SSH -L)'}
        footer={
          editingRule ? (
            <>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingRule(null);
                }}
              >
                取消
              </button>
              <button className="btn btn-primary" onClick={handleSubmitEditRule}>
                保存更改
              </button>
            </>
          ) : (
            <>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingRule(null);
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleSubmitBatchRules(false)}
              >
                仅保存 ({batchRows.length} 组)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleSubmitBatchRules(true)}
              >
                <Play size={14} />
                保存并全部启动 ({batchRows.length} 组)
              </button>
            </>
          )
        }
      >
        {editingRule ? (
          <form onSubmit={handleSubmitEditRule}>
            {tunnelStatuses[editingRule.id]?.status === 'running' && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(0, 210, 255, 0.12)',
                  border: '1px solid rgba(0, 210, 255, 0.25)',
                  color: 'var(--accent-cyan)',
                  fontSize: '12px'
                }}
              >
                💡 提示：该隧道当前正在运行中，保存修改后将自动重启隧道以生效新端口。
              </div>
            )}

            <div className="form-group">
              <label className="form-label">选择目标服务器 *</label>
              <select
                className="form-select"
                value={serverId}
                onChange={(e) => setServerId(e.target.value)}
                required
              >
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.username}@{s.host}:{s.port})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">规则名称</label>
              <input
                type="text"
                className="form-input"
                placeholder="例如：开发机 MySQL 或 测试环境 Redis"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">本地监听地址</label>
                <select
                  className="form-select"
                  value={editLocalHost}
                  onChange={(e) => setEditLocalHost(e.target.value)}
                >
                  <option value="127.0.0.1">127.0.0.1（仅本机）</option>
                  <option value="0.0.0.0">0.0.0.0（允许局域网访问）</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">本地监听端口 *</label>
                <input
                  type="number"
                  className="form-input"
                  value={editLocalPort}
                  onChange={(e) => setEditLocalPort(e.target.value)}
                  required
                  min={1}
                  max={65535}
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">远程服务主机地址</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder={defaultRemoteHost}
                  value={editRemoteHost}
                  onChange={(e) => setEditRemoteHost(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">远程目标端口 *</label>
                <input
                  type="number"
                  className="form-input"
                  value={editRemotePort}
                  onChange={(e) => setEditRemotePort(e.target.value)}
                  required
                  min={1}
                  max={65535}
                />
              </div>
            </div>
          </form>
        ) : (
          <div>
            {/* Target Server */}
            <div className="form-group">
              <label className="form-label">目标服务器（以下端口将共享同一条 SSH 会话）*</label>
              <select
                className="form-select"
                value={serverId}
                onChange={(e) => setServerId(e.target.value)}
                required
              >
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.username}@{s.host}:{s.port})
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Presets + Range Expand */}
            <div className="batch-quick-tools">
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ marginBottom: '6px' }}>
                  点击常用服务快速追加一行
                </label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {SERVICE_PRESETS.map((p) => (
                    <button
                      type="button"
                      key={p.name}
                      className="snippet-chip"
                      onClick={() => handleAppendPresetRow(p)}
                    >
                      +{p.name} (:{p.remotePort})
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: 1, padding: '6px 10px', fontSize: '12px' }}
                  placeholder="批量展开连续端口段，例如输入 8000-8003"
                  value={portRangeInput}
                  onChange={(e) => setPortRangeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleExpandPortRange();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExpandPortRange}
                >
                  展开端口段
                </button>
              </div>
            </div>

            {/* Dynamic Multi-Row Port List */}
            <div className="batch-rows-header">
              <span>规则名称</span>
              <span>本地监听</span>
              <span>本地端口</span>
              <span>远程主机</span>
              <span>远程端口</span>
              <span />
            </div>

            <div className="batch-rows-scroll">
              {batchRows.map((row) => {
                const lpNum = Number(row.localPort);
                const isDup = draftDuplicatePorts.has(lpNum);
                const isUsed = usedLocalPorts.has(lpNum);
                return (
                  <div key={row.key} className={`batch-port-row ${isDup ? 'conflict' : ''}`}>
                    <input
                      type="text"
                      className="form-input batch-input"
                      placeholder="自动命名"
                      value={row.name}
                      onChange={(e) => handleUpdateDraftRow(row.key, 'name', e.target.value)}
                    />

                    <select
                      className="form-select batch-input"
                      value={row.localHost}
                      onChange={(e) => handleUpdateDraftRow(row.key, 'localHost', e.target.value)}
                      title="本地监听地址"
                    >
                      <option value="127.0.0.1">127.0.0.1</option>
                      <option value="0.0.0.0">0.0.0.0</option>
                    </select>

                    <input
                      type="number"
                      className="form-input batch-input"
                      style={{
                        borderColor: isDup
                          ? 'var(--accent-rose)'
                          : isUsed
                            ? 'var(--accent-amber)'
                            : undefined
                      }}
                      title={
                        isDup
                          ? '表单中本地端口重复'
                          : isUsed
                            ? '已有规则使用该本地端口（若不同时运行可忽略）'
                            : '本地监听端口'
                      }
                      value={row.localPort}
                      onChange={(e) => handleUpdateDraftRow(row.key, 'localPort', e.target.value)}
                      min={1}
                      max={65535}
                    />

                    <input
                      type="text"
                      className="form-input batch-input"
                      value={row.remoteHost}
                      onChange={(e) => handleUpdateDraftRow(row.key, 'remoteHost', e.target.value)}
                      placeholder={defaultRemoteHost}
                    />

                    <input
                      type="number"
                      className="form-input batch-input"
                      value={row.remotePort}
                      onChange={(e) => handleUpdateDraftRow(row.key, 'remotePort', e.target.value)}
                      min={1}
                      max={65535}
                    />

                    <button
                      type="button"
                      className="btn btn-secondary btn-icon"
                      style={{ width: '30px', height: '30px' }}
                      disabled={batchRows.length <= 1}
                      title="移除此行"
                      onClick={() => handleRemoveDraftRow(row.key)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '12px' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddBlankRow}>
                <Plus size={13} /> 再加一行映射
              </button>

              <span style={{ fontSize: '12px', color: draftDuplicatePorts.size > 0 ? 'var(--accent-rose)' : 'var(--text-dim)' }}>
                {draftDuplicatePorts.size > 0
                  ? `⚠️ 本地端口 ${[...draftDuplicatePorts].join(', ')} 重复，请修改`
                  : `共 ${batchRows.length} 组端口，启动时自动复用 1 条 SSH 连接`}
              </span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
