use crate::models::Server;
use russh::client::KeyboardInteractiveAuthResponse;
use std::sync::Arc;
use std::time::Duration;

pub struct SimpleClientHandler;

impl russh::client::Handler for SimpleClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_public_key: &russh::keys::PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        Ok(true)
    }
}

/// Normalizes host input (strips optional `[...]` brackets for IPv6 literals).
pub fn normalize_ssh_host(raw: &str) -> &str {
    let trimmed = raw.trim();
    trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(trimmed)
}

async fn try_keyboard_interactive_password(
    session: &mut russh::client::Handle<SimpleClientHandler>,
    username: &str,
    password: &str,
) -> Result<bool, String> {
    let mut reply = session
        .authenticate_keyboard_interactive_start(username, None)
        .await
        .map_err(|e| format!("Keyboard-Interactive 认证异常: {}", e))?;

    for _ in 0..5 {
        match reply {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                let responses = vec![password.to_string(); prompts.len()];
                reply = session
                    .authenticate_keyboard_interactive_respond(responses)
                    .await
                    .map_err(|e| format!("Keyboard-Interactive 响应异常: {}", e))?;
            }
        }
    }

    Ok(false)
}

pub async fn connect_ssh(
    server: &Server,
) -> Result<russh::client::Handle<SimpleClientHandler>, String> {
    let mut config = russh::client::Config::default();
    config.keepalive_interval = Some(Duration::from_secs(15));
    config.keepalive_max = 3;
    config.nodelay = true;
    let config = Arc::new(config);
    let handler = SimpleClientHandler;

    let host = normalize_ssh_host(&server.host);
    let display_target = if host.contains(':') {
        format!("[{}]:{}", host, server.port)
    } else {
        format!("{}:{}", host, server.port)
    };

    // Pass `(host, port)` tuple so Rust ToSocketAddrs natively resolves IPv4, IPv6, and domain names
    let mut session = tokio::time::timeout(
        Duration::from_secs(15),
        russh::client::connect(config, (host, server.port), handler),
    )
    .await
    .map_err(|_| {
        format!(
            "连接目标服务器 {} 超时（15 秒），请检查地址、端口或网络状态",
            display_target
        )
    })?
    .map_err(|e| format!("无法连接到目标服务器 {}: {}", display_target, e))?;

    match server.auth_type.as_str() {
        "none" => {
            let auth_res = session
                .authenticate_none(&server.username)
                .await
                .map_err(|e| format!("无密码(None/Tailscale)认证异常: {}", e))?;
            if !auth_res.success() {
                return Err("目标服务器拒绝免密/None认证，请提供密码或私钥".into());
            }
        }
        "password" => {
            let password = server.password.as_deref().unwrap_or_default();
            if password.is_empty() {
                return Err("未提供服务器密码，请在配置中填写密码或切换为免密模式".into());
            }
            let auth_res = session
                .authenticate_password(&server.username, password)
                .await
                .map_err(|e| format!("密码认证异常: {}", e))?;
            if !auth_res.success() {
                // Automatically fall back to PAM keyboard-interactive (common on Debian/Ubuntu/macOS/FreeBSD)
                let kb_ok = try_keyboard_interactive_password(
                    &mut session,
                    &server.username,
                    password,
                )
                .await
                .unwrap_or(false);
                if !kb_ok {
                    return Err("密码认证失败，用户名或密码错误".into());
                }
            }
        }
        "key" => {
            let key_data = server.private_key.as_deref().unwrap_or_default();
            if key_data.trim().is_empty() {
                return Err("未提供 SSH 私钥数据".into());
            }
            let passphrase = server.passphrase.as_deref().filter(|p| !p.is_empty());
            let raw_key = russh::keys::decode_secret_key(key_data, passphrase)
                .map_err(|e| format!("私钥解析失败 (可能需要 Passphrase 或格式不符): {}", e))?;

            let hash_alg = if matches!(raw_key.algorithm(), russh::keys::Algorithm::Rsa { .. }) {
                match session.best_supported_rsa_hash().await {
                    Ok(Some(alg)) => alg,
                    _ => Some(russh::keys::HashAlg::Sha256),
                }
            } else {
                None
            };

            let key_pair =
                russh::keys::PrivateKeyWithHashAlg::new(Arc::new(raw_key), hash_alg);
            let auth_res = session
                .authenticate_publickey(&server.username, key_pair)
                .await
                .map_err(|e| format!("密钥认证异常: {}", e))?;
            if !auth_res.success() {
                return Err(
                    "密钥认证被服务器拒绝，请确认公钥已写入目标主机 authorized_keys".into(),
                );
            }
        }
        other => {
            return Err(format!("不支持的认证方式: {}", other));
        }
    }

    Ok(session)
}

pub async fn test_ssh_connection(server: &Server) -> Result<String, String> {
    let session = connect_ssh(server).await?;
    let _ = session
        .disconnect(russh::Disconnect::ByApplication, "", "en")
        .await;
    Ok("连接与认证测试完全成功！".into())
}
