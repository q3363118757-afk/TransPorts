use crate::models::{
    AutoStartTarget, BatchTunnelResult, Rule, SelectFileResult, Server, Settings, ShortcutResult,
    TestConnectionResult, TunnelStatus,
};
use crate::ssh::test_ssh_connection;
use crate::storage::StorageManager;
use crate::terminal::TerminalManager;
use crate::tunnel::TunnelManager;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State, Window};

pub struct PendingAutoStart(pub Mutex<Option<AutoStartTarget>>);

#[tauri::command]
pub fn servers_get(storage: State<Arc<StorageManager>>) -> Vec<Server> {
    storage.get_servers()
}

#[tauri::command]
pub fn servers_save(
    storage: State<Arc<StorageManager>>,
    server: Server,
) -> Result<Server, String> {
    storage.save_server(server)
}

#[tauri::command]
pub async fn servers_delete(
    app: AppHandle,
    storage: State<'_, Arc<StorageManager>>,
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
    id: String,
) -> Result<bool, String> {
    tunnel_mgr.stop_tunnels_for_server(&id, &app).await;
    storage.delete_server(&id)
}

#[tauri::command]
pub async fn servers_test(
    storage: State<'_, Arc<StorageManager>>,
    mut server: Server,
) -> Result<TestConnectionResult, String> {
    if !server.id.is_empty() {
        if let Some(full) = storage.get_server_with_secrets(&server.id) {
            let supplied_new_key = !server.private_key.as_deref().unwrap_or("").is_empty();
            if server.password.as_deref().unwrap_or("").is_empty() {
                server.password = full.password;
            }
            if !supplied_new_key {
                server.private_key = full.private_key;
                if server.passphrase.as_deref().unwrap_or("").is_empty() {
                    server.passphrase = full.passphrase;
                }
            }
        }
    }

    match test_ssh_connection(&server).await {
        Ok(msg) => Ok(TestConnectionResult {
            success: true,
            message: msg,
        }),
        Err(e) => Ok(TestConnectionResult {
            success: false,
            message: e,
        }),
    }
}

#[tauri::command]
pub async fn dialog_select_key_file() -> Result<SelectFileResult, String> {
    let file = rfd::AsyncFileDialog::new()
        .add_filter(
            "SSH 密钥文件",
            &["pem", "key", "id_rsa", "id_ed25519", "pub", "*"],
        )
        .set_title("选择 SSH 私钥或密钥文件")
        .pick_file()
        .await;

    if let Some(handle) = file {
        let path = handle.path().to_string_lossy().to_string();
        let content = tokio::fs::read_to_string(handle.path())
            .await
            .map_err(|e| format!("读取私钥文件失败: {}", e))?;
        Ok(SelectFileResult {
            success: true,
            file_path: path,
            content,
        })
    } else {
        Ok(SelectFileResult {
            success: false,
            file_path: String::new(),
            content: String::new(),
        })
    }
}

#[tauri::command]
pub fn rules_get(storage: State<Arc<StorageManager>>) -> Vec<Rule> {
    storage.get_rules()
}

#[tauri::command]
pub fn rules_save(storage: State<Arc<StorageManager>>, rule: Rule) -> Result<Rule, String> {
    storage.save_rule(rule)
}

#[tauri::command]
pub fn rules_save_batch(
    storage: State<Arc<StorageManager>>,
    rules: Vec<Rule>,
) -> Result<Vec<Rule>, String> {
    storage.save_rules_batch(rules)
}

#[tauri::command]
pub fn rules_delete(storage: State<Arc<StorageManager>>, id: String) -> Result<bool, String> {
    storage.delete_rule(&id)
}

#[tauri::command]
pub async fn tunnels_get_statuses(
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
) -> Result<HashMap<String, TunnelStatus>, String> {
    Ok(tunnel_mgr.get_statuses().await)
}

#[tauri::command]
pub fn tunnels_take_pending_autostart(pending: State<PendingAutoStart>) -> Option<AutoStartTarget> {
    pending.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
pub async fn tunnels_start(
    app: AppHandle,
    storage: State<'_, Arc<StorageManager>>,
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
    rule: Rule,
) -> Result<(), String> {
    let server = storage
        .get_server_with_secrets(&rule.server_id)
        .ok_or_else(|| "未找到关联的服务器配置，请重新指定服务器".to_string())?;

    tunnel_mgr
        .start_tunnel(app, rule, server, storage.inner().clone())
        .await
}

#[tauri::command]
pub async fn tunnels_start_batch(
    app: AppHandle,
    storage: State<'_, Arc<StorageManager>>,
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
    rules: Vec<Rule>,
) -> Result<BatchTunnelResult, String> {
    Ok(tunnel_mgr
        .start_tunnels_batch(app, rules, storage.inner().clone())
        .await)
}

#[tauri::command]
pub async fn tunnels_stop(
    app: AppHandle,
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
    rule_id: String,
) -> Result<(), String> {
    tunnel_mgr.stop_tunnel(&rule_id, &app).await
}

#[tauri::command]
pub async fn tunnels_stop_server(
    app: AppHandle,
    tunnel_mgr: State<'_, Arc<TunnelManager>>,
    server_id: String,
) -> Result<usize, String> {
    Ok(tunnel_mgr.stop_tunnels_for_server(&server_id, &app).await)
}

#[tauri::command]
pub async fn terminal_create(
    app: AppHandle,
    storage: State<'_, Arc<StorageManager>>,
    term_mgr: State<'_, Arc<TerminalManager>>,
    session_id: String,
    server_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    let server = storage
        .get_server_with_secrets(&server_id)
        .ok_or_else(|| "未找到指定服务器".to_string())?;

    term_mgr
        .create_session(app, session_id, server, cols, rows)
        .await
}

#[tauri::command]
pub async fn terminal_write(
    term_mgr: State<'_, Arc<TerminalManager>>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    term_mgr.write_session(&session_id, &data).await
}

#[tauri::command]
pub async fn terminal_resize(
    term_mgr: State<'_, Arc<TerminalManager>>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    term_mgr.resize_session(&session_id, cols, rows).await
}

#[tauri::command]
pub async fn terminal_close(
    app: AppHandle,
    term_mgr: State<'_, Arc<TerminalManager>>,
    session_id: String,
) -> Result<(), String> {
    term_mgr.close_session(&session_id, &app).await;
    Ok(())
}

#[tauri::command]
pub fn clipboard_read() -> Result<String, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("无法访问系统剪贴板: {}", e))?;
    match cb.get_text() {
        Ok(text) => Ok(text),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(e) => Err(format!("读取剪贴板失败: {}", e)),
    }
}

#[tauri::command]
pub fn clipboard_write(text: String) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| format!("无法访问系统剪贴板: {}", e))?;
    cb.set_text(text)
        .map_err(|e| format!("写入剪贴板失败: {}", e))
}

#[tauri::command]
pub fn settings_get(storage: State<Arc<StorageManager>>) -> Settings {
    storage.get_settings()
}

#[tauri::command]
pub fn settings_save(
    storage: State<Arc<StorageManager>>,
    settings: Settings,
) -> Result<Settings, String> {
    storage.save_settings(settings)
}

#[tauri::command]
pub fn data_export(storage: State<Arc<StorageManager>>) -> Result<String, String> {
    storage.export_data()
}

#[tauri::command]
pub async fn data_export_to_file(
    storage: State<'_, Arc<StorageManager>>,
) -> Result<SelectFileResult, String> {
    let json = storage.export_data()?;
    let default_name = format!(
        "transport-backup-{}.json",
        chrono::Local::now().format("%Y-%m-%d")
    );
    let file = rfd::AsyncFileDialog::new()
        .set_title("导出 TransPort 配置备份")
        .set_file_name(&default_name)
        .add_filter("JSON 备份文件", &["json"])
        .save_file()
        .await;

    if let Some(handle) = file {
        tokio::fs::write(handle.path(), json.as_bytes())
            .await
            .map_err(|e| format!("写入备份文件失败: {}", e))?;
        Ok(SelectFileResult {
            success: true,
            file_path: handle.path().to_string_lossy().to_string(),
            content: String::new(),
        })
    } else {
        Ok(SelectFileResult {
            success: false,
            file_path: String::new(),
            content: String::new(),
        })
    }
}

#[tauri::command]
pub fn data_import(
    storage: State<Arc<StorageManager>>,
    json_str: String,
) -> Result<bool, String> {
    storage.import_data(&json_str)
}

#[tauri::command]
pub fn window_minimize(window: Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_maximize(window: Window) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn window_close(window: Window) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

fn escape_ps_single_quoted(s: &str) -> String {
    s.replace('\'', "''")
}

fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '/' | '\\' | '?' | '%' | '*' | ':' | '|' | '"' | '<' | '>' => '_',
            _ => c,
        })
        .collect::<String>()
        .trim()
        .to_string()
}

fn resolve_shortcut_target_exe() -> Result<PathBuf, String> {
    let current = std::env::current_exe().map_err(|e| format!("无法获取当前程序路径: {}", e))?;
    let current_str = current.to_string_lossy().to_lowercase();

    if current_str.contains("\\target\\debug\\") {
        if let Some(repo_root) = current
            .parent()
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
        {
            let release_exe = repo_root.join("release").join("TransPort.exe");
            if release_exe.exists() {
                return Ok(release_exe);
            }
        }
    }

    Ok(current)
}

fn create_windows_shortcut(file_title: &str, args: &str, description: &str) -> ShortcutResult {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let exe_path = match resolve_shortcut_target_exe() {
            Ok(p) => p,
            Err(e) => {
                return ShortcutResult {
                    success: false,
                    path: None,
                    error: Some(e),
                };
            }
        };

        let safe_name = sanitize_filename(file_title);
        let file_name = format!("[TransPort] {}.lnk", safe_name);
        let working_dir = exe_path
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."));

        let exe_str = exe_path.to_string_lossy().to_string();
        let work_str = working_dir.to_string_lossy().to_string();

        // Resolve real Windows Desktop (supports OneDrive Desktop Backup & custom folder redirection)
        let ps_script = format!(
            "$ws = New-Object -ComObject WScript.Shell; \
             $desktop = $ws.SpecialFolders.Item('Desktop'); \
             if ([string]::IsNullOrWhiteSpace($desktop)) {{ $desktop = [Environment]::GetFolderPath('Desktop') }}; \
             $scPath = Join-Path $desktop '{}'; \
             $sc = $ws.CreateShortcut($scPath); \
             $sc.TargetPath = '{}'; \
             $sc.Arguments = '{}'; \
             $sc.WorkingDirectory = '{}'; \
             $sc.Description = '{}'; \
             $sc.Save(); \
             Write-Output $scPath",
            escape_ps_single_quoted(&file_name),
            escape_ps_single_quoted(&exe_str),
            escape_ps_single_quoted(args),
            escape_ps_single_quoted(&work_str),
            escape_ps_single_quoted(description),
        );

        let output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        match output {
            Ok(out) if out.status.success() => {
                let created_path = String::from_utf8_lossy(&out.stdout).trim().to_string();
                ShortcutResult {
                    success: true,
                    path: if created_path.is_empty() {
                        None
                    } else {
                        Some(created_path)
                    },
                    error: None,
                }
            }
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                ShortcutResult {
                    success: false,
                    path: None,
                    error: Some(if stderr.is_empty() {
                        "PowerShell 创建快捷方式失败".into()
                    } else {
                        stderr
                    }),
                }
            }
            Err(e) => ShortcutResult {
                success: false,
                path: None,
                error: Some(format!("执行 PowerShell 失败: {}", e)),
            },
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (file_title, args, description);
        ShortcutResult {
            success: false,
            path: None,
            error: Some("桌面快捷方式功能目前仅支持 Windows 平台".into()),
        }
    }
}

#[tauri::command]
pub fn shortcut_create(rule: Rule) -> ShortcutResult {
    let base_name = if rule.name.trim().is_empty() {
        format!("端口转发-{}", rule.local_port)
    } else {
        rule.name.clone()
    };
    let args = format!("--autostart={}", rule.id);
    let desc = format!(
        "TransPort 自动端口转发: {} ({}:{} -> {}:{})",
        base_name, rule.local_host, rule.local_port, rule.remote_host, rule.remote_port
    );
    create_windows_shortcut(&base_name, &args, &desc)
}

#[tauri::command]
pub fn shortcut_create_server(server: Server, rule_count: usize) -> ShortcutResult {
    let base_name = format!(
        "{} (全部{}组端口)",
        if server.name.trim().is_empty() {
            &server.host
        } else {
            &server.name
        },
        rule_count
    );
    let args = format!("--autostart-server={}", server.id);
    let desc = format!(
        "TransPort 整机一键端口转发: {} ({} 组端口映射)",
        server.name, rule_count
    );
    create_windows_shortcut(&base_name, &args, &desc)
}
