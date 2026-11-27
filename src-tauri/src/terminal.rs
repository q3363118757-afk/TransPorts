use crate::models::Server;
use crate::ssh::connect_ssh;
use russh::ChannelMsg;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, mpsc, RwLock};

pub struct TerminalSession {
    pub input_tx: mpsc::Sender<Vec<u8>>,
    pub resize_tx: mpsc::Sender<(u32, u32)>,
    pub cancel_tx: broadcast::Sender<()>,
}

pub struct TerminalManager {
    sessions: Arc<RwLock<HashMap<String, Arc<TerminalSession>>>>,
}

/// Incrementally decodes UTF-8 chunks while buffering incomplete trailing multi-byte sequences.
pub fn decode_utf8_stream(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    pending.extend_from_slice(chunk);
    let mut output = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                output.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_len = err.valid_up_to();
                if valid_len > 0 {
                    if let Ok(valid) = std::str::from_utf8(&pending[..valid_len]) {
                        output.push_str(valid);
                    }
                    pending.drain(..valid_len);
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        output.push('\u{FFFD}');
                        pending.drain(..invalid_len);
                    }
                    None => break,
                }
            }
        }
    }
    output
}

impl TerminalManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub async fn create_session(
        &self,
        app: AppHandle,
        session_id: String,
        server: Server,
        cols: u32,
        rows: u32,
    ) -> Result<(), String> {
        // Silently close any existing session with the same id (e.g. reconnect)
        self.close_session_internal(&session_id, None).await;

        let cols = cols.max(20);
        let rows = rows.max(5);

        let session = connect_ssh(&server).await?;
        let channel = session
            .channel_open_session()
            .await
            .map_err(|e| format!("打开 SSH 终端通道失败: {}", e))?;

        channel
            .request_pty(false, "xterm-256color", cols, rows, 0, 0, &[])
            .await
            .map_err(|e| format!("申请 PTY 伪终端失败: {}", e))?;

        channel
            .request_shell(false)
            .await
            .map_err(|e| format!("启动 Shell 交互会话失败: {}", e))?;

        let (input_tx, mut input_rx) = mpsc::channel::<Vec<u8>>(256);
        let (resize_tx, mut resize_rx) = mpsc::channel::<(u32, u32)>(32);
        let (cancel_tx, mut cancel_rx_read) = broadcast::channel::<()>(1);
        let mut cancel_rx_write = cancel_tx.subscribe();

        let term_session = Arc::new(TerminalSession {
            input_tx,
            resize_tx,
            cancel_tx,
        });

        {
            let mut guard = self.sessions.write().await;
            guard.insert(session_id.clone(), term_session.clone());
        }

        let s_id = session_id.clone();
        let app_handle = app.clone();
        let sessions_ref = self.sessions.clone();

        tokio::spawn(async move {
            let (mut read_half, write_half) = channel.split();

            let s_id_read = s_id.clone();
            let app_read = app_handle.clone();
            let read_task = tokio::spawn(async move {
                let mut utf8_pending: Vec<u8> = Vec::new();
                loop {
                    tokio::select! {
                        _ = cancel_rx_read.recv() => break,
                        msg = read_half.wait() => {
                            match msg {
                                Some(ChannelMsg::Data { data })
                                | Some(ChannelMsg::ExtendedData { data, .. }) => {
                                    let text = decode_utf8_stream(&mut utf8_pending, &data);
                                    if !text.is_empty() {
                                        let payload = serde_json::json!({
                                            "sessionId": s_id_read,
                                            "data": text
                                        });
                                        let _ = app_read.emit("terminal:data", payload);
                                    }
                                }
                                Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => {
                                    if !utf8_pending.is_empty() {
                                        let tail = String::from_utf8_lossy(&utf8_pending).to_string();
                                        let payload = serde_json::json!({
                                            "sessionId": s_id_read,
                                            "data": tail
                                        });
                                        let _ = app_read.emit("terminal:data", payload);
                                    }
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                }
            });

            let write_task = tokio::spawn(async move {
                loop {
                    tokio::select! {
                        _ = cancel_rx_write.recv() => break,
                        res = input_rx.recv() => {
                            match res {
                                Some(data) => {
                                    if write_half.data(&data[..]).await.is_err() {
                                        break;
                                    }
                                }
                                None => break,
                            }
                        }
                        res = resize_rx.recv() => {
                            match res {
                                Some((c, r)) => {
                                    let _ = write_half.window_change(c.max(20), r.max(5), 0, 0).await;
                                }
                                None => break,
                            }
                        }
                    }
                }
                let _ = write_half.eof().await;
                let _ = write_half.close().await;
            });

            tokio::select! {
                _ = read_task => {}
                _ = write_task => {}
            }

            let _ = term_session.cancel_tx.send(());
            let _ = session
                .disconnect(russh::Disconnect::ByApplication, "Session closed", "en")
                .await;

            let mut was_current = false;
            {
                let mut guard = sessions_ref.write().await;
                if let Some(existing) = guard.get(&s_id) {
                    if Arc::ptr_eq(existing, &term_session) {
                        guard.remove(&s_id);
                        was_current = true;
                    }
                }
            }

            if was_current {
                let _ = app_handle.emit("terminal:closed", s_id);
            }
        });

        Ok(())
    }

    pub async fn write_session(&self, session_id: &str, data: &str) -> Result<(), String> {
        let session = {
            let guard = self.sessions.read().await;
            guard.get(session_id).cloned()
        };
        if let Some(s) = session {
            s.input_tx
                .send(data.as_bytes().to_vec())
                .await
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub async fn resize_session(
        &self,
        session_id: &str,
        cols: u32,
        rows: u32,
    ) -> Result<(), String> {
        let session = {
            let guard = self.sessions.read().await;
            guard.get(session_id).cloned()
        };
        if let Some(s) = session {
            let _ = s.resize_tx.send((cols, rows)).await;
        }
        Ok(())
    }

    async fn close_session_internal(&self, session_id: &str, app: Option<&AppHandle>) {
        let removed = {
            let mut guard = self.sessions.write().await;
            guard.remove(session_id)
        };
        if let Some(s) = removed {
            let _ = s.cancel_tx.send(());
            if let Some(app_handle) = app {
                let _ = app_handle.emit("terminal:closed", session_id);
            }
        }
    }

    pub async fn close_session(&self, session_id: &str, app: &AppHandle) {
        self.close_session_internal(session_id, Some(app)).await;
    }

    pub async fn close_all(&self) {
        let sessions: Vec<Arc<TerminalSession>> = {
            let mut guard = self.sessions.write().await;
            guard.drain().map(|(_, s)| s).collect()
        };
        for s in sessions {
            let _ = s.cancel_tx.send(());
        }
    }
}
