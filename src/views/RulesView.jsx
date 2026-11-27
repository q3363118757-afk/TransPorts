import React, { useState } from 'react';
import { BookmarkCheck, Plus, Search, ArrowRight, Play, Trash2 } from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { showToast } from '../components/Toast.jsx';

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

export default function RulesView({ rules, servers, settings, onRefreshRules, onStartRuleWithServer }) {
  const defaultRemoteHost = settings?.defaultRemoteHost || '127.0.0.1';

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('全部');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeployModalOpen, setIsDeployModalOpen] = useState(false);
  const [ruleToDeploy, setRuleToDeploy] = useState(null);
  const [targetServerId, setTargetServerId] = useState('');

  // Form states for new rule
  const [name, setName] = useState('');
  const [localPort, setLocalPort] = useState(8080);
  const [remoteHost, setRemoteHost] = useState(defaultRemoteHost);
  const [remotePort, setRemotePort] = useState(8080);
  const [category, setCategory] = useState('数据库');

  const categories = ['全部', '数据库', '开发环境', 'Web', '深度学习/AI', '通用'];

  const filteredRules = rules.filter((r) => {
    const matchesSearch =
      (r.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.localPort.toString().includes(searchTerm) ||
      r.remotePort.toString().includes(searchTerm);

    const matchesCategory = selectedCategory === '全部' || r.category === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  const handleOpenNewModal = () => {
    setName('');
    setLocalPort(8080);
    setRemoteHost(defaultRemoteHost);
    setRemotePort(8080);
    setCategory('数据库');
    setIsModalOpen(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    const parsedLocalPort = parseInt(localPort, 10);
    const parsedRemotePort = parseInt(remotePort, 10);
    if (!Number.isInteger(parsedLocalPort) || parsedLocalPort < 1 || parsedLocalPort > 65535) {
      showToast('请输入有效的本地端口 (1-65535)', 'warning');
      return;
    }
    if (!Number.isInteger(parsedRemotePort) || parsedRemotePort < 1 || parsedRemotePort > 65535) {
      showToast('请输入有效的远程端口 (1-65535)', 'warning');
      return;
    }

    const payload = {
      id: '',
      serverId: '',
      name: name.trim() || `模板 :${parsedLocalPort} -> :${parsedRemotePort}`,
      localPort: parsedLocalPort,
      remoteHost: remoteHost.trim() || defaultRemoteHost,
      remotePort: parsedRemotePort,
      category: category.trim() || '通用',
      autoStart: false
    };

    try {
      await window.api.rules.saveRule(payload);
      showToast('规则已成功添加至记忆库', 'success');
      setIsModalOpen(false);
      if (onRefreshRules) onRefreshRules();
    } catch (err) {
      showToast(`保存失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleDeleteRule = async (id) => {
    try {
      await window.api.rules.deleteRule(id);
      showToast('规则已从记忆库移除', 'info');
      if (onRefreshRules) onRefreshRules();
    } catch (err) {
      showToast(`删除失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleDeployClick = (rule) => {
    if (servers.length === 0) {
      showToast('暂无可用服务器，请先添加服务器', 'warning');
      return;
    }
    setRuleToDeploy(rule);
    setTargetServerId(rule.serverId && servers.some((s) => s.id === rule.serverId) ? rule.serverId : servers[0].id);
    setIsDeployModalOpen(true);
  };

  const handleConfirmDeploy = async () => {
    if (!ruleToDeploy || !targetServerId) return;
    // Clone with a fresh ID if deploying an unbound template or deploying to a different server,
    // so existing template / other server's rule is never overwritten.
    const shouldClone = !ruleToDeploy.serverId || ruleToDeploy.serverId !== targetServerId;
    const ruleWithServer = {
      ...ruleToDeploy,
      id: shouldClone ? '' : ruleToDeploy.id,
      serverId: targetServerId,
      createdAt: shouldClone ? '' : ruleToDeploy.createdAt,
      lastUsedAt: shouldClone ? null : ruleToDeploy.lastUsedAt
    };
    setIsDeployModalOpen(false);
    onStartRuleWithServer(ruleWithServer);
  };

  return (
    <div className="rules-view">
      <div className="section-header">
        <div>
          <h1 className="section-title">
            <BookmarkCheck size={22} color="var(--accent-cyan)" />
            规则记忆库与模板
          </h1>
          <p className="section-subtitle">
            智能记忆所有端口映射规则与常用服务配置，支持一键选取并快速部署至指定服务器
          </p>
        </div>

        <button className="btn btn-primary" onClick={handleOpenNewModal}>
          <Plus size={16} />
          新建记忆规则
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '20px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
          {categories.map((cat) => (
            <button
              key={cat}
              className={`btn btn-sm ${selectedCategory === cat ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative', minWidth: '240px' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }}
          />
          <input
            type="text"
            className="form-input"
            placeholder="搜索规则名称、端口..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ paddingLeft: '34px' }}
          />
        </div>
      </div>

      {filteredRules.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '40px 20px' }}>
          <BookmarkCheck size={36} color="var(--text-dim)" style={{ marginBottom: '12px' }} />
          <h3 style={{ color: '#fff', marginBottom: '6px' }}>未匹配到规则</h3>
          <p style={{ color: 'var(--text-muted)' }}>尝试更换搜索关键词或新建一个映射规则</p>
        </div>
      ) : (
        <div className="card-grid">
          {filteredRules.map((rule) => (
            <div key={rule.id} className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <h3 style={{ fontSize: '15px', color: '#fff', fontWeight: 600 }}>{rule.name}</h3>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(0, 210, 255, 0.1)',
                    color: 'var(--accent-cyan)'
                  }}
                >
                  {rule.category || '通用'}
                </span>
              </div>

              {/* Port visual */}
              <div className="port-route" style={{ marginBottom: '14px' }}>
                <div className="port-pill local">
                  :{rule.localPort}
                </div>
                <div className="port-arrow">
                  <ArrowRight size={14} />
                </div>
                <div className="port-pill remote">
                  {rule.remoteHost}:{rule.remotePort}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-dim)', marginBottom: '16px' }}>
                <span>创建时间: {rule.createdAt ? rule.createdAt.slice(0, 10) : '预设'}</span>
                {rule.lastUsedAt && (
                  <span>最近使用: {rule.lastUsedAt.slice(0, 10)}</span>
                )}
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => handleDeployClick(rule)}
                >
                  <Play size={13} />
                  一键映射到服务器
                </button>

                <button
                  className="btn btn-secondary btn-icon"
                  title="删除记忆"
                  onClick={() => handleDeleteRule(rule.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* New Rule Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="新建记忆规则模板"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={handleSaveRule}>
              保存至记忆库
            </button>
          </>
        }
      >
        <form onSubmit={handleSaveRule}>
          <div className="form-group">
            <label className="form-label">规则名称 *</label>
            <input
              type="text"
              className="form-input"
              placeholder="例如：开发用 Redis 或 PostgreSQL 5432"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">本地监听端口 *</label>
              <input
                type="number"
                className="form-input"
                value={localPort}
                onChange={(e) => setLocalPort(e.target.value)}
                required
                min={1024}
                max={65535}
              />
            </div>

            <div className="form-group">
              <label className="form-label">远程目标端口 *</label>
              <input
                type="number"
                className="form-input"
                value={remotePort}
                onChange={(e) => setRemotePort(e.target.value)}
                required
                min={1}
                max={65535}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">远程服务主机地址 (默认 {defaultRemoteHost})</label>
            <input
              type="text"
              className="form-input"
              value={remoteHost}
              onChange={(e) => setRemoteHost(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">分类标签</label>
            <select
              className="form-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.filter((c) => c !== '全部').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </form>
      </Modal>

      {/* Deploy to Server Modal */}
      <Modal
        isOpen={isDeployModalOpen}
        onClose={() => setIsDeployModalOpen(false)}
        title="选择目标服务器以启动转发"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setIsDeployModalOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={handleConfirmDeploy}>
              确定并启动
            </button>
          </>
        }
      >
        <div>
          {ruleToDeploy && (
            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                即将为以下规则建立 SSH 隧道：
              </div>
              <div className="port-route">
                <strong>{ruleToDeploy.name}</strong>
                <div style={{ marginLeft: 'auto' }}>
                  :{ruleToDeploy.localPort} {'->'} {ruleToDeploy.remoteHost}:{ruleToDeploy.remotePort}
                </div>
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">选择目标服务器 *</label>
            <select
              className="form-select"
              value={targetServerId}
              onChange={(e) => setTargetServerId(e.target.value)}
            >
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.username}@{s.host}:{s.port})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}
