use crate::models::{BatchTunnelError, BatchTunnelResult, Rule, Server, TunnelStatus};
use crate::ssh::{connect_ssh, SimpleClientHandler};
use crate::storage::StorageManager;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, RwLock as StdRwLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, Mutex, RwLock};

struct SharedSshSession {
    session: RwLock<Arc<russh::client::Handle<SimpleClientHandler>>>,
    reconnect_lock: Mutex<()>,
}

impl SharedSshSession {
    fn new(handle: russh::client::Handle<SimpleClientHandler>) -> Self {
        Self {
            session: RwLock::new(Arc::new(handle)),
            reconnect_lock: Mutex::new(()),
        }
    }

    async fn handle(&self) -> Arc<russh::client::Handle<SimpleClientHandler>> {
        self.session.read().await.clone()
    }

    async fn is_closed(&self) -> bool {
        self.session.read().await.is_closed()
    }

    async fn replace(&self, handle: russh::client::Handle<SimpleClientHandler>) {
        let mut guard = self.session.write().await;
        *guard = Arc::new(handle);
    }
}

pub struct ActiveTunnel {
    pub rule: Rule,
    pub status: StdRwLock<String>,
    pub error: StdRwLock<Option<String>>,
    pub active_connections: Arc<AtomicUsize>,
    pub bytes_in: Arc<AtomicU64>,
    pub bytes_out: Arc<AtomicU64>,
    pub started_at: StdRwLock<Option<String>>,
    pub cancel_tx: broadcast::Sender<()>,
}

impl ActiveTunnel {
    fn new(
        rule: Rule,
        status: &str,
        error: Option<String>,
        cancel_tx: broadcast::Sender<()>,
    ) -> Self {
        Self {
            rule,
            status: StdRwLock::new(status.to_string()),
            error: StdRwLock::new(error),
            active_connections: Arc::new(AtomicUsize::new(0)),
            bytes_in: Arc::new(AtomicU64::new(0)),
            bytes_out: Arc::new(AtomicU64::new(0)),
            started_at: StdRwLock::new(None),
            cancel_tx,
        }
    }

    fn get_status(&self) -> String {
        self.status.read().map(|s| s.clone()).unwrap_or_default()
    }

    fn set_state(&self, status: &str, error: Option<String>) {
        if let Ok(mut s) = self.status.write() {
            *s = status.to_string();
        }
        if let Ok(mut e) = self.error.write() {
            *e = error;
        }
    }

    fn set_started_at(&self, ts: Option<String>) {
        if let Ok(mut t) = self.started_at.write() {
            *t = ts;
        }
    }
}

pub struct TunnelManager {
    tunnels: RwLock<HashMap<String, Arc<ActiveTunnel>>>,
    /// Shared SSH sessions keyed by server_id so multiple port mappings on the same server reuse 1 SSH connection.
    sessions: RwLock<HashMap<String, Arc<SharedSshSession>>>,
    /// Per-server mutex to prevent duplicate concurrent SSH handshakes for the same server.
    connect_locks: RwLock<HashMap<String, Arc<Mutex<()>>>>,
}

impl TunnelManager {
    pub fn new() -> Self {
        Self {
            tunnels: RwLock::new(HashMap::new()),
            sessions: RwLock::new(HashMap::new()),
            connect_locks: RwLock::new(HashMap::new()),
        }
    }

    pub fn parse_bind_addr(local_host: &str, port: u16) -> Result<SocketAddr, String> {
        let host = local_host.trim();
        let ip_str = if host.is_empty() { "127.0.0.1" } else { host };
        let ip: IpAddr = ip_str
            .parse()
            .map_err(|_| format!("无效的本地监听地址: {}（请填写如 127.0.0.1 或 0.0.0.0）", ip_str))?;
        Ok(SocketAddr::new(ip, port))
    }

    pub fn check_port_available(local_host: &str, port: u16) -> Result<bool, String> {
        let addr = Self::parse_bind_addr(local_host, port)?;
        Ok(std::net::TcpListener::bind(addr).is_ok())
    }

    async fn get_connect_lock(&self, server_id: &str) -> Arc<Mutex<()>> {
        {
            let guard = self.connect_locks.read().await;
            if let Some(lock) = guard.get(server_id) {
                return lock.clone();
            }
        }
        let mut guard = self.connect_locks.write().await;
        guard
            .entry(server_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    async fn get_or_connect_session(&self, server: &Server) -> Result<Arc<SharedSshSession>, String> {
        let lock = self.get_connect_lock(&server.id).await;
        let _guard = lock.lock().await;

        if let Some(existing) = {
            let guard = self.sessions.read().await;
            guard.get(&server.id).cloned()
        } {
            if !existing.is_closed().await {
                return Ok(existing);
            }
        }

        let handle = connect_ssh(server).await?;
        let shared = Arc::new(SharedSshSession::new(handle));
        {
            let mut guard = self.sessions.write().await;
            guard.insert(server.id.clone(), shared.clone());
        }
        Ok(shared)
    }

    async fn release_session_if_unused(&self, server_id: &str) {
        if server_id.is_empty() {
            return;
        }
        let still_used = {
            let guard = self.tunnels.read().await;
            guard.values().any(|t| {
                if t.rule.server_id != server_id {
                    return false;
                }
                let status = t.get_status();
                status == "running" || status == "connecting"
            })
        };

        if !still_used {
            let removed = {
                let mut guard = self.sessions.write().await;
                guard.remove(server_id)
            };
            if let Some(shared) = removed {
                let handle = shared.handle().await;
                let _ = handle
                    .disconnect(russh::Disconnect::ByApplication, "All tunnels stopped", "en")
                    .await;
            }
        }
    }

    async fn remove_dead_session_if_same(&self, server_id: &str, shared: &Arc<SharedSshSession>) {
        let mut guard = self.sessions.write().await;
        if let Some(existing) = guard.get(server_id) {
            if Arc::ptr_eq(existing, shared) {
                guard.remove(server_id);
            }
        }
    }

    pub async fn get_statuses(&self) -> HashMap<String, TunnelStatus> {
        let guard = self.tunnels.read().await;
        let mut map = HashMap::new();
        for (id, t) in guard.iter() {
            let status = t.get_status();
            let error = t.error.read().map(|e| e.clone()).unwrap_or(None);
            let started_at = t.started_at.read().map(|s| s.clone()).unwrap_or(None);
            map.insert(
                id.clone(),
                TunnelStatus {
                    rule_id: id.clone(),
                    server_id: t.rule.server_id.clone(),
                    status,
                    error,
                    active_connections: t.active_connections.load(Ordering::Relaxed),
                    bytes_in: t.bytes_in.load(Ordering::Relaxed),
                    bytes_out: t.bytes_out.load(Ordering::Relaxed),
                    started_at,
                },
            );
        }
        map
    }

    pub async fn emit_status_change(&self, app: &AppHandle) {
        let statuses = self.get_statuses().await;
        let _ = app.emit("tunnels:statusChanged", statuses);
    }

    pub async fn stop_tunnel(&self, rule_id: &str, app: &AppHandle) -> Result<(), String> {
        let removed = {
            let mut guard = self.tunnels.write().await;
            guard.remove(rule_id)
        };
        if let Some(t) = removed {
            let _ = t.cancel_tx.send(());
            self.release_session_if_unused(&t.rule.server_id).await;
        }
        self.emit_status_change(app).await;
        Ok(())
    }

    pub async fn stop_tunnels_for_server(&self, server_id: &str, app: &AppHandle) -> usize {
        let removed: Vec<Arc<ActiveTunnel>> = {
            let mut guard = self.tunnels.write().await;
            let ids: Vec<String> = guard
                .iter()
                .filter(|(_, t)| t.rule.server_id == server_id)
                .map(|(id, _)| id.clone())
                .collect();
            ids.into_iter()
                .filter_map(|id| guard.remove(&id))
                .collect()
        };

        let count = removed.len();
        for t in removed {
            let _ = t.cancel_tx.send(());
        }
        self.release_session_if_unused(server_id).await;
        self.emit_status_change(app).await;
        count
    }

    pub async fn stop_all(&self) {
        let tunnels: Vec<Arc<ActiveTunnel>> = {
            let mut guard = self.tunnels.write().await;
            guard.drain().map(|(_, t)| t).collect()
        };
        for t in tunnels {
            let _ = t.cancel_tx.send(());
        }
        let sessions: Vec<Arc<SharedSshSession>> = {
            let mut guard = self.sessions.write().await;
            guard.drain().map(|(_, s)| s).collect()
        };
        for shared in sessions {
            let handle = shared.handle().await;
            let _ = handle
                .disconnect(russh::Disconnect::ByApplication, "App exiting", "en")
                .await;
        }
    }

    pub async fn start_tunnels_batch(
        self: &Arc<Self>,
        app: AppHandle,
        rules: Vec<Rule>,
        storage: Arc<StorageManager>,
    ) -> BatchTunnelResult {
        let mut started = Vec::new();
        let mut failed = Vec::new();

        for rule in rules {
            let rule_id = rule.id.clone();
            let rule_name = rule.name.clone();
            let server = match storage.get_server_with_secrets(&rule.server_id) {
                Some(s) => s,
                None => {
                    failed.push(BatchTunnelError {
                        rule_id,
                        rule_name,
                        error: "未找到关联的服务器配置".into(),
                    });
                    continue;
                }
            };

            match self
                .start_tunnel(app.clone(), rule, server, storage.clone())
                .await
            {
                Ok(()) => started.push(rule_id),
                Err(e) => failed.push(BatchTunnelError {
                    rule_id,
                    rule_name,
                    error: e,
                }),
            }
        }

        BatchTunnelResult { started, failed }
    }

    pub async fn start_tunnel(
        self: &Arc<Self>,
        app: AppHandle,
        rule: Rule,
        server: Server,
        storage: Arc<StorageManager>,
    ) -> Result<(), String> {
        let rule_id = rule.id.clone();

        // If running, stop first and give OS a moment to release the listening socket
        let was_active = {
            let guard = self.tunnels.read().await;
            guard.contains_key(&rule_id)
        };
        if was_active {
            self.stop_tunnel(&rule_id, &app).await?;
            tokio::time::sleep(Duration::from_millis(80)).await;
        }

        // Validate bind address & verify port availability
        let bind_addr = match Self::parse_bind_addr(&rule.local_host, rule.local_port) {
            Ok(addr) => addr,
            Err(err) => {
                let tunnel = Arc::new(ActiveTunnel::new(
                    rule,
                    "error",
                    Some(err.clone()),
                    broadcast::channel(1).0,
                ));
                {
                    let mut guard = self.tunnels.write().await;
                    guard.insert(rule_id, tunnel);
                }
                self.emit_status_change(&app).await;
                return Err(err);
            }
        };

        if !Self::check_port_available(&rule.local_host, rule.local_port)? {
            let err = format!(
                "本地地址 {}:{} 已被占用，请更换端口或关闭占用程序",
                bind_addr.ip(),
                rule.local_port
            );
            let tunnel = Arc::new(ActiveTunnel::new(
                rule,
                "error",
                Some(err.clone()),
                broadcast::channel(1).0,
            ));
            {
                let mut guard = self.tunnels.write().await;
                guard.insert(rule_id, tunnel);
            }
            self.emit_status_change(&app).await;
            return Err(err);
        }

        // Mark connecting
        let (cancel_tx, mut cancel_rx) = broadcast::channel::<()>(16);
        let tunnel = Arc::new(ActiveTunnel::new(
            rule.clone(),
            "connecting",
            None,
            cancel_tx.clone(),
        ));

        {
            let mut guard = self.tunnels.write().await;
            guard.insert(rule_id.clone(), tunnel.clone());
        }
        self.emit_status_change(&app).await;

        // Reuse existing shared SSH session for this server or establish a new one
        let shared_session = match self.get_or_connect_session(&server).await {
            Ok(s) => s,
            Err(e) => {
                tunnel.set_state("error", Some(e.clone()));
                self.emit_status_change(&app).await;
                return Err(e);
            }
        };

        // Bind local TCP listener
        let listener = match TcpListener::bind(bind_addr).await {
            Ok(l) => l,
            Err(e) => {
                let err = format!("绑定本地地址 {} 失败: {}", bind_addr, e);
                tunnel.set_state("error", Some(err.clone()));
                self.release_session_if_unused(&server.id).await;
                self.emit_status_change(&app).await;
                return Err(err);
            }
        };

        // Check if cancelled while connecting
        let still_current = {
            let guard = self.tunnels.read().await;
            guard
                .get(&rule_id)
                .map(|existing| Arc::ptr_eq(existing, &tunnel))
                .unwrap_or(false)
        };
        if !still_current {
            self.release_session_if_unused(&server.id).await;
            return Ok(());
        }

        // Mark running and record rule last_used_at
        tunnel.set_state("running", None);
        tunnel.set_started_at(Some(chrono::Utc::now().to_rfc3339()));
        storage.touch_rule_last_used(&rule_id);
        self.emit_status_change(&app).await;

        // Spawn listener & health/traffic loop
        let remote_host = rule.remote_host.clone();
        let remote_port = rule.remote_port as u32;
        let local_port = rule.local_port as u32;
        let bind_ip_str = bind_addr.ip().to_string();
        let manager_clone = self.clone();
        let app_clone = app.clone();
        let rule_id_clone = rule_id.clone();
        let tunnel_clone = tunnel.clone();

        tokio::spawn(async move {
            let mut stats_interval = tokio::time::interval(Duration::from_secs(1));
            stats_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            let mut last_in: u64 = 0;
            let mut last_out: u64 = 0;
            let mut ended_with_error = false;

            loop {
                tokio::select! {
                    _ = cancel_rx.recv() => {
                        break;
                    }
                    _ = stats_interval.tick() => {
                        let cur_in = tunnel_clone.bytes_in.load(Ordering::Relaxed);
                        let cur_out = tunnel_clone.bytes_out.load(Ordering::Relaxed);
                        if cur_in != last_in || cur_out != last_out {
                            last_in = cur_in;
                            last_out = cur_out;
                            manager_clone.emit_status_change(&app_clone).await;
                        }

                        // Detect dropped shared SSH session and coordinate auto-reconnect once per server
                        if shared_session.is_closed().await {
                            let auto_reconnect = storage.get_settings().auto_reconnect;
                            if !auto_reconnect {
                                tunnel_clone.set_state("error", Some("SSH 连接已断开".into()));
                                manager_clone.remove_dead_session_if_same(&server.id, &shared_session).await;
                                ended_with_error = true;
                                break;
                            }

                            tunnel_clone.set_state("connecting", Some("SSH 连接中断，正在自动重连...".into()));
                            manager_clone.emit_status_change(&app_clone).await;

                            let _reconnect_guard = tokio::select! {
                                _ = cancel_rx.recv() => break,
                                g = shared_session.reconnect_lock.lock() => g,
                            };

                            // Another tunnel sharing this server may have already reconnected it
                            if !shared_session.is_closed().await {
                                tunnel_clone.set_state("running", None);
                                manager_clone.emit_status_change(&app_clone).await;
                                continue;
                            }

                            let mut delay_secs: u64 = 2;
                            let mut reconnected = false;
                            loop {
                                tokio::select! {
                                    _ = cancel_rx.recv() => {
                                        break;
                                    }
                                    _ = tokio::time::sleep(Duration::from_secs(delay_secs)) => {}
                                }

                                let target_server = storage
                                    .get_server_with_secrets(&server.id)
                                    .unwrap_or_else(|| server.clone());

                                let connect_res = tokio::select! {
                                    _ = cancel_rx.recv() => break,
                                    res = connect_ssh(&target_server) => res,
                                };

                                match connect_res {
                                    Ok(new_session) => {
                                        shared_session.replace(new_session).await;
                                        tunnel_clone.set_state("running", None);
                                        tunnel_clone.set_started_at(Some(chrono::Utc::now().to_rfc3339()));
                                        manager_clone.emit_status_change(&app_clone).await;
                                        reconnected = true;
                                        break;
                                    }
                                    Err(e) => {
                                        tunnel_clone.set_state(
                                            "connecting",
                                            Some(format!("自动重连失败 ({}s 后重试): {}", delay_secs, e)),
                                        );
                                        manager_clone.emit_status_change(&app_clone).await;
                                        delay_secs = (delay_secs * 2).min(15);
                                    }
                                }
                            }

                            if !reconnected {
                                break;
                            }
                        }
                    }
                    accept_res = listener.accept() => {
                        match accept_res {
                            Ok((mut local_stream, _)) => {
                                let _ = local_stream.set_nodelay(true);
                                let session_handle = shared_session.handle().await;
                                let r_host = remote_host.clone();
                                let orig_ip = bind_ip_str.clone();
                                let conn_counter = tunnel_clone.active_connections.clone();
                                let b_in = tunnel_clone.bytes_in.clone();
                                let b_out = tunnel_clone.bytes_out.clone();
                                let app_notify = app_clone.clone();
                                let mgr = manager_clone.clone();
                                let mut conn_cancel_rx = cancel_tx.subscribe();

                                tokio::spawn(async move {
                                    conn_counter.fetch_add(1, Ordering::Relaxed);
                                    mgr.emit_status_change(&app_notify).await;

                                    match session_handle
                                        .channel_open_direct_tcpip(&r_host, remote_port, &orig_ip, local_port)
                                        .await
                                    {
                                        Ok(channel) => {
                                            let mut channel_stream = channel.into_stream();
                                            let (mut l_rx, mut l_tx) = local_stream.split();
                                            let (mut r_rx, mut r_tx) = tokio::io::split(&mut channel_stream);

                                            let client_to_remote = async {
                                                use tokio::io::{AsyncReadExt, AsyncWriteExt};
                                                let mut buf = [0u8; 16384];
                                                loop {
                                                    match l_rx.read(&mut buf).await {
                                                        Ok(0) => break,
                                                        Ok(n) => {
                                                            b_out.fetch_add(n as u64, Ordering::Relaxed);
                                                            if r_tx.write_all(&buf[..n]).await.is_err() {
                                                                break;
                                                            }
                                                        }
                                                        Err(_) => break,
                                                    }
                                                }
                                                let _ = r_tx.shutdown().await;
                                            };

                                            let remote_to_client = async {
                                                use tokio::io::{AsyncReadExt, AsyncWriteExt};
                                                let mut buf = [0u8; 16384];
                                                loop {
                                                    match r_rx.read(&mut buf).await {
                                                        Ok(0) => break,
                                                        Ok(n) => {
                                                            b_in.fetch_add(n as u64, Ordering::Relaxed);
                                                            if l_tx.write_all(&buf[..n]).await.is_err() {
                                                                break;
                                                            }
                                                        }
                                                        Err(_) => break,
                                                    }
                                                }
                                                let _ = l_tx.shutdown().await;
                                            };

                                            tokio::select! {
                                                _ = conn_cancel_rx.recv() => {}
                                                _ = async {
                                                    tokio::join!(client_to_remote, remote_to_client);
                                                } => {}
                                            }
                                        }
                                        Err(e) => {
                                            eprintln!(
                                                "[TransPort] Failed to open direct-tcpip {}:{} -> {}",
                                                r_host, remote_port, e
                                            );
                                        }
                                    }

                                    conn_counter.fetch_sub(1, Ordering::Relaxed);
                                    mgr.emit_status_change(&app_notify).await;
                                });
                            }
                            Err(e) => {
                                tunnel_clone.set_state("error", Some(format!("本地监听异常退出: {}", e)));
                                ended_with_error = true;
                                break;
                            }
                        }
                    }
                }
            }

            // Cleanup when loop ends; only disconnect the shared SSH session if no other tunnel on this server remains
            if !ended_with_error {
                let mut guard = manager_clone.tunnels.write().await;
                if let Some(existing) = guard.get(&rule_id_clone) {
                    if Arc::ptr_eq(existing, &tunnel_clone) {
                        guard.remove(&rule_id_clone);
                    }
                }
            }

            manager_clone.release_session_if_unused(&server.id).await;
            manager_clone.emit_status_change(&app_clone).await;
        });

        Ok(())
    }
}
