//! Uygulama durumu — UI'ya tek bir anlık görüntü (snapshot) olarak akar.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::api::{ApiClient, PersistentJar};
use crate::build_plan::BuildPlan;
use crate::lcu::apply::ApplyOutcome;
use crate::lcu::LcuCredentials;
use crate::settings::Settings;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Connection {
    /// League Client çalışmıyor ya da lockfile okunamıyor.
    #[default]
    Disconnected,
    /// Lockfile bulundu, kimlik doğrulandı.
    Connected,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DesktopState {
    pub connection: Connection,
    pub port: Option<u16>,
    pub summoner: Option<String>,
    /// LCU gameflow fazı: None | Lobby | Matchmaking | ChampSelect | InProgress …
    pub phase: String,
    pub queue_id: Option<i64>,
    pub ranked: bool,
    pub champion: Option<String>,
    pub champion_id: Option<i64>,
    pub opponent: Option<String>,
    pub role: Option<String>,
    pub locked: bool,
    pub plan: Option<BuildPlan>,
    pub last_apply: Option<ApplyOutcome>,
    /// Kullanıcıya gösterilecek son durum/uyarı metni.
    pub message: Option<String>,
    pub error: Option<String>,
}

impl DesktopState {
    /// Champ select bittiğinde maç-özgü alanlar temizlenir.
    pub fn clear_champ_select(&mut self) {
        self.champion = None;
        self.champion_id = None;
        self.opponent = None;
        self.role = None;
        self.locked = false;
        self.plan = None;
        self.queue_id = None;
        self.ranked = false;
    }
}

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    /// Oturumlu report.gg istemcisi. Ayarlardaki uç değişince yenilenir;
    /// çerez kavanozu aynı kalır (Arc paylaşımlı).
    pub api: Mutex<ApiClient>,
    pub jar: Arc<PersistentJar>,
    pub snapshot: Mutex<DesktopState>,
    /// championId → alias (LCU champion-summary'den, oturum başında bir kez).
    pub aliases: Mutex<HashMap<i64, String>>,
    pub creds: Mutex<Option<LcuCredentials>>,
    /// Aynı seçim için tekrar tekrar yazmayı engelleyen anahtar.
    pub applied_key: Mutex<Option<String>>,
}

impl AppState {
    pub fn new(settings: Settings, settings_path: PathBuf, jar: Arc<PersistentJar>) -> Self {
        let api = ApiClient::with_jar(settings.api_url.clone(), jar.clone());
        Self {
            settings: Mutex::new(settings),
            settings_path,
            api: Mutex::new(api),
            jar,
            snapshot: Mutex::new(DesktopState::default()),
            aliases: Mutex::new(HashMap::new()),
            creds: Mutex::new(None),
            applied_key: Mutex::new(None),
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().expect("settings mutex").clone()
    }

    pub fn api(&self) -> ApiClient {
        self.api.lock().expect("api mutex").clone()
    }

    /// Ayarlardaki API ucu değiştiğinde istemciyi yeniden kur.
    pub fn retarget_api(&self, url: &str) {
        let mut guard = self.api.lock().expect("api mutex");
        if guard.url() != url {
            *guard = ApiClient::with_jar(url.to_string(), self.jar.clone());
        }
    }

    pub fn snapshot(&self) -> DesktopState {
        self.snapshot.lock().expect("snapshot mutex").clone()
    }

    pub fn credentials(&self) -> Option<LcuCredentials> {
        self.creds.lock().expect("creds mutex").clone()
    }

    pub fn update<F: FnOnce(&mut DesktopState)>(&self, f: F) -> DesktopState {
        let mut s = self.snapshot.lock().expect("snapshot mutex");
        f(&mut s);
        s.clone()
    }

    pub fn alias(&self, champion_id: i64) -> Option<String> {
        self.aliases
            .lock()
            .expect("aliases mutex")
            .get(&champion_id)
            .cloned()
    }
}
