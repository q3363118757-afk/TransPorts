import React, { useState, useEffect } from 'react';
import { Settings, Download, Upload, Shield, Check } from 'lucide-react';
import { showToast } from '../components/Toast.jsx';

function getErrorMessage(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

export default function SettingsView({ settings: propSettings, onSettingsChange }) {
  const [settings, setSettings] = useState(
    propSettings || {
      theme: 'dark',
      terminalFontSize: 14,
      autoReconnect: true,
      defaultRemoteHost: '127.0.0.1'
    }
  );

  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (propSettings) {
      setSettings(propSettings);
    }
  }, [propSettings]);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const s = await window.api.settings.getSettings();
      if (s) setSettings(s);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSave = async () => {
    const clampedFontSize = Math.min(28, Math.max(10, parseInt(settings.terminalFontSize, 10) || 14));
    const normalized = {
      ...settings,
      terminalFontSize: clampedFontSize,
      defaultRemoteHost: (settings.defaultRemoteHost || '').trim() || '127.0.0.1'
    };

    setIsSaving(true);
    try {
      const saved = await window.api.settings.saveSettings(normalized);
      const finalSettings = saved || normalized;
      setSettings(finalSettings);
      if (onSettingsChange) onSettingsChange(finalSettings);
      showToast('设置已成功保存', 'success');
    } catch (err) {
      showToast(`保存失败: ${getErrorMessage(err)}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportData = async () => {
    try {
      if (window.api?.backup?.exportToFile) {
        const res = await window.api.backup.exportToFile();
        if (res && res.success) {
          showToast(`配置备份已保存至: ${res.filePath}`, 'success', 4500);
        }
        return;
      }
      const dataStr = await window.api.backup.exportData();
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transport-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('配置数据已成功导出为 JSON 文件', 'success');
    } catch (err) {
      showToast(`导出失败: ${getErrorMessage(err)}`, 'error');
    }
  };

  const handleImportData = (e) => {
    const file = e.target.files[0];
    // Reset input value so re-selecting the same file always triggers onChange
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const jsonContent = event.target.result;
        const res = await window.api.backup.importData(jsonContent);
        if (res) {
          showToast('数据恢复成功！已使用本机主密钥重新加密凭据，正在重新加载...', 'success');
          setTimeout(() => {
            window.location.reload();
          }, 1000);
        } else {
          showToast('恢复失败，文件格式不合法', 'error');
        }
      } catch (err) {
        showToast(`恢复异常: ${getErrorMessage(err)}`, 'error');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="settings-view">
      <div className="section-header">
        <div>
          <h1 className="section-title">
            <Settings size={22} color="var(--accent-cyan)" />
            应用配置与备份
          </h1>
          <p className="section-subtitle">
            自定义终端外观、网络重试策略以及跨设备配置导出/恢复
          </p>
        </div>

        <button className="btn btn-primary" onClick={handleSave} disabled={isSaving}>
          <Check size={16} /> 保存设置
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '780px' }}>
        {/* Terminal and UI Settings */}
        <div className="card">
          <h3 style={{ fontSize: '15px', color: '#fff', marginBottom: '16px', fontWeight: 600 }}>
            终端与界面偏好
          </h3>

          <div className="form-group">
            <label className="form-label">终端字号 (Terminal Font Size)</label>
            <input
              type="number"
              className="form-input"
              value={settings.terminalFontSize ?? 14}
              onChange={(e) => {
                const raw = e.target.value;
                const parsed = parseInt(raw, 10);
                setSettings({
                  ...settings,
                  terminalFontSize: raw === '' ? '' : Number.isNaN(parsed) ? 14 : parsed
                });
              }}
              min={10}
              max={28}
            />
          </div>

          <div className="form-group">
            <label className="form-label">默认远程回环地址</label>
            <input
              type="text"
              className="form-input"
              value={settings.defaultRemoteHost || ''}
              placeholder="127.0.0.1"
              onChange={(e) => setSettings({ ...settings, defaultRemoteHost: e.target.value })}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px' }}>
            <input
              type="checkbox"
              id="autoReconnect"
              checked={!!settings.autoReconnect}
              onChange={(e) => setSettings({ ...settings, autoReconnect: e.target.checked })}
              style={{ accentColor: 'var(--accent-cyan)' }}
            />
            <label htmlFor="autoReconnect" style={{ fontSize: '13px', color: 'var(--text-main)', cursor: 'pointer' }}>
              网络短暂断开时自动尝试重新连接隧道
            </label>
          </div>
        </div>

        {/* Security & Backup */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            <Shield size={18} color="var(--accent-green)" />
            <h3 style={{ fontSize: '15px', color: '#fff', fontWeight: 600 }}>
              数据安全性与备份
            </h3>
          </div>

          <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '18px' }}>
            所有保存在本机的服务器密码、私钥及 Passphrase 均使用本机独立生成的随机主密钥结合 <strong>AES-256-GCM</strong> 加密存储。导出的备份 JSON 支持跨设备迁移（请妥善保管备份文件，恢复时将自动使用新设备主密钥重新加密）。
          </p>

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button className="btn btn-secondary" onClick={handleExportData}>
              <Download size={15} />
              导出配置备份 (JSON)
            </button>

            <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
              <Upload size={15} />
              从备份文件恢复
              <input
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={handleImportData}
              />
            </label>
          </div>
        </div>

        {/* About Card */}
        <div className="card">
          <h3 style={{ fontSize: '15px', color: '#fff', marginBottom: '10px', fontWeight: 600 }}>
            关于 TransPort
          </h3>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.6' }}>
            TransPort 是一款专为开发者与运维工程师打造的现代化 SSH 端口转发与终端桌面客户端。
            <br />
            <strong>版本：</strong> 1.0.0
            <br />
            <strong>架构：</strong> Rust + Tauri v2 + Tokio + Russh + React 18 + Vite 6 + xterm.js
          </p>
        </div>
      </div>
    </div>
  );
}
