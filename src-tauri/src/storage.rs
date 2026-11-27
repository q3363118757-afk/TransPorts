use crate::crypto::{decrypt_with_key, encrypt_with_key, load_or_create_key, try_decrypt_with_key};
use crate::models::{Rule, Server, Settings, StoreData};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::sync::atomic::{AtomicU64, Ordering};

static ID_SEQ: AtomicU64 = AtomicU64::new(1);

fn next_id(prefix: &str) -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis();
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{}-{}-{}", prefix, millis, seq)
}

pub struct StorageManager {
    file_path: PathBuf,
    enc_key: [u8; 32],
    data: RwLock<StoreData>,
}

fn normalize_optional_secret(val: Option<String>) -> Option<String> {
    val.and_then(|s| if s.is_empty() { None } else { Some(s) })
}

fn encrypt_if_plain(val: Option<String>, key: &[u8; 32]) -> Option<String> {
    val.map(|s| {
        if s.starts_with("enc:") {
            s
        } else {
            encrypt_with_key(&s, key)
        }
    })
}

fn dir_is_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(
        ".transport_write_probe_{}",
        std::process::id()
    ));
    if fs::write(&probe, b"ok").is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

fn fallback_user_data_file() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app_data)
                .join("TransPort")
                .join("data")
                .join("transport_store.json");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("TransPort")
            .join("data")
            .join("transport_store.json");
    }
    std::env::temp_dir()
        .join("TransPort")
        .join("data")
        .join("transport_store.json")
}

impl StorageManager {
    pub fn new() -> Self {
        let path = Self::resolve_store_path();
        Self::from_path(path)
    }

    pub fn from_path(path: PathBuf) -> Self {
        let key_path = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .join("master.key");
        let enc_key = load_or_create_key(&key_path);
        let store_data = Self::load_from_path(&path);
        Self {
            file_path: path,
            enc_key,
            data: RwLock::new(store_data),
        }
    }

    pub fn data_dir(&self) -> PathBuf {
        self.file_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."))
    }

    fn resolve_store_path() -> PathBuf {
        let candidate = Self::pick_preferred_store_path();
        let parent = candidate
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));

        if dir_is_writable(parent) {
            candidate
        } else {
            // Read-only installation directory (e.g., C:\Program Files): fall back to user profile data dir
            let fallback = fallback_user_data_file();
            if let Some(fb_parent) = fallback.parent() {
                let _ = fs::create_dir_all(fb_parent);
            }
            fallback
        }
    }

    fn pick_preferred_store_path() -> PathBuf {
        let cwd_file = PathBuf::from("data").join("transport_store.json");
        if cwd_file.exists() {
            return cwd_file;
        }

        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                let exe_file = exe_dir.join("data").join("transport_store.json");
                if exe_file.exists() || exe_dir.join("data").is_dir() {
                    return exe_file;
                }

                // When running portable binary inside `<repo>/release/TransPort.exe`
                if exe_dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("release"))
                    .unwrap_or(false)
                {
                    if let Some(repo_root) = exe_dir.parent() {
                        let parent_file = repo_root.join("data").join("transport_store.json");
                        if parent_file.exists() {
                            return parent_file;
                        }
                    }
                }

                if Path::new("data").is_dir() {
                    return cwd_file;
                }

                return exe_file;
            }
        }

        cwd_file
    }

    fn default_data() -> StoreData {
        StoreData {
            servers: Vec::new(),
            rules: vec![
                Rule {
                    id: "rule-preset-mysql".into(),
                    name: "MySQL 常用映射".into(),
                    server_id: "".into(),
                    local_host: "127.0.0.1".into(),
                    local_port: 33060,
                    remote_host: "127.0.0.1".into(),
                    remote_port: 3306,
                    category: "数据库".into(),
                    auto_start: false,
                    last_used_at: None,
                    created_at: "2026-09-12T18:16:42.284Z".into(),
                },
                Rule {
                    id: "rule-preset-redis".into(),
                    name: "Redis 常用映射".into(),
                    server_id: "".into(),
                    local_host: "127.0.0.1".into(),
                    local_port: 16379,
                    remote_host: "127.0.0.1".into(),
                    remote_port: 6379,
                    category: "数据库".into(),
                    auto_start: false,
                    last_used_at: None,
                    created_at: "2026-09-12T18:16:42.285Z".into(),
                },
                Rule {
                    id: "rule-preset-jupyter".into(),
                    name: "Jupyter Notebook 映射".into(),
                    server_id: "".into(),
                    local_host: "127.0.0.1".into(),
                    local_port: 18888,
                    remote_host: "127.0.0.1".into(),
                    remote_port: 8888,
                    category: "开发环境".into(),
                    auto_start: false,
                    last_used_at: None,
                    created_at: "2026-09-12T18:16:42.285Z".into(),
                },
                Rule {
                    id: "rule-preset-web".into(),
                    name: "Web 服务 (8080)".into(),
                    server_id: "".into(),
                    local_host: "127.0.0.1".into(),
                    local_port: 8080,
                    remote_host: "127.0.0.1".into(),
                    remote_port: 8080,
                    category: "Web".into(),
                    auto_start: false,
                    last_used_at: None,
                    created_at: "2026-09-12T18:16:42.285Z".into(),
                },
            ],
            settings: Settings::default(),
        }
    }

    fn load_from_path(path: &Path) -> StoreData {
        if path.exists() {
            if let Ok(content) = fs::read_to_string(path) {
                if let Ok(parsed) = serde_json::from_str::<StoreData>(&content) {
                    return parsed;
                }
            }
        }
        let def = Self::default_data();
        let _ = Self::save_to_path(path, &def);
        def
    }

    fn save_to_path(path: &Path, data: &StoreData) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
        fs::write(path, json).map_err(|e| e.to_string())
    }

    pub fn save_all(&self) -> Result<(), String> {
        let guard = self.data.read().map_err(|e| e.to_string())?;
        Self::save_to_path(&self.file_path, &guard)
    }

    fn sanitize_server(s: &Server) -> Server {
        let mut sanitized = s.clone();
        sanitized.has_password = s.password.as_ref().map_or(false, |p| !p.is_empty());
        sanitized.has_private_key = s.private_key.as_ref().map_or(false, |k| !k.is_empty());
        sanitized.has_passphrase = s.passphrase.as_ref().map_or(false, |p| !p.is_empty());
        sanitized.password = None;
        sanitized.private_key = None;
        sanitized.passphrase = None;
        sanitized
    }

    pub fn get_servers(&self) -> Vec<Server> {
        let guard = self.data.read().unwrap();
        guard.servers.iter().map(Self::sanitize_server).collect()
    }

    pub fn get_server_with_secrets(&self, id: &str) -> Option<Server> {
        let guard = self.data.read().unwrap();
        guard.servers.iter().find(|s| s.id == id).map(|s| {
            let mut full = s.clone();
            full.password = s
                .password
                .as_ref()
                .filter(|p| !p.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
            full.private_key = s
                .private_key
                .as_ref()
                .filter(|k| !k.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
            full.passphrase = s
                .passphrase
                .as_ref()
                .filter(|p| !p.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
            full
        })
    }

    pub fn save_server(&self, mut server: Server) -> Result<Server, String> {
        let mut guard = self.data.write().map_err(|e| e.to_string())?;
        if server.id.is_empty() {
            server.id = next_id("srv");
        }
        if server.name.trim().is_empty() {
            server.name = server.host.clone();
        }

        server.password = normalize_optional_secret(server.password);
        server.private_key = normalize_optional_secret(server.private_key);
        server.passphrase = normalize_optional_secret(server.passphrase);

        let supplied_new_key = server.private_key.is_some();

        // Preserve existing credentials only for the active auth mode;
        // if user uploads a brand new private key without a passphrase, do NOT carry over stale passphrase.
        if let Some(existing) = guard.servers.iter().find(|s| s.id == server.id) {
            match server.auth_type.as_str() {
                "password" => {
                    if server.password.is_none() && existing.password.is_some() {
                        server.password = existing.password.clone();
                    }
                    server.private_key = None;
                    server.passphrase = None;
                }
                "key" => {
                    if server.private_key.is_none() && existing.private_key.is_some() {
                        server.private_key = existing.private_key.clone();
                    }
                    if server.passphrase.is_none()
                        && !supplied_new_key
                        && existing.passphrase.is_some()
                    {
                        server.passphrase = existing.passphrase.clone();
                    }
                    server.password = None;
                }
                "none" => {
                    server.password = None;
                    server.private_key = None;
                    server.passphrase = None;
                }
                _ => {}
            }

            if server.created_at.is_empty() {
                server.created_at = existing.created_at.clone();
            }
        } else if server.auth_type == "none" {
            server.password = None;
            server.private_key = None;
            server.passphrase = None;
        }

        if server.created_at.is_empty() {
            server.created_at = chrono::Utc::now().to_rfc3339();
        }

        // Encrypt credentials if they are plain
        server.password = encrypt_if_plain(server.password, &self.enc_key);
        server.private_key = encrypt_if_plain(server.private_key, &self.enc_key);
        server.passphrase = encrypt_if_plain(server.passphrase, &self.enc_key);

        server.has_password = server.password.as_ref().map_or(false, |p| !p.is_empty());
        server.has_private_key = server.private_key.as_ref().map_or(false, |k| !k.is_empty());
        server.has_passphrase = server.passphrase.as_ref().map_or(false, |p| !p.is_empty());

        if let Some(idx) = guard.servers.iter().position(|s| s.id == server.id) {
            guard.servers[idx] = server.clone();
        } else {
            guard.servers.push(server.clone());
        }

        drop(guard);
        self.save_all()?;

        Ok(Self::sanitize_server(&server))
    }

    pub fn delete_server(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write().map_err(|e| e.to_string())?;
        guard.servers.retain(|s| s.id != id);
        drop(guard);
        self.save_all()?;
        Ok(true)
    }

    pub fn get_rules(&self) -> Vec<Rule> {
        let guard = self.data.read().unwrap();
        guard.rules.clone()
    }

    pub fn get_rules_by_server(&self, server_id: &str) -> Vec<Rule> {
        let guard = self.data.read().unwrap();
        guard
            .rules
            .iter()
            .filter(|r| r.server_id == server_id)
            .cloned()
            .collect()
    }

    fn upsert_rule_in_guard(guard: &mut StoreData, mut rule: Rule) -> Rule {
        if rule.id.is_empty() {
            rule.id = next_id("rule");
        }
        if rule.local_host.trim().is_empty() {
            rule.local_host = "127.0.0.1".into();
        } else {
            rule.local_host = rule.local_host.trim().to_string();
        }
        if rule.remote_host.trim().is_empty() {
            rule.remote_host = "127.0.0.1".into();
        } else {
            rule.remote_host = rule.remote_host.trim().to_string();
        }

        if let Some(existing) = guard.rules.iter().find(|r| r.id == rule.id) {
            if rule.created_at.is_empty() {
                rule.created_at = existing.created_at.clone();
            }
            if rule.last_used_at.is_none() {
                rule.last_used_at = existing.last_used_at.clone();
            }
        }
        if rule.created_at.is_empty() {
            rule.created_at = chrono::Utc::now().to_rfc3339();
        }

        if let Some(idx) = guard.rules.iter().position(|r| r.id == rule.id) {
            guard.rules[idx] = rule.clone();
        } else {
            guard.rules.push(rule.clone());
        }
        rule
    }

    pub fn save_rule(&self, rule: Rule) -> Result<Rule, String> {
        let saved = {
            let mut guard = self.data.write().map_err(|e| e.to_string())?;
            Self::upsert_rule_in_guard(&mut guard, rule)
        };
        self.save_all()?;
        Ok(saved)
    }

    pub fn save_rules_batch(&self, rules: Vec<Rule>) -> Result<Vec<Rule>, String> {
        let saved = {
            let mut guard = self.data.write().map_err(|e| e.to_string())?;
            rules
                .into_iter()
                .map(|r| Self::upsert_rule_in_guard(&mut guard, r))
                .collect::<Vec<_>>()
        };
        self.save_all()?;
        Ok(saved)
    }

    pub fn touch_rule_last_used(&self, rule_id: &str) {
        let updated = {
            let mut guard = match self.data.write() {
                Ok(g) => g,
                Err(_) => return,
            };
            if let Some(rule) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                rule.last_used_at = Some(chrono::Utc::now().to_rfc3339());
                true
            } else {
                false
            }
        };
        if updated {
            let _ = self.save_all();
        }
    }

    pub fn delete_rule(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write().map_err(|e| e.to_string())?;
        guard.rules.retain(|r| r.id != id);
        drop(guard);
        self.save_all()?;
        Ok(true)
    }

    pub fn get_settings(&self) -> Settings {
        let guard = self.data.read().unwrap();
        guard.settings.clone()
    }

    pub fn save_settings(&self, settings: Settings) -> Result<Settings, String> {
        let mut guard = self.data.write().map_err(|e| e.to_string())?;
        guard.settings = settings.clone();
        drop(guard);
        self.save_all()?;
        Ok(settings)
    }

    /// Exports a portable JSON backup with decrypted credentials so it can be restored on another machine.
    pub fn export_data(&self) -> Result<String, String> {
        let guard = self.data.read().map_err(|e| e.to_string())?;
        let mut portable = guard.clone();
        for s in &mut portable.servers {
            s.password = s
                .password
                .as_ref()
                .filter(|p| !p.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
            s.private_key = s
                .private_key
                .as_ref()
                .filter(|k| !k.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
            s.passphrase = s
                .passphrase
                .as_ref()
                .filter(|p| !p.is_empty())
                .map(|enc| decrypt_with_key(enc, &self.enc_key));
        }
        serde_json::to_string_pretty(&portable).map_err(|e| e.to_string())
    }

    /// Imports JSON backup, validating any legacy `enc:` fields against this machine's key and re-encrypting all plaintext secrets with this machine's `master.key`.
    pub fn import_data(&self, json_str: &str) -> Result<bool, String> {
        let mut imported: StoreData = serde_json::from_str(json_str).map_err(|e| e.to_string())?;
        for s in &mut imported.servers {
            for field in [&mut s.password, &mut s.private_key, &mut s.passphrase] {
                if let Some(val) = normalize_optional_secret(field.take()) {
                    let plain = if val.starts_with("enc:") {
                        try_decrypt_with_key(&val, &self.enc_key)?
                    } else {
                        val
                    };
                    *field = Some(encrypt_with_key(&plain, &self.enc_key));
                }
            }
            s.has_password = s.password.as_ref().map_or(false, |p| !p.is_empty());
            s.has_private_key = s.private_key.as_ref().map_or(false, |k| !k.is_empty());
            s.has_passphrase = s.passphrase.as_ref().map_or(false, |p| !p.is_empty());
        }
        let mut guard = self.data.write().map_err(|e| e.to_string())?;
        *guard = imported;
        drop(guard);
        self.save_all()?;
        Ok(true)
    }
}
