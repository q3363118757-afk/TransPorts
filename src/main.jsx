import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { initTauriBridge } from './tauriBridge.js';

// Try initializing Tauri native bridge
initTauriBridge();

// Browser fallback mockup if opened outside Electron or Tauri environment
if (!window.api) {
  console.warn('TransPort running in Web Browser Mode (Native bridge not detected). Using mock APIs.');
  const mockStorageKey = 'transport_mock_db';
  const loadMock = () => {
    try {
      return JSON.parse(localStorage.getItem(mockStorageKey)) || {
        servers: [
          {
            id: 'demo-srv-1',
            name: 'Demo 远程开发机',
            host: '192.168.1.108',
            port: 22,
            username: 'ubuntu',
            authType: 'key',
            hasPrivateKey: true,
            tag: '开发环境',
            createdAt: new Date().toISOString()
          }
        ],
        rules: [
          {
            id: 'demo-rule-1',
            name: 'MySQL 数据库隧道',
            serverId: 'demo-srv-1',
            localPort: 33060,
            remoteHost: '127.0.0.1',
            remotePort: 3306,
            category: '数据库',
            createdAt: new Date().toISOString()
          },
          {
            id: 'demo-rule-2',
            name: 'Redis 缓存转发',
            serverId: 'demo-srv-1',
            localPort: 16379,
            remoteHost: '127.0.0.1',
            remotePort: 6379,
            category: '数据库',
            createdAt: new Date().toISOString()
          }
        ],
        settings: {
          theme: 'dark',
          terminalFontSize: 14,
          autoReconnect: true,
          defaultRemoteHost: '127.0.0.1'
        }
      };
    } catch (e) {
      return { servers: [], rules: [], settings: {} };
    }
  };

  const saveMock = (data) => {
    localStorage.setItem(mockStorageKey, JSON.stringify(data));
  };

  const activeMockStatuses = {};
  const statusListeners = new Set();

  window.api = {
    servers: {
      getServers: async () => loadMock().servers,
      saveServer: async (srv) => {
        const db = loadMock();
        const id = srv.id || `srv-${Date.now()}`;
        const existing = db.servers.findIndex((s) => s.id === id);
        const item = { ...srv, id, hasPassword: !!srv.password, hasPrivateKey: !!srv.privateKey };
        if (existing >= 0) db.servers[existing] = item;
        else db.servers.push(item);
        saveMock(db);
        return item;
      },
      deleteServer: async (id) => {
        const db = loadMock();
        db.servers = db.servers.filter((s) => s.id !== id);
        saveMock(db);
        return true;
      },
      testConnection: async () => ({ success: true, message: '浏览器演示模式: 虚拟连接测试成功！' }),
      selectKeyFile: async () => ({
        success: true,
        filePath: 'id_rsa_mock',
        content: '-----BEGIN OPENSSH PRIVATE KEY-----\nMOCK_KEY_DATA\n-----END OPENSSH PRIVATE KEY-----'
      })
    },
    rules: {
      getRules: async () => loadMock().rules,
      saveRule: async (r) => {
        const db = loadMock();
        const id = r.id || `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const existing = db.rules.findIndex((item) => item.id === id);
        const item = { localHost: '127.0.0.1', ...r, id };
        if (existing >= 0) db.rules[existing] = item;
        else db.rules.unshift(item);
        saveMock(db);
        return item;
      },
      saveRulesBatch: async (list) => {
        const db = loadMock();
        const saved = list.map((r, idx) => {
          const id = r.id || `rule-${Date.now()}-${idx}`;
          const item = { localHost: '127.0.0.1', ...r, id, createdAt: r.createdAt || new Date().toISOString() };
          const existing = db.rules.findIndex((it) => it.id === id);
          if (existing >= 0) db.rules[existing] = item;
          else db.rules.push(item);
          return item;
        });
        saveMock(db);
        return saved;
      },
      deleteRule: async (id) => {
        const db = loadMock();
        db.rules = db.rules.filter((r) => r.id !== id);
        saveMock(db);
        return true;
      }
    },
    tunnels: {
      getStatuses: async () => activeMockStatuses,
      takePendingAutoStart: async () => null,
      startTunnel: async (rule) => {
        activeMockStatuses[rule.id] = {
          ruleId: rule.id,
          serverId: rule.serverId || '',
          status: 'running',
          activeConnections: 1,
          bytesIn: 1024 * 42,
          bytesOut: 1024 * 128,
          startedAt: new Date().toISOString()
        };
        statusListeners.forEach((fn) => fn({ ...activeMockStatuses }));
        return { success: true };
      },
      startTunnelsBatch: async (rules) => {
        const started = [];
        rules.forEach((rule) => {
          activeMockStatuses[rule.id] = {
            ruleId: rule.id,
            serverId: rule.serverId || '',
            status: 'running',
            activeConnections: 1,
            bytesIn: 1024 * 16,
            bytesOut: 1024 * 32,
            startedAt: new Date().toISOString()
          };
          started.push(rule.id);
        });
        statusListeners.forEach((fn) => fn({ ...activeMockStatuses }));
        return { started, failed: [] };
      },
      stopTunnel: async (ruleId) => {
        delete activeMockStatuses[ruleId];
        statusListeners.forEach((fn) => fn({ ...activeMockStatuses }));
        return { success: true };
      },
      stopServerTunnels: async (serverId) => {
        let count = 0;
        Object.keys(activeMockStatuses).forEach((k) => {
          if (activeMockStatuses[k].serverId === serverId) {
            delete activeMockStatuses[k];
            count += 1;
          }
        });
        statusListeners.forEach((fn) => fn({ ...activeMockStatuses }));
        return count;
      },
      onStatusChange: (cb) => {
        statusListeners.add(cb);
        return () => statusListeners.delete(cb);
      },
      onAutoStart: () => () => {}
    },
    terminal: {
      createSession: async (sessionId) => {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('mockTerminalData', {
              detail: { sessionId, data: '\r\n\x1b[32mWelcome to Demo SSH Server (Ubuntu 22.04 LTS)!\x1b[0m\r\n$ ' }
            })
          );
        }, 300);
        return { success: true };
      },
      writeSession: (sessionId, data) => {
        // Echo back
        window.dispatchEvent(
          new CustomEvent('mockTerminalData', {
            detail: { sessionId, data: data === '\r' ? '\r\n$ ' : data }
          })
        );
      },
      resizeSession: () => {},
      closeSession: () => {},
      onData: (cb) => {
        const h = (e) => cb(e.detail.sessionId, e.detail.data);
        window.addEventListener('mockTerminalData', h);
        return () => window.removeEventListener('mockTerminalData', h);
      },
      onClose: () => () => {}
    },
    settings: {
      getSettings: async () => loadMock().settings,
      saveSettings: async (s) => {
        const db = loadMock();
        db.settings = s;
        saveMock(db);
        return s;
      }
    },
    backup: {
      exportData: async () => JSON.stringify(loadMock(), null, 2),
      importData: async (str) => {
        saveMock(JSON.parse(str));
        return true;
      }
    },
    window: {
      minimize: () => {},
      maximize: () => {},
      close: () => {}
    }
  };
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
