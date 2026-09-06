//! report.gg masaüstü — Tauri v2 giriş noktası.
//!
//! Katmanlar:
//!   lcu/        League Client keşfi, REST, olay akışı, yazım
//!   api/        report.gg public GraphQL (championDetail)
//!   build_plan  championDetail → aktarılacak somut plan (saf, testli)
//!   settings    kullanıcı ayarları (otomatik/tek-tık/kapalı, kaynak)
//!   supervisor  bağlantı döngüsü + otomatik aktarım tetikleyicisi

pub mod api;
pub mod build_plan;
pub mod lcu;
pub mod settings;
pub mod state;
pub mod supervisor;

use std::sync::Arc;

use tauri::{Emitter, Manager};

use crate::api::PersistentJar;
use crate::lcu::apply;
use crate::lcu::lockfile::{self, DefaultLocator, LockfileLocator};
use crate::lcu::LcuClient;
use crate::settings::{session_path, settings_path, Settings};
use crate::state::{AppState, DesktopState};

/// Oturum çerezinin adı — backend `internal/auth/http.go` ile aynı olmalı.
pub const SESSION_COOKIE: &str = "rgg_session";

#[tauri::command]
fn get_state(state: tauri::State<'_, Arc<AppState>>) -> DesktopState {
    state.snapshot()
}

#[tauri::command]
fn get_settings(state: tauri::State<'_, Arc<AppState>>) -> Settings {
    state.settings()
}

/// Arayüzün TEK ağ kapısı: GraphQL isteğini Rust üzerinden geçirir.
///
/// Neden webview'den değil: oturum HttpOnly çerezle taşınıyor ve webview
/// çapraz kaynak sayılır (SameSite=Lax çerezi XHR'a takmaz + CORS allowlist
/// gerekir). Rust tarafında çerez kavanozu kalıcı ve platformdan bağımsız.
#[tauri::command]
async fn gql(
    app: tauri::AppHandle,
    query: String,
    variables: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let api = app.state::<Arc<AppState>>().inner().api();
    api.query(
        &query,
        variables.unwrap_or_else(|| serde_json::json!({})),
    )
    .await
    .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    api_url: String,
    /// Diskte oturum çerezi duruyor mu — açılışta ağ beklemeden giriş
    /// ekranını atlamak için (kesin doğrulama yine `me` sorgusuyla).
    has_session: bool,
    platform: String,
}

#[tauri::command]
fn app_info(state: tauri::State<'_, Arc<AppState>>) -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        api_url: state.settings().api_url,
        has_session: state.jar.has(SESSION_COOKIE),
        platform: std::env::consts::OS.to_string(),
    }
}

/// Çıkış: `logout` mutasyonu zaten çerezi düşürüyor, bu komut yerel izi de
/// siler (mutasyon ağ hatası verse bile kullanıcı çıkabilmeli).
#[tauri::command]
fn clear_session(state: tauri::State<'_, Arc<AppState>>) -> bool {
    state.jar.clear();
    true
}

#[tauri::command]
fn save_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<AppState>>,
    settings: Settings,
) -> Result<Settings, String> {
    let normalized = settings.normalized();
    normalized
        .save(&state.settings_path)
        .map_err(|e| format!("ayarlar kaydedilemedi: {e}"))?;
    state.retarget_api(&normalized.api_url);
    *state.settings.lock().expect("settings") = normalized.clone();
    // Kaynak değiştiyse mevcut plan bayatlar.
    state.update(|s| s.plan = None);
    let _ = app.emit(supervisor::STATE_EVENT, state.snapshot());
    Ok(normalized)
}

/// Tek-tık aktarım (ve "otomatik" modda elle tekrar).
#[tauri::command]
async fn apply_now(app: tauri::AppHandle) -> Result<crate::lcu::apply::ApplyOutcome, String> {
    let state = app.state::<Arc<AppState>>().inner().clone();
    let settings = state.settings();
    let creds = state
        .credentials()
        .ok_or_else(|| "League Client'a bağlı değil".to_string())?;
    let client = LcuClient::new(&creds).map_err(|e| e.to_string())?;

    let session = apply::champ_select_session(&client)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "şampiyon seçimi aktif değil".to_string())?;

    let plan = state
        .snapshot()
        .plan
        .ok_or_else(|| "hazır bir build planı yok".to_string())?;

    if settings.ranked_only && !state.snapshot().ranked {
        return Err("v1 yalnız dereceli maçlarda aktarım yapar".into());
    }

    let outcome = supervisor::apply_plan(&client, &plan, &settings, &session)
        .await
        .map_err(|e| e.to_string())?;
    state.update(|s| {
        s.last_apply = Some(outcome.clone());
        s.message = Some(format!("{} aktarıldı.", plan.page_name()));
    });
    let _ = app.emit(supervisor::STATE_EVENT, state.snapshot());
    Ok(outcome)
}

/// Tanılama: hangi yollara bakıldı, hangisi bulundu (şifre ASLA dönmez).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LockfileProbe {
    candidates: Vec<String>,
    found: Option<String>,
    credentials: Option<crate::lcu::LcuCredentialsView>,
    error: Option<String>,
}

#[tauri::command]
fn probe_lockfile() -> LockfileProbe {
    let locator = DefaultLocator;
    let candidates: Vec<String> = locator
        .candidates()
        .iter()
        .map(|p| p.display().to_string())
        .collect();
    let found = locator
        .candidates()
        .into_iter()
        .find(|p| p.exists())
        .map(|p| p.display().to_string());
    match lockfile::discover(&locator) {
        Ok(c) => LockfileProbe {
            candidates,
            found,
            credentials: Some(c.view()),
            error: None,
        },
        Err(e) => LockfileProbe {
            candidates,
            found,
            credentials: None,
            error: Some(e.to_string()),
        },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(all(desktop, not(debug_assertions)))]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            let dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("reportgg-desktop"));
            let path = settings_path(&dir);
            let settings = Settings::load(&path).normalized();
            let jar = Arc::new(PersistentJar::load(&session_path(&dir)));
            let state = Arc::new(AppState::new(settings, path, jar));
            app.manage(state);

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                supervisor::run(handle).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            get_settings,
            save_settings,
            apply_now,
            probe_lockfile,
            gql,
            app_info,
            clear_session
        ])
        .run(tauri::generate_context!())
        .expect("Tauri uygulaması başlatılamadı");
}
