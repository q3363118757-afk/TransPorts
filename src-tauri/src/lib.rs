pub mod commands;
pub mod crypto;
pub mod models;
pub mod ssh;
pub mod storage;
pub mod terminal;
pub mod tray;
pub mod tunnel;

use commands::*;
use models::AutoStartTarget;
use std::sync::{Arc, Mutex};
use storage::StorageManager;
use terminal::TerminalManager;
use tunnel::TunnelManager;

fn parse_autostart_arg() -> Option<AutoStartTarget> {
    for arg in std::env::args() {
        if let Some(id) = arg.strip_prefix("--autostart-server=") {
            let trimmed = id.trim();
            if !trimmed.is_empty() {
                return Some(AutoStartTarget {
                    kind: "server".into(),
                    id: trimmed.to_string(),
                });
            }
        }
        if let Some(id) = arg.strip_prefix("--autostart=") {
            let trimmed = id.trim();
            if !trimmed.is_empty() {
                return Some(AutoStartTarget {
                    kind: "rule".into(),
                    id: trimmed.to_string(),
                });
            }
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let storage_mgr = Arc::new(StorageManager::new());
    let tunnel_mgr = Arc::new(TunnelManager::new());
    let terminal_mgr = Arc::new(TerminalManager::new());
    let pending_autostart = PendingAutoStart(Mutex::new(parse_autostart_arg()));

    tauri::Builder::default()
        .manage(storage_mgr)
        .manage(tunnel_mgr)
        .manage(terminal_mgr)
        .manage(pending_autostart)
        .setup(|app| {
            if let Err(e) = tray::setup_tray(app.handle()) {
                eprintln!("Failed to setup system tray: {}", e);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            servers_get,
            servers_save,
            servers_delete,
            servers_test,
            dialog_select_key_file,
            rules_get,
            rules_save,
            rules_save_batch,
            rules_delete,
            tunnels_get_statuses,
            tunnels_take_pending_autostart,
            tunnels_start,
            tunnels_start_batch,
            tunnels_stop,
            tunnels_stop_server,
            terminal_create,
            terminal_write,
            terminal_resize,
            terminal_close,
            settings_get,
            settings_save,
            data_export,
            data_import,
            window_minimize,
            window_maximize,
            window_close,
            shortcut_create,
            shortcut_create_server
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
