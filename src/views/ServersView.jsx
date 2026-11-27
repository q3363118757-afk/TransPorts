import React, { useState } from 'react';
import { Server, Plus, KeyRound, Lock, Terminal, Trash2, Edit3, CheckCircle2, AlertCircle, RefreshCw, FolderOpen, Zap } from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { showToast } from '../components/Toast.jsx';

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

export default function ServersView({ servers, rules = [], onRefresh, onOpenTerminal, onNavigateToTunnels }) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingServer, setEditingServer] = useState(null);

  // Form states
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState('password'); // 'password' | 'key' | 'none'
  const [password, setPassword] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [tag, setTag] = useState('开发环境');
  const [keyFileName, setKeyFileName] = useState('');

  // Testing connection state
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const resetForm = () => {
    setName('');
    setHost('');
    setPort(22);
    setUsername('root');
    setAuthType('password');
    setPassword('');
    setPrivateKey('');
    setPassphrase('');
    setTag('开发环境');
    setKeyFileName('');
    setTestResult(null);
    setEditingServer(null);
  };

  const handleOpenAddModal = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const handleEditServer = (s) => {
    setEditingServer(s);
    setName(s.name || '');
    setHost(s.host || '');
    setPort(s.port || 22);
    setUsername(s.username || 'root');
    setAuthType(s.authType || 'password');
    setPassword(''); // don't fill raw password, if left blank keep previous
    setPrivateKey('');
    setPassphrase('');
    setTag(s.tag || '默认');
    setKeyFileName(s.hasPrivateKey ? '已存储私钥' : '');
    setTestResult(null);
    setIsModalOpen(true);
  };

  const handleSelectKeyFile = async () => {
    try {
      const res = await window.api.servers.selectKeyFile();
      if (res && res.success && res.content) {
        setPrivateKey(res.content);
        setKeyFileName(res.filePath.split(/[/\\]/).pop());
        showToast('私钥文件读取成功', 'success');
      } else if (res && res.error) {
        showToast(`读取私钥失败: ${res.error}`, 'error');
      }
    } catch (err) {
      showToast(`选择文件错误: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleTestConnection = async () => {
    if (!host.trim() || !username.trim()) {
      showToast('请至少填写服务器主机 IP 和用户名', 'warning');
      return;
    }

    setIsTesting(true);
    setTestResult(null);

    const payload = {
      id: editingServer ? editingServer.id : '',
      name: name.trim() || host.trim(),
      host: host.trim(),
      port: parseInt(port, 10) || 22,
      username: username.trim(),
      authType,
      password: password || undefined,
      privateKey: privateKey || undefined,
      passphrase: passphrase || undefined
    };

    try {
      const res = await window.api.servers.testConnection(payload);
      setTestResult(res);
      if (res.success) {
        showToast(res.message || 'SSH 连通成功！', 'success');
      } else {
        showToast(res.message || '连接失败，请检查配置', 'error');
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      setTestResult({ success: false, message: msg });
      showToast(`连接测试发生错误: ${msg}`, 'error');
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveServer = async (e) => {
    e.preventDefault();
    if (!host.trim() || !username.trim()) {
      showToast('请填写完整的主机地址和用户名', 'warning');
      return;
    }

    const parsedPort = parseInt(port, 10);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      showToast('请输入有效的 SSH 端口 (1-65535)', 'warning');
      return;
    }

    const payload = {
      id: editingServer ? editingServer.id : '',
      name: name.trim() || host.trim(),
      host: host.trim(),
      port: parsedPort,
      username: username.trim(),
      authType,
      tag: tag.trim() || '默认'
    };

    if (authType === 'password' && password) {
      payload.password = password;
    }
    if (authType === 'key' && privateKey) {
      payload.privateKey = privateKey;
    }
    if (passphrase) {
      payload.passphrase = passphrase;
    }

    try {
      await window.api.servers.saveServer(payload);
      showToast(editingServer ? '服务器信息已更新' : '服务器已添加', 'success');
      setIsModalOpen(false);
      resetForm();
      if (onRefresh) onRefresh();
    } catch (err) {
      showToast(`保存失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleDeleteServer = async (id, sName) => {
    if (confirm(`确定要删除服务器 "${sName}" 吗？关联的转发隧道可能受到影响。`)) {
      try {
        await window.api.servers.deleteServer(id);
        showToast('服务器已删除', 'info');
        if (onRefresh) onRefresh();
      } catch (err) {
        showToast(`删除失败: ${getErrorMessage(err)}`, 'error');
      }
    }
  };

  return (
    <div className="servers-view">
      <div className="section-header">
        <div>
          <h1 className="section-title">
            <Server size={22} color="var(--accent-purple)" />
            服务器与密钥管理
          </h1>
          <p className="section-subtitle">
            安全存储您的 SSH 服务器凭据与私钥（AES-256-GCM 本地加密），支持连通性测试与快速终端连入
          </p>
        </div>

        <button className="btn btn-primary" onClick={handleOpenAddModal}>
          <Plus size={16} />
          添加服务器
        </button>
      </div>

      {servers.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '50px 20px' }}>
          <div style={{ fontSize: '40px', marginBottom: '14px' }}>🖥️</div>
          <h3 style={{ color: '#fff', marginBottom: '8px' }}>暂无保存的服务器</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>
            添加您的第一个远程服务器，开启便捷的端口转发与内置终端体验
          </p>
          <button className="btn btn-primary" onClick={handleOpenAddModal}>
            <Plus size={15} /> 立即添加
          </button>
        </div>
      ) : (
        <div className="card-grid">
          {servers.map((s) => (
            <div key={s.id} className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(139, 92, 246, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--accent-purple)'
                    }}
                  >
                    <Server size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '15px', color: '#fff', fontWeight: 600 }}>{s.name}</h3>
                    <div style={{ fontSize: '12px', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                      {s.username}@{s.host}:{s.port}
                    </div>
                  </div>
                </div>

                <span
                  style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    borderRadius: '10px',
                    background: 'rgba(255, 255, 255, 0.06)',
                    color: 'var(--text-muted)'
                  }}
                >
                  {s.tag || '默认'}
                </span>
              </div>

              {/* Auth & Mapping Count Badge */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {s.authType === 'none' ? (
                    <>
                      <Zap size={13} color="var(--accent-cyan)" />
                      <span>Tailscale / 免密认证</span>
                    </>
                  ) : s.authType === 'key' ? (
                    <>
                      <KeyRound size={13} color="var(--accent-cyan)" />
                      <span>私钥认证 {s.hasPassphrase && '(含 Passphrase)'}</span>
                    </>
                  ) : (
                    <>
                      <Lock size={13} color="var(--accent-amber)" />
                      <span>密码认证</span>
                    </>
                  )}
                </div>

                {(() => {
                  const cnt = rules.filter((r) => r.serverId === s.id).length;
                  return (
                    <button
                      type="button"
                      className="snippet-chip"
                      style={{ fontSize: '11px', padding: '2px 7px' }}
                      title="前往端口转发管理该服务器的映射"
                      onClick={() => onNavigateToTunnels && onNavigateToTunnels()}
                    >
                      {cnt > 0 ? `${cnt} 组端口映射` : '未配映射'}
                    </button>
                  );
                })()}
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => onOpenTerminal(s.id)}
                >
                  <Terminal size={13} />
                  连接终端
                </button>

                <button
                  className="btn btn-secondary btn-icon"
                  title="编辑服务器"
                  onClick={() => handleEditServer(s)}
                >
                  <Edit3 size={14} />
                </button>

                <button
                  className="btn btn-secondary btn-icon"
                  title="删除服务器"
                  onClick={() => handleDeleteServer(s.id, s.name)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Server Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingServer ? '编辑服务器配置' : '添加新的远程服务器'}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isTesting}
              onClick={handleTestConnection}
              style={{ marginRight: 'auto' }}
            >
              <RefreshCw size={14} className={isTesting ? 'spin' : ''} />
              测试连接
            </button>
            <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={handleSaveServer}>
              保存配置
            </button>
          </>
        }
      >
        <form onSubmit={handleSaveServer}>
          <div className="form-group">
            <label className="form-label">服务器显示名称 *</label>
            <input
              type="text"
              className="form-input"
              placeholder="例如：开发机-Ubuntu 或 生产-Web01"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-row">
            <div className="form-group" style={{ flex: 2 }}>
              <label className="form-label">主机 IP / 域名 *</label>
              <input
                type="text"
                className="form-input"
                placeholder="192.168.1.100 或 vps.example.com"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                required
              />
            </div>

            <div className="form-group" style={{ flex: 1 }}>
              <label className="form-label">SSH 端口</label>
              <input
                type="number"
                className="form-input"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                required
                min={1}
                max={65535}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">登录用户名 *</label>
              <input
                type="text"
                className="form-input"
                placeholder="root"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">分类标签</label>
              <input
                type="text"
                className="form-input"
                placeholder="例如：开发环境、测试集群"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">认证方式</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className={`btn btn-sm ${authType === 'password' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setAuthType('password')}
                style={{ flex: 1 }}
              >
                <Lock size={13} /> 密码认证
              </button>
              <button
                type="button"
                className={`btn btn-sm ${authType === 'key' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setAuthType('key')}
                style={{ flex: 1 }}
              >
                <KeyRound size={13} /> 私钥认证
              </button>
              <button
                type="button"
                className={`btn btn-sm ${authType === 'none' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setAuthType('none')}
                style={{ flex: 1 }}
              >
                <Zap size={13} /> 免密 / Tailscale
              </button>
            </div>
          </div>

          {authType === 'none' ? (
            <div style={{ padding: '12px 14px', background: 'rgba(0, 210, 255, 0.06)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(0, 210, 255, 0.25)', fontSize: '12.5px', color: 'var(--text-main)', marginBottom: '14px', lineHeight: 1.6 }}>
              <div style={{ fontWeight: 600, color: 'var(--accent-cyan)', marginBottom: '4px' }}>⚡ Tailscale SSH / 零信任免密模式</div>
              适用于已配置 Tailscale SSH、网络层白名单或免密登录的主机。连接与端口转发将自动采用免密（None）安全握手。
            </div>
          ) : authType === 'password' ? (
            <div className="form-group">
              <label className="form-label">
                {editingServer ? '修改密码 (留空则保持原密码)' : '服务器密码 *'}
              </label>
              <input
                type="password"
                className="form-input"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          ) : (
            <>
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>
                    {editingServer ? 'SSH 私钥 (留空则保持原私钥)' : 'SSH 私钥内容 *'}
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSelectKeyFile}
                    style={{ fontSize: '11px', padding: '3px 8px' }}
                  >
                    <FolderOpen size={12} /> 从文件导入
                  </button>
                </div>

                {keyFileName && (
                  <div style={{ fontSize: '11px', color: 'var(--accent-cyan)', marginBottom: '6px' }}>
                    已选择文件: {keyFileName}
                  </div>
                )}

                <textarea
                  className="form-textarea"
                  rows={4}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY----- 或 -----BEGIN RSA PRIVATE KEY-----"
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">私钥密码 (Passphrase, 如无请留空)</label>
                <input
                  type="password"
                  className="form-input"
                  placeholder={editingServer?.hasPassphrase ? '已保存 Passphrase（留空保持不变）' : '私钥密码短语（可选）'}
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
              </div>
            </>
          )}

          {/* Test feedback inline */}
          {testResult && (
            <div
              style={{
                marginTop: '12px',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                background: testResult.success ? 'rgba(16, 185, 129, 0.15)' : 'rgba(244, 63, 94, 0.15)',
                border: `1px solid ${testResult.success ? 'rgba(16, 185, 129, 0.3)' : 'rgba(244, 63, 94, 0.3)'}`,
                color: testResult.success ? 'var(--accent-green)' : 'var(--accent-rose)',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              {testResult.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{testResult.message}</span>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
