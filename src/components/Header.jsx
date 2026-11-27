import React from 'react';
import { ArrowLeftRight, Minus, Square, X, Activity } from 'lucide-react';

export default function Header({ activeTunnelsCount = 0 }) {
  const handleMinimize = () => {
    if (window.api?.window) window.api.window.minimize();
  };

  const handleMaximize = () => {
    if (window.api?.window) window.api.window.maximize();
  };

  const handleClose = () => {
    if (window.api?.window) window.api.window.close();
  };

  return (
    <header className="app-header" data-tauri-drag-region onDoubleClick={handleMaximize}>
      <div className="app-brand" data-tauri-drag-region>
        <div className="brand-icon" style={{ pointerEvents: 'none' }}>
          <ArrowLeftRight size={15} />
        </div>
        <span className="brand-title" style={{ pointerEvents: 'none' }}>TransPort</span>
        <span className="brand-badge" style={{ pointerEvents: 'none' }}>SSH Tunnel & Terminal</span>
      </div>

      <div className="header-status" data-tauri-drag-region>
        <div className="status-stat" style={{ pointerEvents: 'none' }}>
          <Activity size={13} color={activeTunnelsCount > 0 ? 'var(--accent-green)' : 'var(--text-dim)'} />
          <span>正在转发: <strong>{activeTunnelsCount}</strong> 组隧道</span>
        </div>
      </div>

      <div className="window-controls" onDoubleClick={(e) => e.stopPropagation()}>
        <button className="win-btn" onClick={handleMinimize} title="最小化">
          <Minus size={14} />
        </button>
        <button className="win-btn" onClick={handleMaximize} title="最大化">
          <Square size={12} />
        </button>
        <button className="win-btn close" onClick={handleClose} title="最小化到托盘">
          <X size={14} />
        </button>
      </div>
    </header>
  );
}
