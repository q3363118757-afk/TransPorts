use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use rand::RngExt;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use std::sync::OnceLock;

static PROCESS_FALLBACK_KEY: OnceLock<[u8; 32]> = OnceLock::new();

fn derive_key_from_secret(secret: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(secret.as_bytes());
    let result = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&result);
    key
}

fn generate_random_key() -> [u8; 32] {
    let mut key = [0u8; 32];
    rand::rng().fill(&mut key);
    key
}

fn get_process_key() -> [u8; 32] {
    *PROCESS_FALLBACK_KEY.get_or_init(|| {
        if let Ok(secret) = std::env::var("TRANSPORT_SECRET") {
            if !secret.is_empty() {
                return derive_key_from_secret(&secret);
            }
        }
        generate_random_key()
    })
}

/// Loads a per-installation 32-byte AES-256 master key from `key_path`, or generates and persists a new random key.
/// If the `TRANSPORT_SECRET` environment variable is set, derives the key from it instead.
pub fn load_or_create_key(key_path: &Path) -> [u8; 32] {
    if let Ok(secret) = std::env::var("TRANSPORT_SECRET") {
        if !secret.is_empty() {
            return derive_key_from_secret(&secret);
        }
    }

    if let Ok(content) = fs::read_to_string(key_path) {
        if let Ok(bytes) = hex::decode(content.trim()) {
            if bytes.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&bytes);
                return key;
            }
        }
    }

    let key = generate_random_key();
    if let Some(parent) = key_path.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            eprintln!("Failed to create master key directory {:?}: {}", parent, e);
        }
    }
    if let Err(e) = fs::write(key_path, hex::encode(key)) {
        eprintln!("Failed to persist master key {:?}: {}", key_path, e);
    }
    key
}

pub fn encrypt_with_key(plain_text: &str, key: &[u8; 32]) -> String {
    if plain_text.is_empty() {
        return String::new();
    }
    let cipher = Aes256Gcm::new_from_slice(key).expect("Invalid key length");

    let mut iv = [0u8; 12];
    rand::rng().fill(&mut iv);
    let nonce = Nonce::from(iv);

    match cipher.encrypt(&nonce, plain_text.as_bytes()) {
        Ok(encrypted_bytes) => {
            if encrypted_bytes.len() < 16 {
                return plain_text.to_string();
            }
            let split_pos = encrypted_bytes.len() - 16;
            let ciphertext = &encrypted_bytes[..split_pos];
            let tag = &encrypted_bytes[split_pos..];

            format!(
                "enc:{}:{}:{}",
                hex::encode(iv),
                hex::encode(tag),
                hex::encode(ciphertext)
            )
        }
        Err(_) => plain_text.to_string(),
    }
}

/// Strict decryption returning `Err` if ciphertext is corrupted or encrypted with a different key.
pub fn try_decrypt_with_key(cipher_text: &str, key: &[u8; 32]) -> Result<String, String> {
    if !cipher_text.starts_with("enc:") {
        return Ok(cipher_text.to_string());
    }

    let parts: Vec<&str> = cipher_text.split(':').collect();
    if parts.len() != 4 {
        return Err("无效的密文格式".into());
    }

    let iv = hex::decode(parts[1])
        .ok()
        .filter(|v| v.len() == 12)
        .ok_or_else(|| "无效的密文 IV".to_string())?;
    let tag = hex::decode(parts[2])
        .ok()
        .filter(|v| v.len() == 16)
        .ok_or_else(|| "无效的密文认证标签".to_string())?;
    let ciphertext = hex::decode(parts[3]).map_err(|_| "无效的密文内容".to_string())?;

    let cipher = Aes256Gcm::new_from_slice(key).expect("Invalid key length");
    let mut iv_arr = [0u8; 12];
    iv_arr.copy_from_slice(&iv);
    let nonce = Nonce::from(iv_arr);

    let mut combined = ciphertext;
    combined.extend_from_slice(&tag);

    let decrypted_bytes = cipher
        .decrypt(&nonce, combined.as_ref())
        .map_err(|_| "密文解密失败（可能来自另一台设备加密的旧版备份，无法用当前主密钥解开）".to_string())?;

    String::from_utf8(decrypted_bytes).map_err(|_| "解密结果非有效 UTF-8".to_string())
}

pub fn decrypt_with_key(cipher_text: &str, key: &[u8; 32]) -> String {
    try_decrypt_with_key(cipher_text, key).unwrap_or_default()
}

pub fn encrypt(plain_text: &str) -> String {
    let key = get_process_key();
    encrypt_with_key(plain_text, &key)
}

pub fn decrypt(cipher_text: &str) -> String {
    let key = get_process_key();
    decrypt_with_key(cipher_text, &key)
}
