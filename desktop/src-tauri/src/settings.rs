//! Kullanıcı ayarları — diskte JSON, Tauri'den bağımsız (testlenebilir).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::build_plan::BuildSource;

/// Aktarım davranışı: otomatik | tek-tık | kapalı.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ApplyMode {
    #[default]
    Auto,
    OneClick,
    Off,
}

/// v1 kapsamı: YALNIZ dereceli. ARAM/Arena/URF için backend'de queue 450/1700/
/// 900 ingest+agregasyonu yok (bkz. CLAUDE.md 9b "Modes") — o veri gelmeden
/// mod bazlı aktarım açılmaz.
pub const RANKED_QUEUES: [i64; 2] = [420, 440];

pub fn is_ranked_queue(queue_id: i64) -> bool {
    RANKED_QUEUES.contains(&queue_id)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub mode: ApplyMode,
    pub source: BuildSource,
    pub apply_runes: bool,
    pub apply_spells: bool,
    pub apply_item_sets: bool,
    /// Boş rün sayfası yuvası yoksa kullanıcının bir sayfasını geri dönüştür.
    /// Varsayılan KAPALI — kullanıcının sayfasını izinsiz silmeyiz.
    pub recycle_rune_page_when_full: bool,
    /// v1'de her zaman true; UI'da kilitli gösterilir.
    pub ranked_only: bool,
    pub tier: String,
    pub region: String,
    pub api_url: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            mode: ApplyMode::Auto,
            source: BuildSource::MostPopular,
            apply_runes: true,
            apply_spells: true,
            apply_item_sets: true,
            recycle_rune_page_when_full: false,
            ranked_only: true,
            tier: "EMERALD+".into(),
            region: "GLOBAL".into(),
            api_url: default_api_url(),
        }
    }
}

pub fn default_api_url() -> String {
    if let Ok(v) = std::env::var("REPORTGG_API_URL") {
        if !v.trim().is_empty() {
            return v;
        }
    }
    if cfg!(debug_assertions) {
        "http://127.0.0.1:8080/query".into()
    } else {
        // TODO(rgg-backend): public GraphQL host'u (api.report.gg) yayına
        // alınmadan üretim derlemesi veri çekemez.
        "https://api.report.gg/query".into()
    }
}

impl Settings {
    pub fn load(path: &Path) -> Self {
        match std::fs::read_to_string(path) {
            Ok(body) => serde_json::from_str(&body).unwrap_or_default(),
            Err(_) => Self::default(),
        }
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, serde_json::to_vec_pretty(self)?)
    }

    /// v1 kısıtı burada zorlanır: dereceli dışı kuyruk asla aktarılmaz.
    pub fn normalized(mut self) -> Self {
        self.ranked_only = true;
        if self.api_url.trim().is_empty() {
            self.api_url = default_api_url();
        }
        if self.tier.trim().is_empty() {
            self.tier = "EMERALD+".into();
        }
        if self.region.trim().is_empty() {
            self.region = "GLOBAL".into();
        }
        self
    }
}

pub fn settings_path(config_dir: &Path) -> PathBuf {
    config_dir.join("settings.json")
}

/// Oturum çerez kavanozu. Ayarlardan AYRI dosya: kullanıcı ayar dosyasını
/// paylaşsa/yedeklese bile oturum jetonu onunla gitmez.
pub fn session_path(config_dir: &Path) -> PathBuf {
    config_dir.join("session.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranked_only_is_enforced() {
        let mut s = Settings::default();
        s.ranked_only = false;
        assert!(s.normalized().ranked_only);
        assert!(is_ranked_queue(420));
        assert!(is_ranked_queue(440));
        assert!(!is_ranked_queue(450)); // ARAM — v1 kapsam dışı
        assert!(!is_ranked_queue(1700)); // Arena
    }

    #[test]
    fn round_trips_through_disk() {
        let dir = std::env::temp_dir().join(format!("rgg-settings-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = settings_path(&dir);
        let mut s = Settings::default();
        s.mode = ApplyMode::OneClick;
        s.source = BuildSource::HighestWinrate;
        s.save(&p).unwrap();
        let back = Settings::load(&p);
        assert_eq!(back.mode, ApplyMode::OneClick);
        assert_eq!(back.source, BuildSource::HighestWinrate);
        std::fs::remove_file(p).ok();
    }

    #[test]
    fn missing_or_corrupt_file_falls_back_to_defaults() {
        let s = Settings::load(Path::new("/definitely/not/here.json"));
        assert_eq!(s.mode, ApplyMode::Auto);
    }

    #[test]
    fn partial_json_keeps_defaults_for_new_fields() {
        let dir = std::env::temp_dir().join(format!("rgg-settings-p-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("s.json");
        std::fs::write(&p, r#"{"mode":"off"}"#).unwrap();
        let s = Settings::load(&p);
        assert_eq!(s.mode, ApplyMode::Off);
        assert!(s.apply_runes, "eksik alanlar varsayılana düşmeli");
        std::fs::remove_file(p).ok();
    }
}
