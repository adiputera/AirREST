use reqwest::{Certificate, ClientBuilder, Identity, NoProxy, Proxy};
use serde::Deserialize;
use std::path::Path;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfigInput {
    pub(crate) enabled: bool,
    pub(crate) protocol: String,
    pub(crate) host: String,
    pub(crate) port: u16,
    #[serde(default)]
    pub(crate) auth_enabled: bool,
    #[serde(default)]
    pub(crate) username: String,
    #[serde(default)]
    pub(crate) password: Option<String>,
    #[serde(default)]
    pub(crate) bypass_list: Vec<String>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClientCertificateInput {
    #[allow(dead_code)]
    pub(crate) id: String,
    pub(crate) host: String,
    pub(crate) port: Option<u16>,
    pub(crate) enabled: bool,
    pub(crate) cert_path: String,
    pub(crate) key_path: String,
    pub(crate) ca_cert_path: Option<String>,
}

fn check_supported_pem_path(file_path: &str, label: &str) -> Result<(), String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} file path is required."));
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.ends_with(".pfx") || lower.ends_with(".p12") {
        return Err(format!(
            "{label}: PKCS#12 (.pfx/.p12) files are not supported in zero-crate Desktop builds. Export to unencrypted PEM (.crt + .key) using openssl."
        ));
    }
    if !Path::new(trimmed).is_file() {
        return Err(format!("{label} file not found at path: {trimmed}"));
    }
    Ok(())
}

fn validate_unencrypted_pem_key(bytes: &[u8]) -> Result<(), String> {
    let text = String::from_utf8_lossy(bytes);
    if text.contains("BEGIN ENCRYPTED PRIVATE KEY") || text.contains("Proc-Type: 4,ENCRYPTED") {
        return Err(
            "Encrypted private keys with passphrases are not supported in zero-crate Desktop builds. Decrypt the PEM key first (e.g., openssl rsa/pkey without encryption)."
                .to_string(),
        );
    }
    Ok(())
}

fn combine_cert_and_key_pem(cert_bytes: &[u8], key_bytes: &[u8]) -> Vec<u8> {
    let mut combined = Vec::with_capacity(cert_bytes.len() + key_bytes.len() + 2);
    combined.extend_from_slice(cert_bytes);
    if !cert_bytes.ends_with(b"\n") {
        combined.push(b'\n');
    }
    combined.extend_from_slice(key_bytes);
    if !key_bytes.ends_with(b"\n") {
        combined.push(b'\n');
    }
    combined
}

/// Parses and validates PEM certificate, private key, and optional custom CA files without native-tls/PKCS12 crates.
fn load_pem_identity_and_ca(
    cert_path: &str,
    key_path: &str,
    ca_cert_path: Option<&str>,
) -> Result<(Identity, Option<Certificate>), String> {
    check_supported_pem_path(cert_path, "Client certificate")?;
    check_supported_pem_path(key_path, "Private key")?;

    let cert_bytes = std::fs::read(cert_path.trim())
        .map_err(|e| format!("Failed to read client certificate '{}': {}", cert_path.trim(), e))?;
    let key_bytes = std::fs::read(key_path.trim())
        .map_err(|e| format!("Failed to read private key '{}': {}", key_path.trim(), e))?;

    validate_unencrypted_pem_key(&key_bytes)?;
    let combined = combine_cert_and_key_pem(&cert_bytes, &key_bytes);
    let identity = Identity::from_pem(&combined).map_err(|e| {
        format!("Invalid client certificate or unencrypted PKCS#8/PKCS#1/SEC1 PEM private key: {e}")
    })?;

    let ca_cert = if let Some(raw_ca) = ca_cert_path.map(str::trim).filter(|s| !s.is_empty()) {
        check_supported_pem_path(raw_ca, "CA certificate")?;
        let ca_bytes = std::fs::read(raw_ca)
            .map_err(|e| format!("Failed to read CA certificate '{raw_ca}': {e}"))?;
        let parsed = Certificate::from_pem(&ca_bytes)
            .map_err(|e| format!("Invalid CA PEM certificate '{raw_ca}': {e}"))?;
        Some(parsed)
    } else {
        None
    };

    Ok((identity, ca_cert))
}

/// Applies HTTP/HTTPS proxy settings + optional Basic Auth and NO_PROXY bypass rules to a reqwest ClientBuilder.
pub(crate) fn apply_proxy_to_client_builder(
    mut builder: ClientBuilder,
    proxy_cfg: Option<&ProxyConfigInput>,
) -> Result<ClientBuilder, String> {
    let Some(cfg) = proxy_cfg else {
        return Ok(builder);
    };
    if !cfg.enabled {
        return Ok(builder);
    }
    let proto = cfg.protocol.trim().to_ascii_lowercase();
    if proto.starts_with("socks") {
        return Err(
            "SOCKS5 proxies are not supported in zero-crate Desktop builds; use http:// or https://."
                .to_string(),
        );
    }
    if proto != "http" && proto != "https" {
        return Err(format!("Unsupported proxy protocol '{proto}'; use http or https."));
    }
    let host = cfg.host.trim();
    if host.is_empty() || host.contains("://") || host.chars().any(char::is_whitespace) {
        return Err("Proxy host must be a valid hostname or IP address.".to_string());
    }
    if cfg.port == 0 {
        return Err("Proxy port must be between 1 and 65535.".to_string());
    }

    let proxy_url = format!("{proto}://{host}:{}", cfg.port);
    let mut proxy = Proxy::all(&proxy_url)
        .map_err(|e| format!("Invalid proxy configuration '{proxy_url}': {e}"))?;
    if cfg.auth_enabled && (!cfg.username.trim().is_empty() || cfg.password.as_deref().is_some_and(|p| !p.is_empty())) {
        proxy = proxy.basic_auth(cfg.username.trim(), cfg.password.as_deref().unwrap_or(""));
    }
    let bypass_csv: Vec<String> = cfg
        .bypass_list
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if !bypass_csv.is_empty() {
        proxy = proxy.no_proxy(NoProxy::from_string(&bypass_csv.join(",")));
    }

    builder = builder.proxy(proxy);
    Ok(builder)
}

/// Applies a validated ClientCertificateInput (PEM identity + optional CA certificate) to a reqwest ClientBuilder.
pub(crate) fn apply_cert_rule_to_client_builder(
    mut builder: ClientBuilder,
    cert_rule: &ClientCertificateInput,
) -> Result<ClientBuilder, String> {
    let (identity, ca_opt) = load_pem_identity_and_ca(
        &cert_rule.cert_path,
        &cert_rule.key_path,
        cert_rule.ca_cert_path.as_deref(),
    )?;
    builder = builder.identity(identity);
    if let Some(ca) = ca_opt {
        builder = builder.add_root_certificate(ca);
    }
    Ok(builder)
}

fn normalize_cert_host_pattern(pattern: &str) -> String {
    let trimmed = pattern.trim().to_ascii_lowercase();
    let no_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(&trimmed);
    no_scheme.split('/').next().unwrap_or("").to_string()
}

/// Finds the first enabled ClientCertificateInput matching the target HTTPS URL host/port.
pub(crate) fn match_client_cert_for_url<'a>(
    rules: &'a [ClientCertificateInput],
    target_url: &str,
) -> Option<&'a ClientCertificateInput> {
    let parsed = url::Url::parse(target_url).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    let target_host = parsed.host_str()?.to_ascii_lowercase();
    let target_port = parsed.port().unwrap_or(443);

    for rule in rules {
        if !rule.enabled || rule.cert_path.trim().is_empty() || rule.key_path.trim().is_empty() {
            continue;
        }
        let pattern = normalize_cert_host_pattern(&rule.host);
        if pattern.is_empty() {
            continue;
        }
        let host_ok = if let Some(suffix) = pattern.strip_prefix("*.") {
            !suffix.is_empty()
                && target_host.ends_with(&format!(".{suffix}"))
                && target_host.len() > suffix.len() + 1
        } else {
            target_host == pattern
        };
        if !host_ok {
            continue;
        }
        if let Some(port) = rule.port
            && port > 0
            && target_port != port
        {
            continue;
        }
        return Some(rule);
    }
    None
}

#[tauri::command]
pub fn validate_client_certificate_files(
    cert_path: String,
    key_path: String,
    ca_cert_path: Option<String>,
) -> Result<(), String> {
    load_pem_identity_and_ca(&cert_path, &key_path, ca_cert_path.as_deref()).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::Client;

    #[test]
    fn validates_and_rejects_socks5_proxy() {
        let socks = ProxyConfigInput {
            enabled: true,
            protocol: "socks5".to_string(),
            host: "127.0.0.1".to_string(),
            port: 1080,
            auth_enabled: false,
            username: String::new(),
            password: None,
            bypass_list: vec![],
        };
        let err = apply_proxy_to_client_builder(Client::builder(), Some(&socks))
            .unwrap_err();
        assert!(err.contains("SOCKS5 proxies are not supported"));
    }

    #[test]
    fn applies_valid_http_proxy_with_auth_and_bypass() {
        let http_proxy = ProxyConfigInput {
            enabled: true,
            protocol: "http".to_string(),
            host: "127.0.0.1".to_string(),
            port: 8888,
            auth_enabled: true,
            username: "alice".to_string(),
            password: Some("s3cr3t".to_string()),
            bypass_list: vec!["localhost".to_string(), "*.internal".to_string()],
        };
        let built = apply_proxy_to_client_builder(Client::builder(), Some(&http_proxy))
            .expect("http proxy config should succeed")
            .build();
        assert!(built.is_ok());
    }

    #[test]
    fn rejects_pfx_and_encrypted_pem_with_actionable_errors() {
        let pfx_err = validate_client_certificate_files(
            "/tmp/client.pfx".to_string(),
            "/tmp/key.pem".to_string(),
            None,
        )
        .unwrap_err();
        assert!(pfx_err.contains("PKCS#12 (.pfx/.p12)"));

        let enc_err = validate_unencrypted_pem_key(b"-----BEGIN ENCRYPTED PRIVATE KEY-----\nabc");
        assert!(enc_err.is_err());
        assert!(enc_err.unwrap_err().contains("Encrypted private keys"));
    }

    #[test]
    fn matches_exact_and_wildcard_mtls_hosts_and_ports() {
        let rules = vec![
            ClientCertificateInput {
                id: "1".to_string(),
                host: "*.mtls.example.com".to_string(),
                port: Some(8443),
                enabled: true,
                cert_path: "/tmp/c.pem".to_string(),
                key_path: "/tmp/k.pem".to_string(),
                ca_cert_path: None,
            },
            ClientCertificateInput {
                id: "2".to_string(),
                host: "exact.local".to_string(),
                port: None,
                enabled: true,
                cert_path: "/tmp/c2.pem".to_string(),
                key_path: "/tmp/k2.pem".to_string(),
                ca_cert_path: None,
            },
        ];

        assert_eq!(
            match_client_cert_for_url(&rules, "https://api.mtls.example.com:8443/v1").map(|r| r.id.as_str()),
            Some("1")
        );
        assert!(match_client_cert_for_url(&rules, "https://api.mtls.example.com/v1").is_none());
        assert!(match_client_cert_for_url(&rules, "http://exact.local/v1").is_none());
        assert_eq!(
            match_client_cert_for_url(&rules, "https://exact.local:9443/v1").map(|r| r.id.as_str()),
            Some("2")
        );
    }
}
