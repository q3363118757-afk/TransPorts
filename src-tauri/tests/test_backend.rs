use app_lib::crypto::{decrypt, encrypt};
use app_lib::models::{Rule, Server};
use app_lib::ssh::{connect_ssh, normalize_ssh_host};
use app_lib::storage::StorageManager;
use app_lib::terminal::decode_utf8_stream;
use app_lib::tunnel::TunnelManager;

#[test]
fn test_encryption_roundtrip() {
    let original = "super-secret-password-123!@#$";
    let encrypted = encrypt(original);
    assert!(encrypted.starts_with("enc:"));
    let decrypted = decrypt(&encrypted);
    assert_eq!(decrypted, original);
}

#[test]
fn test_partial_json_deserialization() {
    let new_server_json = r#"{
        "host": "192.0.2.50",
        "port": 22,
        "username": "ubuntu",
        "authType": "password",
        "password": "secret"
    }"#;
    let srv: Server =
        serde_json::from_str(new_server_json).expect("New server payload must deserialize");
    assert_eq!(srv.id, "");
    assert_eq!(srv.name, "");
    assert_eq!(srv.host, "192.0.2.50");
    assert!(!srv.has_passphrase);

    // Backward compatible rule without localHost / id / serverId
    let new_rule_json = r#"{
        "name": "Redis 模板",
        "localPort": 16379,
        "remoteHost": "127.0.0.1",
        "remotePort": 6379,
        "category": "数据库"
    }"#;
    let rule: Rule =
        serde_json::from_str(new_rule_json).expect("New rule template must deserialize");
    assert_eq!(rule.id, "");
    assert_eq!(rule.server_id, "");
    assert_eq!(rule.local_host, "127.0.0.1");
    assert_eq!(rule.local_port, 16379);
}

#[test]
fn test_storage_manager_passphrase_and_batch_rules() {
    let temp_dir = std::env::temp_dir().join(format!(
        "transport_test_{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let temp_file = temp_dir.join("transport_store.json");
    let storage = StorageManager::from_path(temp_file.clone());

    let test_server = Server {
        id: "".into(),
        name: "测试服务器".into(),
        host: "192.0.2.10".into(),
        port: 22,
        username: "root".into(),
        auth_type: "key".into(),
        password: None,
        private_key: Some(
            "-----BEGIN OPENSSH PRIVATE KEY-----\nTEST\n-----END OPENSSH PRIVATE KEY-----".into(),
        ),
        passphrase: Some("my-secret-passphrase".into()),
        has_password: false,
        has_private_key: false,
        has_passphrase: false,
        tag: "生产环境".into(),
        created_at: "".into(),
    };

    let saved = storage.save_server(test_server).expect("Save server failed");
    assert!(saved.id.starts_with("srv-"));
    assert!(!saved.created_at.is_empty());
    assert!(saved.private_key.is_none());
    assert!(saved.passphrase.is_none());
    assert!(saved.has_private_key);
    assert!(saved.has_passphrase);

    // Master key should be persisted in the isolated temp dir
    assert!(temp_dir.join("master.key").exists());

    let raw_disk = std::fs::read_to_string(&temp_file).expect("Store file must exist");
    assert!(!raw_disk.contains("my-secret-passphrase"));
    assert!(!raw_disk.contains("BEGIN OPENSSH PRIVATE KEY"));

    // Updating without resending secrets preserves encrypted credentials
    let mut edited = saved.clone();
    edited.name = "更新后的名称".into();
    let updated = storage.save_server(edited).expect("Update server failed");
    assert!(updated.has_private_key);
    assert!(updated.has_passphrase);

    // Re-opening from disk with persisted master.key must decrypt seamlessly
    let reopened = StorageManager::from_path(temp_file.clone());
    let with_secrets = reopened
        .get_server_with_secrets(&saved.id)
        .expect("Must exist");
    assert_eq!(
        with_secrets.passphrase.as_deref(),
        Some("my-secret-passphrase")
    );

    // Batch save multiple port mappings for the same server in one flush
    let batch = vec![
        Rule {
            id: "".into(),
            name: "MySQL".into(),
            server_id: saved.id.clone(),
            local_host: "127.0.0.1".into(),
            local_port: 33060,
            remote_host: "127.0.0.1".into(),
            remote_port: 3306,
            category: "数据库".into(),
            auto_start: false,
            last_used_at: None,
            created_at: "".into(),
        },
        Rule {
            id: "".into(),
            name: "Redis".into(),
            server_id: saved.id.clone(),
            local_host: "0.0.0.0".into(),
            local_port: 16379,
            remote_host: "127.0.0.1".into(),
            remote_port: 6379,
            category: "数据库".into(),
            auto_start: false,
            last_used_at: None,
            created_at: "".into(),
        },
        Rule {
            id: "".into(),
            name: "Jupyter".into(),
            server_id: saved.id.clone(),
            local_host: "".into(),
            local_port: 18888,
            remote_host: "".into(),
            remote_port: 8888,
            category: "开发环境".into(),
            auto_start: false,
            last_used_at: None,
            created_at: "".into(),
        },
    ];

    let saved_batch = storage
        .save_rules_batch(batch)
        .expect("Batch save rules failed");
    assert_eq!(saved_batch.len(), 3);
    assert_ne!(saved_batch[0].id, saved_batch[1].id);
    assert_ne!(saved_batch[1].id, saved_batch[2].id);
    assert_eq!(saved_batch[1].local_host, "0.0.0.0");
    assert_eq!(saved_batch[2].local_host, "127.0.0.1");
    assert_eq!(saved_batch[2].remote_host, "127.0.0.1");

    let by_server = storage.get_rules_by_server(&saved.id);
    assert_eq!(by_server.len(), 3);

    storage.touch_rule_last_used(&saved_batch[0].id);
    let refreshed = storage
        .get_rules()
        .into_iter()
        .find(|r| r.id == saved_batch[0].id)
        .expect("Rule must exist");
    assert!(refreshed.last_used_at.is_some());

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_bind_addr_parsing() {
    let loopback = TunnelManager::parse_bind_addr("", 8080).unwrap();
    assert_eq!(loopback.to_string(), "127.0.0.1:8080");

    let lan = TunnelManager::parse_bind_addr("0.0.0.0", 9000).unwrap();
    assert_eq!(lan.to_string(), "0.0.0.0:9000");

    assert!(TunnelManager::parse_bind_addr("not-an-ip", 8080).is_err());
}

#[test]
fn test_utf8_stream_decoder() {
    let text = "你好，TransPort 终端 🚀！";
    let bytes = text.as_bytes();
    let mut pending = Vec::new();
    let mut reconstructed = String::new();

    for chunk in bytes.chunks(2) {
        reconstructed.push_str(&decode_utf8_stream(&mut pending, chunk));
    }

    assert!(pending.is_empty());
    assert_eq!(reconstructed, text);
}

#[test]
fn test_russh_rsa_key_support() {
    let mut rng = rand::rng();
    let rsa_key =
        russh::keys::PrivateKey::random(&mut rng, russh::keys::Algorithm::Rsa { hash: None })
            .expect("russh rsa feature must be enabled to support RSA keys");
    let pem = rsa_key
        .to_openssh(russh::keys::ssh_key::LineEnding::LF)
        .expect("RSA key must encode to OpenSSH PEM");
    let decoded = russh::keys::decode_secret_key(&pem, None)
        .expect("decode_secret_key must decode RSA private keys");
    assert!(matches!(
        decoded.algorithm(),
        russh::keys::Algorithm::Rsa { .. }
    ));
}

#[test]
fn test_ipv6_host_normalization() {
    assert_eq!(normalize_ssh_host("  192.0.2.10  "), "192.0.2.10");
    assert_eq!(normalize_ssh_host("[::1]"), "::1");
    assert_eq!(normalize_ssh_host("fd00::1"), "fd00::1");
    assert_eq!(normalize_ssh_host("  [2001:db8::42] "), "2001:db8::42");
}

#[test]
fn test_cross_device_portable_backup_and_key_replacement() {
    let base = std::env::temp_dir().join(format!(
        "transport_portable_{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let dir_a = base.join("machine_a");
    let dir_b = base.join("machine_b");
    let store_a = StorageManager::from_path(dir_a.join("transport_store.json"));
    let store_b = StorageManager::from_path(dir_b.join("transport_store.json"));

    let srv = Server {
        id: "".into(),
        name: "Key Server".into(),
        host: "192.0.2.99".into(),
        port: 22,
        username: "admin".into(),
        auth_type: "key".into(),
        password: None,
        private_key: Some("KEY-V1".into()),
        passphrase: Some("old-passphrase".into()),
        has_password: false,
        has_private_key: false,
        has_passphrase: false,
        tag: "prod".into(),
        created_at: "".into(),
    };
    let saved = store_a.save_server(srv).expect("Save on Machine A");
    assert!(saved.has_passphrase);

    // Export from Machine A and import on Machine B (different master.key!)
    let backup_json = store_a.export_data().expect("Export on Machine A");
    store_b
        .import_data(&backup_json)
        .expect("Import on Machine B must succeed");

    let restored = store_b
        .get_server_with_secrets(&saved.id)
        .expect("Restored server must exist on Machine B");
    assert_eq!(restored.private_key.as_deref(), Some("KEY-V1"));
    assert_eq!(restored.passphrase.as_deref(), Some("old-passphrase"));

    // Replacing with a new unencrypted key (passphrase = None) must clear stale passphrase
    let mut replace_key = restored.clone();
    replace_key.private_key = Some("KEY-V2-NO-PASS".into());
    replace_key.passphrase = None;
    let updated = store_b.save_server(replace_key).expect("Replace key");
    assert!(!updated.has_passphrase);
    let after = store_b.get_server_with_secrets(&saved.id).unwrap();
    assert_eq!(after.private_key.as_deref(), Some("KEY-V2-NO-PASS"));
    assert!(after.passphrase.is_none());

    // Importing raw disk file from Machine A (encrypted with A's master.key) into Machine B must fail cleanly
    let raw_disk_a = std::fs::read_to_string(dir_a.join("transport_store.json")).unwrap();
    assert!(
        store_b.import_data(&raw_disk_a).is_err(),
        "Foreign raw encrypted store must return an explicit decryption error"
    );

    let _ = std::fs::remove_dir_all(&base);
}

#[tokio::test]
#[ignore = "requires live SSH host via TRANSPORT_TEST_HOST env var"]
async fn test_ssh_handshake_live_host() {
    let host = std::env::var("TRANSPORT_TEST_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let server = Server {
        id: "target-1".into(),
        name: "Test SSH Host".into(),
        host,
        port: 22,
        username: "root".into(),
        auth_type: "none".into(),
        password: None,
        private_key: None,
        passphrase: None,
        has_password: false,
        has_private_key: false,
        has_passphrase: false,
        tag: "Test".into(),
        created_at: "".into(),
    };

    let res = connect_ssh(&server).await;
    match res {
        Ok(_) => println!("SSH connection & auth succeeded!"),
        Err(e) => {
            println!("SSH handshake result: {}", e);
            assert!(
                e.contains("认证") || e.contains("无法连接") || e.contains("超时"),
                "Unexpected error: {}",
                e
            );
        }
    }
}
