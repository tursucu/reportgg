//! Bağlantı süpervizörü: lockfile'ı yoklar, istemciye bağlanır, champ select
//! olaylarını dinler ve ayarlara göre aktarımı tetikler.
//!
//! İstemci yokken de sağlıklı çalışır: keşif başarısızsa döngü "Disconnected"
//! durumunda bekler, macOS geliştirme makinesinde de aynen böyle davranır.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc;

use crate::api::ApiClient;
use crate::build_plan::{lcu_position_to_role, plan_from_detail, BuildPlan, PlanInput};
use crate::lcu::apply::{self, ApplyOutcome};
use crate::lcu::events::{stream_events, LcuEvent};
use crate::lcu::lockfile::{self, DefaultLocator};
use crate::lcu::models::ChampSelectSession;
use crate::lcu::LcuClient;
use crate::settings::{is_ranked_queue, ApplyMode, Settings};
use crate::state::{AppState, Connection};

pub const STATE_EVENT: &str = "rgg:state";

const RECONNECT_DELAY: Duration = Duration::from_secs(3);

fn push(app: &AppHandle) {
    let state = app.state::<Arc<AppState>>();
    let snap = state.snapshot();
    let _ = app.emit(STATE_EVENT, snap);
}

/// Uygulama açık olduğu sürece çalışan ana döngü.
pub async fn run(app: AppHandle) {
    loop {
        let state = app.state::<Arc<AppState>>().inner().clone();

        let creds = match lockfile::discover(&DefaultLocator) {
            Ok(c) => Some(c),
            // Windows'ta lockfile izin sorunuysa süreç komut satırı yedeği.
            Err(_) => lockfile::discover_from_process().await.ok(),
        };

        let Some(creds) = creds else {
            state.update(|s| {
                s.connection = Connection::Disconnected;
                s.port = None;
                s.summoner = None;
                s.phase = "None".into();
                s.clear_champ_select();
                s.message = Some("League Client bekleniyor…".into());
            });
            *state.creds.lock().expect("creds") = None;
            push(&app);
            tokio::time::sleep(RECONNECT_DELAY).await;
            continue;
        };

        let client = match LcuClient::new(&creds) {
            Ok(c) => c,
            Err(e) => {
                state.update(|s| s.error = Some(e.to_string()));
                push(&app);
                tokio::time::sleep(RECONNECT_DELAY).await;
                continue;
            }
        };

        // Kimlik doğrulama + istemcinin gerçekten ayakta olduğunun kanıtı.
        let summoner = match apply::current_summoner(&client).await {
            Ok(s) => s,
            Err(_) => {
                // Lockfile bayat olabilir (istemci kapanmış, dosya kalmış).
                state.update(|s| {
                    s.connection = Connection::Disconnected;
                    s.message = Some("Lockfile bulundu ama istemci yanıt vermiyor…".into());
                });
                push(&app);
                tokio::time::sleep(RECONNECT_DELAY).await;
                continue;
            }
        };

        *state.creds.lock().expect("creds") = Some(creds.clone());
        if let Ok(map) = apply::champion_alias_map(&client).await {
            *state.aliases.lock().expect("aliases") = map;
        }

        let name = if summoner.game_name.is_empty() {
            summoner.display_name.clone()
        } else {
            format!("{}#{}", summoner.game_name, summoner.tag_line)
        };
        state.update(|s| {
            s.connection = Connection::Connected;
            s.port = Some(creds.port);
            s.summoner = Some(name);
            s.error = None;
            s.message = Some("İstemciye bağlanıldı.".into());
        });
        push(&app);

        // Uygulama champ select ortasında açılmış olabilir — mevcut durumu al.
        if let Ok(Some(session)) = apply::champ_select_session(&client).await {
            handle_champ_select(&app, &client, &session).await;
        }
        if let Ok(phase) = apply::gameflow_phase(&client).await {
            state.update(|s| s.phase = phase);
            push(&app);
        }

        // Olay akışı — bağlantı düşene kadar burada kalınır.
        let (tx, mut rx) = mpsc::channel::<LcuEvent>(64);
        let ws_creds = creds.clone();
        let ws = tauri::async_runtime::spawn(async move { stream_events(&ws_creds, tx).await });

        while let Some(ev) = rx.recv().await {
            match ev {
                LcuEvent::ChampSelect(session) => {
                    handle_champ_select(&app, &client, &session).await;
                }
                LcuEvent::ChampSelectEnded => {
                    *state.applied_key.lock().expect("applied") = None;
                    state.update(|s| {
                        s.clear_champ_select();
                        s.message = Some("Şampiyon seçimi bitti.".into());
                    });
                    push(&app);
                }
                LcuEvent::GameflowPhase(phase) => {
                    if phase != "ChampSelect" {
                        *state.applied_key.lock().expect("applied") = None;
                    }
                    state.update(|s| s.phase = phase);
                    push(&app);
                }
            }
        }

        let _ = ws.await;
        state.update(|s| {
            s.connection = Connection::Disconnected;
            s.clear_champ_select();
            s.message = Some("İstemci bağlantısı koptu, yeniden denenecek…".into());
        });
        push(&app);
        tokio::time::sleep(RECONNECT_DELAY).await;
    }
}

/// Champ select oturumunu değerlendirir: kuyruk dereceli mi, şampiyon seçildi
/// mi, plan güncel mi — ve ayara göre otomatik aktarımı yapar.
pub async fn handle_champ_select(app: &AppHandle, client: &LcuClient, session: &ChampSelectSession) {
    let state = app.state::<Arc<AppState>>().inner().clone();
    let settings = state.settings();

    let queue_id = resolve_queue_id(client).await;
    let ranked = queue_id.map(is_ranked_queue).unwrap_or(false);

    let locked_id = session.locked_champion_id();
    let champion_id = locked_id.or_else(|| session.hovered_champion_id());
    let role = session
        .assigned_position()
        .and_then(|p| lcu_position_to_role(&p))
        .map(|r| r.to_string());
    let champion = champion_id.and_then(|id| state.alias(id));
    let opponent = session
        .opponent_champion_id()
        .and_then(|id| state.alias(id));

    state.update(|s| {
        s.queue_id = queue_id;
        s.ranked = ranked;
        s.champion_id = champion_id;
        s.champion = champion.clone();
        s.role = role.clone();
        s.opponent = opponent.clone();
        s.locked = locked_id.is_some();
    });

    let Some(champion_name) = champion.clone() else {
        state.update(|s| s.message = Some("Şampiyon seçimi bekleniyor…".into()));
        push(app);
        return;
    };

    // v1 kapsam kilidi: yalnız dereceli (420/440).
    if settings.ranked_only && !ranked {
        state.update(|s| {
            s.plan = None;
            s.message = Some(format!(
                "Bu kuyruk (queue {}) v1 kapsamı dışında — masaüstü aktarımı yalnız dereceli maçlarda çalışır.",
                queue_id.map(|q| q.to_string()).unwrap_or_else(|| "?".into())
            ));
        });
        push(app);
        return;
    }

    // Plan yalnız (şampiyon, rol, kaynak) değiştiğinde yeniden çekilir.
    let plan_key = format!(
        "{}|{}|{:?}",
        champion_name,
        role.clone().unwrap_or_default(),
        settings.source
    );
    let need_plan = state
        .snapshot()
        .plan
        .as_ref()
        .map(|p| {
            format!(
                "{}|{}|{:?}",
                p.champion,
                p.role.clone().unwrap_or_default(),
                p.source
            ) != plan_key
        })
        .unwrap_or(true);

    if need_plan {
        state.update(|s| s.message = Some(format!("{champion_name} için build alınıyor…")));
        push(app);
        let api = ApiClient::new(settings.api_url.clone());
        match api
            .champion_detail(
                &champion_name,
                queue_id.unwrap_or(420),
                &settings.tier,
                &settings.region,
                role.as_deref(),
            )
            .await
        {
            Ok(detail) => {
                let plan = plan_from_detail(PlanInput {
                    detail: &detail,
                    champion_id: champion_id.unwrap_or(0),
                    role: role.clone(),
                    source: settings.source,
                    opponent: opponent.clone(),
                });
                state.update(|s| {
                    s.plan = Some(plan);
                    s.error = None;
                    s.message = Some(format!("{champion_name} build'i hazır."));
                });
            }
            Err(e) => {
                state.update(|s| {
                    s.plan = None;
                    s.error = Some(e.to_string());
                });
            }
        }
        push(app);
    }

    // Otomatik aktarım: yalnız şampiyon KİLİTLENDİĞİNDE.
    if settings.mode == ApplyMode::Auto && locked_id.is_some() {
        let key = format!("{plan_key}|locked");
        let already = state
            .applied_key
            .lock()
            .expect("applied")
            .as_deref()
            .map(|k| k == key)
            .unwrap_or(false);
        if !already {
            let Some(plan) = state.snapshot().plan.clone() else {
                return;
            };
            match apply_plan(client, &plan, &settings, session).await {
                Ok(outcome) => {
                    *state.applied_key.lock().expect("applied") = Some(key);
                    state.update(|s| {
                        s.message = Some(format!("{} aktarıldı.", plan.page_name()));
                        s.last_apply = Some(outcome);
                        s.error = None;
                    });
                }
                Err(e) => {
                    state.update(|s| s.error = Some(e.to_string()));
                }
            }
            push(app);
        }
    }
}

/// Kuyruk kimliği: önce gameflow oturumu, olmazsa lobi yapılandırması.
async fn resolve_queue_id(client: &LcuClient) -> Option<i64> {
    if let Ok(Some(session)) = apply::gameflow_session(client).await {
        if session.game_data.queue.id > 0 {
            return Some(session.game_data.queue.id);
        }
    }
    let lobby: Result<serde_json::Value, _> = client.get("/lol-lobby/v2/lobby").await;
    lobby
        .ok()
        .and_then(|v| v.get("gameConfig")?.get("queueId")?.as_i64())
        .filter(|q| *q > 0)
}

/// Planı ayarlara göre istemciye yazar (rün + spell + eşya seti).
pub async fn apply_plan(
    client: &LcuClient,
    plan: &BuildPlan,
    settings: &Settings,
    session: &ChampSelectSession,
) -> Result<ApplyOutcome, apply::ApplyError> {
    let mut outcome = ApplyOutcome::default();

    if settings.apply_runes {
        match apply::apply_runes(client, plan, settings.recycle_rune_page_when_full).await {
            Ok(id) => outcome.runes_page_id = Some(id),
            Err(e @ apply::ApplyError::NoFreeRunePage) => outcome.warnings.push(e.to_string()),
            Err(e @ apply::ApplyError::IncompletePlan(_)) => outcome.warnings.push(e.to_string()),
            Err(e) => return Err(e),
        }
    }

    if settings.apply_spells {
        let current = session
            .local_player()
            .map(|p| (p.spell1_id, p.spell2_id))
            .unwrap_or((0, 0));
        match apply::apply_spells(client, plan, current).await {
            Ok(s) => outcome.spells = Some(s),
            Err(e @ apply::ApplyError::IncompletePlan(_)) => outcome.warnings.push(e.to_string()),
            Err(e) => outcome.warnings.push(e.to_string()),
        }
    }

    if settings.apply_item_sets {
        match apply::current_summoner(client).await {
            Ok(me) => match apply::apply_item_set(client, me.summoner_id, me.account_id, plan).await
            {
                Ok(title) => outcome.item_set_title = Some(title),
                Err(e) => outcome.warnings.push(e.to_string()),
            },
            Err(e) => outcome.warnings.push(e.to_string()),
        }
    }

    Ok(outcome)
}
