//! Kalıcı çerez kavanozu.
//!
//! Backend oturumu **HttpOnly çerezle** taşıyor (`rgg_session`, 30 gün,
//! SameSite=Lax). Bu tasarım tarayıcı için kurulmuş; masaüstünde iki sorun
//! çıkarır:
//!
//!   1. Webview'den (`tauri://localhost`) yapılan istek **çapraz kaynak**tır —
//!      SameSite=Lax çerezi XHR'a takmaz, ayrıca CORS allowlist'e ayrı bir
//!      origin eklemek gerekir.
//!   2. Webview çerez deposunun kalıcılığı platforma bağlıdır (WebView2 /
//!      WKWebView); "yeniden açılışta giriş sorma" garantisi veremez.
//!
//! Çözüm: **ağ trafiğinin tamamı Rust tarafında.** reqwest'in çerez sağlayıcısı
//! bu kavanoz; kavanoz diske (`session.json`) yazılıyor. Webview hiç ağ
//! görmüyor → CSP dar kalıyor, CORS devreye hiç girmiyor, oturum uygulama
//! kapansa da duruyor.
//!
//! Kapsam bilinçli olarak dar: tek bir GraphQL ucuyla konuşuyoruz, o yüzden
//! çerezler **host bazında** saklanır (Domain niteliği yok sayılır) ve Path
//! her zaman "/" kabul edilir. Süre için `Max-Age` esas alınır (RFC 6265'te de
//! `Expires`'tan önceliklidir); yalnız `Expires` gönderen bir çerez oturumluk
//! sayılır ve saklanır.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use reqwest::header::HeaderValue;
use reqwest::Url;
use serde::{Deserialize, Serialize};

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoredCookie {
    pub name: String,
    pub value: String,
    /// Unix saniye; None = oturumluk (uygulama kapanınca da saklarız —
    /// masaüstünde "oturum" uygulamanın ömrü değil, kullanıcının kararıdır).
    #[serde(default)]
    pub expires: Option<i64>,
}

impl StoredCookie {
    fn alive(&self, now: i64) -> bool {
        self.expires.map(|e| e > now).unwrap_or(true)
    }
}

/// Tek bir `Set-Cookie` başlığını çözer. Silme talimatı (`Max-Age<=0`) da
/// buradan `expires` geçmişte olacak şekilde döner.
pub fn parse_set_cookie(raw: &str, now: i64) -> Option<StoredCookie> {
    let mut parts = raw.split(';');
    let (name, value) = parts.next()?.split_once('=')?;
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    let mut expires = None;
    for attr in parts {
        let (k, v) = match attr.split_once('=') {
            Some((k, v)) => (k.trim().to_ascii_lowercase(), v.trim().to_string()),
            None => (attr.trim().to_ascii_lowercase(), String::new()),
        };
        if k == "max-age" {
            if let Ok(secs) = v.parse::<i64>() {
                // Max-Age her zaman kazanır; negatif/sıfır = hemen sil.
                expires = Some(if secs <= 0 { now - 1 } else { now + secs });
            }
        }
    }
    Some(StoredCookie {
        name: name.to_string(),
        value: value.trim().to_string(),
        expires,
    })
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct JarFile {
    /// host → (çerez adı → çerez)
    hosts: BTreeMap<String, BTreeMap<String, StoredCookie>>,
}

/// Diske yazan, reqwest'e takılabilen çerez deposu.
#[derive(Debug)]
pub struct PersistentJar {
    inner: Mutex<JarFile>,
    path: Option<PathBuf>,
}

impl PersistentJar {
    /// Diskten yükler; dosya yoksa/bozuksa boş kavanozla başlar.
    pub fn load(path: &Path) -> Self {
        let inner = std::fs::read_to_string(path)
            .ok()
            .and_then(|b| serde_json::from_str::<JarFile>(&b).ok())
            .unwrap_or_default();
        Self {
            inner: Mutex::new(inner),
            path: Some(path.to_path_buf()),
        }
    }

    /// Diske yazmayan kavanoz (testler).
    pub fn ephemeral() -> Self {
        Self {
            inner: Mutex::new(JarFile::default()),
            path: None,
        }
    }

    /// Oturum çerezi var mı — açılışta "giriş ekranını atlayabilir miyiz"
    /// sorusunun ucuz cevabı (ağ isteği atmaz).
    pub fn has(&self, name: &str) -> bool {
        let now = now_secs();
        self.inner
            .lock()
            .expect("jar mutex")
            .hosts
            .values()
            .any(|m| m.get(name).map(|c| c.alive(now)).unwrap_or(false))
    }

    /// Çıkışta çağrılır: her şeyi düşür ve diskteki izi de sil.
    pub fn clear(&self) {
        self.inner.lock().expect("jar mutex").hosts.clear();
        self.persist();
    }

    fn persist(&self) {
        let Some(path) = &self.path else { return };
        let body = {
            let guard = self.inner.lock().expect("jar mutex");
            match serde_json::to_vec_pretty(&*guard) {
                Ok(b) => b,
                Err(_) => return,
            }
        };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if std::fs::write(path, body).is_ok() {
            // Oturum jetonu = şifre kadar hassas. Sahibinden başkası okumasın.
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
            }
        }
    }
}

impl reqwest::cookie::CookieStore for PersistentJar {
    fn set_cookies(&self, headers: &mut dyn Iterator<Item = &HeaderValue>, url: &Url) {
        let Some(host) = url.host_str().map(|h| h.to_ascii_lowercase()) else {
            return;
        };
        let now = now_secs();
        let mut touched = false;
        {
            let mut guard = self.inner.lock().expect("jar mutex");
            let bucket = guard.hosts.entry(host).or_default();
            for h in headers {
                let Ok(raw) = h.to_str() else { continue };
                let Some(cookie) = parse_set_cookie(raw, now) else {
                    continue;
                };
                touched = true;
                if cookie.alive(now) {
                    bucket.insert(cookie.name.clone(), cookie);
                } else {
                    bucket.remove(&cookie.name);
                }
            }
        }
        if touched {
            self.persist();
        }
    }

    fn cookies(&self, url: &Url) -> Option<HeaderValue> {
        let host = url.host_str()?.to_ascii_lowercase();
        let now = now_secs();
        let guard = self.inner.lock().expect("jar mutex");
        let bucket = guard.hosts.get(&host)?;
        let line = bucket
            .values()
            .filter(|c| c.alive(now))
            .map(|c| format!("{}={}", c.name, c.value))
            .collect::<Vec<_>>()
            .join("; ");
        if line.is_empty() {
            return None;
        }
        HeaderValue::from_str(&line).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::cookie::CookieStore;

    fn header(v: &str) -> HeaderValue {
        HeaderValue::from_str(v).unwrap()
    }

    #[test]
    fn parses_session_cookie_with_max_age() {
        let c = parse_set_cookie(
            "rgg_session=abc123; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Max-Age=2592000; HttpOnly; SameSite=Lax",
            1_000,
        )
        .unwrap();
        assert_eq!(c.name, "rgg_session");
        assert_eq!(c.value, "abc123");
        assert_eq!(c.expires, Some(1_000 + 2_592_000));
    }

    #[test]
    fn negative_max_age_marks_deletion() {
        let c = parse_set_cookie("rgg_session=; Path=/; Max-Age=-1; HttpOnly", 1_000).unwrap();
        assert!(!c.alive(1_000), "Max-Age<=0 çerezi ölü olmalı");
    }

    #[test]
    fn round_trips_through_reqwest_store() {
        let jar = PersistentJar::ephemeral();
        let url = Url::parse("http://127.0.0.1:8080/query").unwrap();
        jar.set_cookies(
            &mut [header("rgg_session=tok; Path=/; Max-Age=600; HttpOnly")].iter(),
            &url,
        );
        assert!(jar.has("rgg_session"));
        assert_eq!(jar.cookies(&url).unwrap().to_str().unwrap(), "rgg_session=tok");

        // logout: aynı adı MaxAge=-1 ile geri gönderir.
        jar.set_cookies(&mut [header("rgg_session=; Path=/; Max-Age=-1")].iter(), &url);
        assert!(!jar.has("rgg_session"));
        assert!(jar.cookies(&url).is_none());
    }

    #[test]
    fn cookies_are_scoped_to_host() {
        let jar = PersistentJar::ephemeral();
        let a = Url::parse("http://127.0.0.1:8080/query").unwrap();
        let b = Url::parse("https://api.report.gg/query").unwrap();
        jar.set_cookies(&mut [header("rgg_session=local; Max-Age=600")].iter(), &a);
        assert!(jar.cookies(&b).is_none(), "başka host'a çerez sızmamalı");
    }

    #[test]
    fn survives_restart_on_disk() {
        let dir = std::env::temp_dir().join(format!("rgg-jar-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("session.json");
        let url = Url::parse("http://127.0.0.1:8080/query").unwrap();
        {
            let jar = PersistentJar::load(&path);
            jar.set_cookies(&mut [header("rgg_session=keep; Max-Age=600")].iter(), &url);
        }
        let again = PersistentJar::load(&path);
        assert!(again.has("rgg_session"), "yeniden açılışta oturum durmalı");
        again.clear();
        assert!(!PersistentJar::load(&path).has("rgg_session"));
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn expired_cookie_is_not_sent() {
        let jar = PersistentJar::ephemeral();
        let url = Url::parse("http://127.0.0.1:8080/query").unwrap();
        jar.set_cookies(&mut [header("a=1; Max-Age=1")].iter(), &url);
        // Süresi dolmuş gibi davranması için doğrudan geçmişe çekiyoruz.
        {
            let mut g = jar.inner.lock().unwrap();
            g.hosts.get_mut("127.0.0.1").unwrap().get_mut("a").unwrap().expires = Some(1);
        }
        assert!(jar.cookies(&url).is_none());
    }
}
