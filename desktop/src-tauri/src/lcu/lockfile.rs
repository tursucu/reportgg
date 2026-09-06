//! League Client (LCU) kimlik bilgisi keşfi.
//!
//! Tek gerçeklik kaynağı istemcinin `lockfile`'ıdır:
//! `LeagueClient:<pid>:<port>:<password>:<protocol>`
//!
//! Bu modül BİLEREK platformdan soyutlanmıştır: `LockfileLocator` bir aday yol
//! listesi döndürür, geri kalan her şey saf metin ayrıştırmadır. Böylece
//! macOS'ta (League istemcisi kurulu olmadan) da derlenip test edilebilir.

use std::path::PathBuf;

use base64::Engine as _;
use serde::Serialize;

/// Aday yolları geçersiz kılan ortam değişkeni (geliştirme + test).
pub const LOCKFILE_ENV: &str = "REPORTGG_LCU_LOCKFILE";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LcuCredentials {
    pub pid: u32,
    pub port: u16,
    /// `riot:<password>` basic auth şifresi. Asla UI'ya/loga sızmamalı.
    pub password: String,
    pub protocol: String,
}

/// UI'ya gönderilen güvenli görünüm — şifre YOK.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct LcuCredentialsView {
    pub pid: u32,
    pub port: u16,
    pub protocol: String,
}

impl LcuCredentials {
    pub fn base_url(&self) -> String {
        format!("{}://127.0.0.1:{}", self.protocol, self.port)
    }

    pub fn ws_url(&self) -> String {
        let scheme = if self.protocol.eq_ignore_ascii_case("http") {
            "ws"
        } else {
            "wss"
        };
        format!("{scheme}://127.0.0.1:{}/", self.port)
    }

    /// `Authorization: Basic base64("riot:<password>")`
    pub fn basic_auth_header(&self) -> String {
        let raw = format!("riot:{}", self.password);
        format!(
            "Basic {}",
            base64::engine::general_purpose::STANDARD.encode(raw)
        )
    }

    pub fn view(&self) -> LcuCredentialsView {
        LcuCredentialsView {
            pid: self.pid,
            port: self.port,
            protocol: self.protocol.clone(),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum LockfileError {
    #[error("lockfile bulunamadı (istemci kapalı olabilir)")]
    NotFound,
    #[error("lockfile okunamadı: {0}")]
    Io(#[from] std::io::Error),
    #[error("lockfile biçimi tanınmadı: {0}")]
    Malformed(String),
}

/// `LeagueClient:12345:52123:AbCdEf:https`
///
/// Şifre teorik olarak `:` içerebildiği için baştan/sondan sabit alanları
/// ayırıp ortayı şifre kabul ederiz.
pub fn parse_lockfile(contents: &str) -> Result<LcuCredentials, LockfileError> {
    let line = contents.trim();
    if line.is_empty() {
        return Err(LockfileError::Malformed("boş dosya".into()));
    }
    let parts: Vec<&str> = line.split(':').collect();
    if parts.len() < 5 {
        return Err(LockfileError::Malformed(format!(
            "{} alan bekleniyordu, {} bulundu",
            5,
            parts.len()
        )));
    }
    let pid = parts[1]
        .parse::<u32>()
        .map_err(|_| LockfileError::Malformed(format!("pid ayrıştırılamadı: {}", parts[1])))?;
    let port = parts[2]
        .parse::<u16>()
        .map_err(|_| LockfileError::Malformed(format!("port ayrıştırılamadı: {}", parts[2])))?;
    let protocol = parts[parts.len() - 1].to_ascii_lowercase();
    if protocol != "https" && protocol != "http" {
        return Err(LockfileError::Malformed(format!(
            "protokol tanınmadı: {protocol}"
        )));
    }
    let password = parts[3..parts.len() - 1].join(":");
    if password.is_empty() {
        return Err(LockfileError::Malformed("şifre alanı boş".into()));
    }
    Ok(LcuCredentials {
        pid,
        port,
        password,
        protocol,
    })
}

/// Lockfile'ın nerede aranacağını belirler. Testler kendi implementasyonunu verir.
pub trait LockfileLocator: Send + Sync {
    fn candidates(&self) -> Vec<PathBuf>;
}

/// Üretim keşfi: önce ortam değişkeni, sonra platforma özgü olağan yollar.
#[derive(Debug, Default, Clone, Copy)]
pub struct DefaultLocator;

impl LockfileLocator for DefaultLocator {
    fn candidates(&self) -> Vec<PathBuf> {
        let mut out = Vec::new();
        if let Ok(p) = std::env::var(LOCKFILE_ENV) {
            if !p.trim().is_empty() {
                out.push(PathBuf::from(p));
            }
        }
        out.extend(platform_candidates());
        out
    }
}

#[cfg(target_os = "windows")]
fn platform_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    // Riot'un varsayılan kullanıcı dizini (istemci burada lockfile üretir).
    if let Some(local) = dirs::data_local_dir() {
        out.push(
            local
                .join("Riot Games")
                .join("League of Legends")
                .join("lockfile"),
        );
    }
    // Kurulum dizinleri (bazı kurulumlarda lockfile install kökünde durur).
    for root in [
        r"C:\Riot Games\League of Legends",
        r"C:\Program Files\Riot Games\League of Legends",
        r"C:\Program Files (x86)\Riot Games\League of Legends",
    ] {
        out.push(PathBuf::from(root).join("lockfile"));
    }
    out
}

#[cfg(target_os = "macos")]
fn platform_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/Applications/League of Legends.app/Contents/LoL/lockfile"),
        PathBuf::from("/Applications/Riot Games/League of Legends.app/Contents/LoL/lockfile"),
    ]
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn platform_candidates() -> Vec<PathBuf> {
    // League Linux'ta desteklenmiyor; yalnız ortam değişkeni yolu kalır.
    Vec::new()
}

/// İlk okunabilir lockfile'ı ayrıştırır.
pub fn discover(locator: &dyn LockfileLocator) -> Result<LcuCredentials, LockfileError> {
    let mut last_err: Option<LockfileError> = None;
    for path in locator.candidates() {
        match std::fs::read_to_string(&path) {
            Ok(body) => match parse_lockfile(&body) {
                Ok(c) => return Ok(c),
                Err(e) => last_err = Some(e),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => last_err = Some(LockfileError::Io(e)),
        }
    }
    Err(last_err.unwrap_or(LockfileError::NotFound))
}

/// Windows yedek yolu: lockfile okunamıyorsa (izin/kurulum farkı) istemci
/// sürecinin komut satırından `--app-port` + `--remoting-auth-token` okunur.
/// Bu YALNIZCA süreç meta verisidir — hiçbir oyun dosyasına dokunulmaz.
#[cfg(target_os = "windows")]
pub async fn discover_from_process() -> Result<LcuCredentials, LockfileError> {
    let out = tokio::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_Process -Filter \"name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
        ])
        .output()
        .await?;
    let text = String::from_utf8_lossy(&out.stdout);
    parse_process_args(&text).ok_or(LockfileError::NotFound)
}

#[cfg(not(target_os = "windows"))]
pub async fn discover_from_process() -> Result<LcuCredentials, LockfileError> {
    Err(LockfileError::NotFound)
}

/// LeagueClientUx komut satırından kimlik çıkarır (platformdan bağımsız saf
/// fonksiyon — Windows dışında da test edilebilir).
pub fn parse_process_args(cmdline: &str) -> Option<LcuCredentials> {
    let port = extract_arg(cmdline, "--app-port=")?.parse::<u16>().ok()?;
    let password = extract_arg(cmdline, "--remoting-auth-token=")?;
    Some(LcuCredentials {
        pid: 0,
        port,
        password,
        protocol: "https".into(),
    })
}

fn extract_arg(cmdline: &str, key: &str) -> Option<String> {
    let idx = cmdline.find(key)? + key.len();
    let rest = &cmdline[idx..];
    let val: String = rest
        .chars()
        .take_while(|c| !c.is_whitespace() && *c != '"')
        .collect();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_lockfile() {
        let c = parse_lockfile("LeagueClient:23324:52123:test-pw-1:https\n").unwrap();
        assert_eq!(c.pid, 23324);
        assert_eq!(c.port, 52123);
        assert_eq!(c.password, "test-pw-1");
        assert_eq!(c.protocol, "https");
        assert_eq!(c.base_url(), "https://127.0.0.1:52123");
        assert_eq!(c.ws_url(), "wss://127.0.0.1:52123/");
    }

    #[test]
    fn password_may_contain_colon() {
        let c = parse_lockfile("LeagueClient:1:2:a:b:c:https").unwrap();
        assert_eq!(c.password, "a:b:c");
    }

    #[test]
    fn basic_auth_is_riot_prefixed_base64() {
        let c = parse_lockfile("LeagueClient:1:2:test-pw:https").unwrap();
        // base64("riot:test-pw")
        assert_eq!(c.basic_auth_header(), "Basic cmlvdDp0ZXN0LXB3");
    }

    #[test]
    fn view_hides_password() {
        let c = parse_lockfile("LeagueClient:1:2:test-pw:https").unwrap();
        let json = serde_json::to_string(&c.view()).unwrap();
        assert!(!json.contains("test-pw"), "şifre UI görünümüne sızdı: {json}");
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_lockfile("").is_err());
        assert!(parse_lockfile("nope").is_err());
        assert!(parse_lockfile("LeagueClient:x:2:p:https").is_err());
        assert!(parse_lockfile("LeagueClient:1:2:p:ftp").is_err());
    }

    #[test]
    fn parses_process_command_line() {
        let cmd = r#""C:\Riot Games\League of Legends\LeagueClientUx.exe" --riotclient-app-port=1234 --app-port=52123 --remoting-auth-token=test-token-1 --install-directory=..."#;
        let c = parse_process_args(cmd).unwrap();
        assert_eq!(c.port, 52123);
        assert_eq!(c.password, "test-token-1");
    }

    struct FixedLocator(Vec<PathBuf>);
    impl LockfileLocator for FixedLocator {
        fn candidates(&self) -> Vec<PathBuf> {
            self.0.clone()
        }
    }

    #[test]
    fn discover_walks_candidates_until_one_parses() {
        let dir = std::env::temp_dir().join(format!("rgg-lockfile-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("lockfile");
        std::fs::write(&good, "LeagueClient:9:41111:pw:https").unwrap();
        let loc = FixedLocator(vec![dir.join("missing"), good.clone()]);
        let c = discover(&loc).unwrap();
        assert_eq!(c.port, 41111);
        std::fs::remove_file(good).ok();
    }

    #[test]
    fn env_override_wins_and_default_locator_finds_it() {
        // Geliştirme makinesinde (macOS, istemci yok) kullanılan yol: sahte
        // lockfile'ı REPORTGG_LCU_LOCKFILE ile göster.
        let dir = std::env::temp_dir().join(format!("rgg-env-lockfile-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("lockfile");
        std::fs::write(&f, "LeagueClient:7:50505:test-env-pw:https").unwrap();
        std::env::set_var(LOCKFILE_ENV, &f);
        let c = discover(&DefaultLocator).unwrap();
        assert_eq!(c.port, 50505);
        assert_eq!(c.password, "test-env-pw");
        assert_eq!(
            DefaultLocator.candidates().first().unwrap(),
            &f,
            "ortam değişkeni ilk sırada denenmeli"
        );
        std::env::remove_var(LOCKFILE_ENV);
        std::fs::remove_file(f).ok();
    }

    #[test]
    fn discover_reports_not_found_when_client_absent() {
        let loc = FixedLocator(vec![PathBuf::from("/definitely/not/here/lockfile")]);
        assert!(matches!(discover(&loc), Err(LockfileError::NotFound)));
    }
}
