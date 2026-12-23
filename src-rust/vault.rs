use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

static SECRET_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(AIza[0-9A-Za-z\-_]{20,}|sk-[A-Za-z0-9\-_]{16,}|gsk_[A-Za-z0-9\-_]{16,}|Bearer\s+[A-Za-z0-9\-_.]{12,}|x-sathi-token[:=]\s*\S+)")
        .expect("valid secret regex")
});

pub fn redact_secrets(input: &str) -> String {
    SECRET_RE.replace_all(input, "[REDACTED]").to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VaultEntry {
    pub api_key_b64: String,
    pub enabled: bool,
    pub base_url: String,
    pub model: String,
}

#[derive(Clone, Debug)]
pub struct DecryptedSecret {
    pub api_key: String,
    pub base_url: String,
    pub model: String,
}

pub struct ApiKeyVault {
    path: PathBuf,
    entries: Mutex<HashMap<String, VaultEntry>>,
}

impl ApiKeyVault {
    pub fn new(path: PathBuf) -> Self {
        let entries = if path.exists() {
            std::fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<HashMap<String, VaultEntry>>(&raw).ok())
                .unwrap_or_default()
        } else {
            HashMap::new()
        };
        Self {
            path,
            entries: Mutex::new(entries),
        }
    }

    fn persist(&self, map: &HashMap<String, VaultEntry>) {
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(map) {
            let _ = std::fs::write(&self.path, json);
        }
    }

    pub fn set_key(
        &self,
        provider: &str,
        api_key: &str,
        enabled: bool,
        base_url: &str,
        model: &str,
    ) -> Result<serde_json::Value, String> {
        let prov = provider.trim().to_lowercase();
        if prov.is_empty() {
            return Err("Provider name is required".to_string());
        }
        let mut map = self.entries.lock().map_err(|_| "Vault lock poisoned".to_string())?;
        map.insert(
            prov.clone(),
            VaultEntry {
                api_key_b64: B64.encode(api_key.trim().as_bytes()),
                enabled,
                base_url: base_url.trim().to_string(),
                model: model.trim().to_string(),
            },
        );
        self.persist(&map);
        Ok(serde_json::json!({
            "ok": true,
            "provider": prov,
            "enabled": enabled
        }))
    }

    pub fn delete_key(&self, provider: &str) -> bool {
        let prov = provider.trim().to_lowercase();
        if let Ok(mut map) = self.entries.lock() {
            let removed = map.remove(&prov).is_some();
            if removed {
                self.persist(&map);
            }
            removed
        } else {
            false
        }
    }

    pub fn get_secret(&self, provider: &str) -> Option<DecryptedSecret> {
        let prov = provider.trim().to_lowercase();
        let map = self.entries.lock().ok()?;
        let entry = map.get(&prov)?;
        if !entry.enabled {
            return None;
        }
        let bytes = B64.decode(&entry.api_key_b64).ok()?;
        let api_key = String::from_utf8(bytes).ok()?;
        if api_key.is_empty() {
            return None;
        }
        Some(DecryptedSecret {
            api_key,
            base_url: entry.base_url.clone(),
            model: entry.model.clone(),
        })
    }

    pub fn get_masked_summary(&self) -> serde_json::Value {
        let mut out = serde_json::Map::new();
        if let Ok(map) = self.entries.lock() {
            for (k, v) in map.iter() {
                let raw = B64
                    .decode(&v.api_key_b64)
                    .ok()
                    .and_then(|b| String::from_utf8(b).ok())
                    .unwrap_or_default();
                let masked = if raw.len() > 8 {
                    format!("{}...{}", &raw[..4], &raw[raw.len() - 4..])
                } else if !raw.is_empty() {
                    "****".to_string()
                } else {
                    String::new()
                };
                out.insert(
                    k.clone(),
                    serde_json::json!({
                        "hasKey": !raw.is_empty(),
                        "masked": masked,
                        "enabled": v.enabled,
                        "baseUrl": v.base_url,
                        "model": v.model,
                    }),
                );
            }
        }
        serde_json::Value::Object(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_redact_secrets() {
        let s = "Failed calling with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234 and sk-proj-1234567890abcdef";
        let out = redact_secrets(s);
        assert!(!out.contains("AIzaSy"));
        assert!(!out.contains("sk-proj-"));
        assert!(out.contains("[REDACTED]"));
    }
}
