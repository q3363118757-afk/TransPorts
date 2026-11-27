use crate::models::AutoStartTarget;
use rand::RngExt;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener as StdTcpListener, TcpStream as StdTcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub struct SingleInstanceGuard {
    lock_path: PathBuf,
    listener: Option<StdTcpListener>,
    token: String,
}

impl SingleInstanceGuard {
    fn lock_file_path(data_dir: &Path) -> PathBuf {
        data_dir.join("instance.lock")
    }

    /// Tries to notify an already-running TransPort instance.
    /// Returns `Ok(None)` if forwarded to an existing instance (caller should exit immediately),
    /// or `Ok(Some(guard))` if this process is the primary instance.
    pub fn acquire_or_forward(
        data_dir: &Path,
        autostart: Option<&AutoStartTarget>,
    ) -> Option<Self> {
        let lock_path = Self::lock_file_path(data_dir);

        // Attempt to connect to an existing instance if lock file exists
        if let Ok(content) = fs::read_to_string(&lock_path) {
            if let Some((port_str, token)) = content.trim().split_once(':') {
                if let Ok(port) = port_str.parse::<u16>() {
                    let addr = SocketAddr::from(([127, 0, 0, 1], port));
                    if let Ok(mut stream) =
                        StdTcpStream::connect_timeout(&addr, Duration::from_millis(300))
                    {
                        let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                        let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
                        let payload = match autostart {
                            Some(target) => serde_json::to_string(target).unwrap_or_default(),
                            None => "SHOW".to_string(),
                        };
                        let line = format!("{}|{}\n", token, payload);
                        if stream.write_all(line.as_bytes()).is_ok() {
                            let mut resp = String::new();
                            let mut reader = BufReader::new(stream);
                            if reader.read_line(&mut resp).is_ok() && resp.trim() == "OK" {
                                return None;
                            }
                        }
                    }
                }
            }
        }

        // Bind an ephemeral loopback listener for future instances to wake us up
        let listener = match StdTcpListener::bind(("127.0.0.1", 0)) {
            Ok(l) => l,
            Err(_) => {
                return Some(Self {
                    lock_path,
                    listener: None,
                    token: String::new(),
                });
            }
        };

        let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
        let mut token_bytes = [0u8; 16];
        rand::rng().fill(&mut token_bytes);
        let token = hex::encode(token_bytes);

        if port > 0 {
            if let Some(parent) = lock_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::write(&lock_path, format!("{}:{}", port, token));
        }

        Some(Self {
            lock_path,
            listener: Some(listener),
            token,
        })
    }

    pub fn spawn_listener(&mut self, app: AppHandle) {
        let Some(std_listener) = self.listener.take() else {
            return;
        };
        let expected_token = self.token.clone();

        std::thread::spawn(move || {
            for stream_res in std_listener.incoming() {
                let Ok(mut stream) = stream_res else {
                    break;
                };
                let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                let mut line = String::new();
                let read_ok = {
                    let mut reader = BufReader::new(&stream);
                    reader.read_line(&mut line).is_ok()
                };
                if !read_ok {
                    continue;
                }

                if let Some((token, payload)) = line.trim().split_once('|') {
                    if token != expected_token {
                        continue;
                    }

                    let _ = stream.write_all(b"OK\n");

                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.show();
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }

                    if payload != "SHOW" && !payload.is_empty() {
                        if let Ok(target) = serde_json::from_str::<AutoStartTarget>(payload) {
                            let _ = app.emit("tunnels:autoStart", target);
                        }
                    }
                }
            }
        });
    }

    pub fn cleanup(&self) {
        let _ = fs::remove_file(&self.lock_path);
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        self.cleanup();
    }
}
