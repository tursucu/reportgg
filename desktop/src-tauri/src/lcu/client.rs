//! LCU REST istemcisi.
//!
//! İstemci 127.0.0.1'de kendi imzaladığı bir sertifika sunar. Sertifika
//! doğrulaması YALNIZCA loopback adresi için devre dışı bırakılır; taban URL
//! loopback değilse istemci kurulmayı reddeder.

use serde::de::DeserializeOwned;
use serde_json::Value;

#[derive(Debug, thiserror::Error)]
pub enum LcuError {
    #[error("istemci bağlantısı kurulamadı: {0}")]
    Transport(#[from] reqwest::Error),
    #[error("LCU {status} — {path}: {body}")]
    Status {
        status: u16,
        path: String,
        body: String,
    },
    #[error("beklenmeyen gövde ({path}): {source}")]
    Decode {
        path: String,
        #[source]
        source: serde_json::Error,
    },
    #[error("güvenlik: LCU istemcisi yalnız loopback adrese bağlanabilir ({0})")]
    NonLoopback(String),
}

#[derive(Clone)]
pub struct LcuClient {
    http: reqwest::Client,
    base: String,
    auth: String,
}

fn is_loopback(base: &str) -> bool {
    let host = base
        .split("://")
        .nth(1)
        .unwrap_or(base)
        .split('/')
        .next()
        .unwrap_or("")
        .rsplit_once(':')
        .map(|(h, _)| h)
        .unwrap_or("");
    matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1")
}

impl LcuClient {
    pub fn new(creds: &super::lockfile::LcuCredentials) -> Result<Self, LcuError> {
        Self::with_base(creds.base_url(), creds.basic_auth_header())
    }

    /// Testler ve mock sunucular için: taban URL + hazır Authorization başlığı.
    pub fn with_base(base: impl Into<String>, auth_header: impl Into<String>) -> Result<Self, LcuError> {
        let base = base.into();
        let base = base.trim_end_matches('/').to_string();
        if !is_loopback(&base) {
            return Err(LcuError::NonLoopback(base));
        }
        let http = reqwest::Client::builder()
            // Riot'un lokal sertifikası CA zincirinde değil. Yalnız loopback.
            .danger_accept_invalid_certs(true)
            .timeout(std::time::Duration::from_secs(8))
            .build()?;
        Ok(Self {
            http,
            base,
            auth: auth_header.into(),
        })
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn send(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<(u16, String), LcuError> {
        let url = format!("{}{}", self.base, path);
        let mut req = self
            .http
            .request(method, url)
            .header(reqwest::header::AUTHORIZATION, &self.auth)
            .header(reqwest::header::ACCEPT, "application/json");
        if let Some(b) = body {
            req = req.json(b);
        }
        let res = req.send().await?;
        let status = res.status().as_u16();
        let text = res.text().await?;
        Ok((status, text))
    }

    async fn json<T: DeserializeOwned>(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<T, LcuError> {
        let (status, text) = self.send(method, path, body).await?;
        if !(200..300).contains(&status) {
            return Err(LcuError::Status {
                status,
                path: path.to_string(),
                body: truncate(&text, 400),
            });
        }
        // 204/boş gövde → null olarak çöz (Option<T> hedefleri için).
        let raw = if text.trim().is_empty() { "null" } else { &text };
        serde_json::from_str(raw).map_err(|source| LcuError::Decode {
            path: path.to_string(),
            source,
        })
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, LcuError> {
        self.json(reqwest::Method::GET, path, None).await
    }

    pub async fn post<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T, LcuError> {
        self.json(reqwest::Method::POST, path, Some(body)).await
    }

    pub async fn put<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T, LcuError> {
        self.json(reqwest::Method::PUT, path, Some(body)).await
    }

    pub async fn patch<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T, LcuError> {
        self.json(reqwest::Method::PATCH, path, Some(body)).await
    }

    pub async fn delete(&self, path: &str) -> Result<(), LcuError> {
        let (status, text) = self.send(reqwest::Method::DELETE, path, None).await?;
        if !(200..300).contains(&status) && status != 404 {
            return Err(LcuError::Status {
                status,
                path: path.to_string(),
                body: truncate(&text, 400),
            });
        }
        Ok(())
    }
}

/// Debug çıktısında Authorization başlığı ASLA görünmez (log/panik güvenliği).
impl std::fmt::Debug for LcuClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LcuClient")
            .field("base", &self.base)
            .field("auth", &"<redacted>")
            .finish()
    }
}

fn truncate(s: &str, n: usize) -> String {
    if s.len() <= n {
        s.to_string()
    } else {
        format!("{}…", &s[..n])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_loopback_base() {
        let err = LcuClient::with_base("https://evil.example.com:443", "Basic x").unwrap_err();
        assert!(matches!(err, LcuError::NonLoopback(_)));
    }

    #[test]
    fn debug_output_redacts_credentials() {
        let c = LcuClient::with_base("https://127.0.0.1:52123", "Basic cmlvdDp0ZXN0LXB3").unwrap();
        let dbg = format!("{c:?}");
        assert!(!dbg.contains("cmlvdDp0ZXN0LXB3"), "kimlik debug'a sızdı: {dbg}");
        assert!(dbg.contains("<redacted>"));
    }

    #[test]
    fn accepts_loopback_variants() {
        assert!(LcuClient::with_base("https://127.0.0.1:52123", "Basic x").is_ok());
        assert!(LcuClient::with_base("http://localhost:8123/", "Basic x").is_ok());
    }
}
