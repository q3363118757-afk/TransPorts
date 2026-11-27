import React from 'react';
import { ArrowLeftRight, Server, BookmarkCheck, Terminal, Settings } from 'lucide-react';

export default function Sidebar({ currentTab, setTab, activeTunnelsCount = 0, serverCount = 0 }) {
  const navItems = [
    { id: 'tunnels', label: '端口转发', icon: ArrowLeftRight, badge: activeTunnelsCount > 0 ? activeTunnelsCount : null },
    { id: 'servers', label: '服务器管理', icon: Server, badge: serverCount > 0 ? serverCount : null },
    { id: 'rules', label: '规则记忆库', icon: BookmarkCheck },
    { id: 'terminal', label: '内置终端', icon: Terminal },
    { id: 'settings', label: '应用设置', icon: Settings }
  ];

  return (
    <aside className="app-sidebar">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = currentTab === item.id;
        return (
          <div
            key={item.id}
            className={`nav-item ${isActive ? 'active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <Icon size={17} />
            <span>{item.label}</span>
            {item.badge !== null && (
              <span className="nav-badge">{item.badge}</span>
            )}
          </div>
        );
      })}
    </aside>
  );
}
