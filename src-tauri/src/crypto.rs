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
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(key_path, hex::encode(key));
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

pub fn decrypt_with_key(cipher_text: &str, key: &[u8; 32]) -> String {
    if !cipher_text.starts_with("enc:") {
        return cipher_text.to_string();
    }

    let parts: Vec<&str> = cipher_text.split(':').collect();
    if parts.len() != 4 {
        return cipher_text.to_string();
    }

    let iv = match hex::decode(parts[1]) {
        Ok(v) if v.len() == 12 => v,
        _ => return cipher_text.to_string(),
    };
    let tag = match hex::decode(parts[2]) {
        Ok(v) if v.len() == 16 => v,
        _ => return cipher_text.to_string(),
    };
    let ciphertext = match hex::decode(parts[3]) {
        Ok(v) => v,
        _ => return cipher_text.to_string(),
    };

    let cipher = Aes256Gcm::new_from_slice(key).expect("Invalid key length");
    let mut iv_arr = [0u8; 12];
    iv_arr.copy_from_slice(&iv);
    let nonce = Nonce::from(iv_arr);

    let mut combined = ciphertext;
    combined.extend_from_slice(&tag);

    match cipher.decrypt(&nonce, combined.as_ref()) {
        Ok(decrypted_bytes) => String::from_utf8(decrypted_bytes).unwrap_or_default(),
        Err(_) => String::new(),
    }
}

pub fn encrypt(plain_text: &str) -> String {
    let key = get_process_key();
    encrypt_with_key(plain_text, &key)
}

pub fn decrypt(cipher_text: &str) -> String {
    let key = get_process_key();
    decrypt_with_key(cipher_text, &key)
}
