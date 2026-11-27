import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export function isTauriEnvironment() {
  return typeof window !== 'undefined' && (!!window.__TAURI_INTERNALS__ || !!window.__TAURI__);
}

function subscribeEvent(eventName, handler) {
  let disposed = false;
  let unlistenFn = null;

  listen(eventName, handler)
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenFn = fn;
      }
    })
    .catch((err) => {
      console.error(`Failed to listen to ${eventName}:`, err);
    });

  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
      unlistenFn = null;
    }
  };
}

export function initTauriBridge() {
  if (!isTauriEnvironment()) {
    return false;
  }

  window.api = {
    servers: {
      getServers: () => invoke('servers_get'),
      saveServer: (server) => invoke('servers_save', { server }),
      deleteServer: (id) => invoke('servers_delete', { id }),
      testConnection: (server) => invoke('servers_test', { server }),
      selectKeyFile: () => invoke('dialog_select_key_file')
    },
    rules: {
      getRules: () => invoke('rules_get'),
      saveRule: (rule) => invoke('rules_save', { rule }),
      saveRulesBatch: (rules) => invoke('rules_save_batch', { rules }),
      deleteRule: (id) => invoke('rules_delete', { id })
    },
    tunnels: {
      getStatuses: () => invoke('tunnels_get_statuses'),
      takePendingAutoStart: () => invoke('tunnels_take_pending_autostart'),
      startTunnel: (rule) => invoke('tunnels_start', { rule }),
      startTunnelsBatch: (rules) => invoke('tunnels_start_batch', { rules }),
      stopTunnel: (ruleId) => invoke('tunnels_stop', { ruleId }),
      stopServerTunnels: (serverId) => invoke('tunnels_stop_server', { serverId }),
      onStatusChange: (callback) =>
        subscribeEvent('tunnels:statusChanged', (event) => callback(event.payload)),
      onAutoStart: (callback) =>
        subscribeEvent('tunnels:autoStart', (event) => callback(event.payload))
    },
    clipboard: {
      readText: async () => {
        try {
          return await invoke('clipboard_read');
        } catch (e) {
          try {
            return await navigator.clipboard.readText();
          } catch (_) {
            return '';
          }
        }
      },
      writeText: async (text) => {
        try {
          await invoke('clipboard_write', { text: text || '' });
        } catch (e) {
          try {
            await navigator.clipboard.writeText(text || '');
          } catch (_) {}
        }
      }
    },
    shortcuts: {
      createDesktopShortcut: (rule) => invoke('shortcut_create', { rule }),
      createServerShortcut: (server, ruleCount) =>
        invoke('shortcut_create_server', { server, ruleCount })
    },
    terminal: {
      createSession: (sessionId, serverId, size) =>
        invoke('terminal_create', {
          sessionId,
          serverId,
          cols: size?.cols || 80,
          rows: size?.rows || 24
        }),
      writeSession: (sessionId, data) => invoke('terminal_write', { sessionId, data }),
      resizeSession: (sessionId, cols, rows) => invoke('terminal_resize', { sessionId, cols, rows }),
      closeSession: (sessionId) => invoke('terminal_close', { sessionId }),
      onData: (callback) =>
        subscribeEvent('terminal:data', (event) => {
          if (event.payload) {
            callback(event.payload.sessionId, event.payload.data);
          }
        }),
      onClose: (callback) =>
        subscribeEvent('terminal:closed', (event) => callback(event.payload))
    },
    settings: {
      getSettings: () => invoke('settings_get'),
      saveSettings: (settings) => invoke('settings_save', { settings })
    },
    backup: {
      exportData: () => invoke('data_export'),
      exportToFile: () => invoke('data_export_to_file'),
      importData: (jsonStr) => invoke('data_import', { jsonStr })
    },
    window: {
      minimize: () => invoke('window_minimize'),
      maximize: () => invoke('window_maximize'),
      close: () => invoke('window_close')
    }
  };

  return true;
}
