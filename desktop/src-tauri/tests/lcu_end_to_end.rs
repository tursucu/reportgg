//! Uçtan uca: sahte League Client → lockfile keşfi → basic auth → REST →
//! WebSocket champ select olayı → gerçek backend verisinden plan → LCU yazımı.
//!
//! Gerçek istemci OLMADAN doğrulanabilen en geniş zincir budur. Doğrulanamayan
//! tek şey Riot'un gerçek uçlarının davranışıdır (bkz. desktop/README.md).

mod fake_lcu;

use std::time::Duration;

use reportgg_desktop_lib::api::ApiClient;
use reportgg_desktop_lib::build_plan::{plan_from_detail, BuildSource, PlanInput};
use reportgg_desktop_lib::lcu::apply;
use reportgg_desktop_lib::lcu::events::{stream_events, LcuEvent};
use reportgg_desktop_lib::lcu::lockfile::{self, DefaultLocator, LcuCredentials, LOCKFILE_ENV};
use reportgg_desktop_lib::lcu::LcuClient;
use reportgg_desktop_lib::settings::{is_ranked_queue, Settings};
use reportgg_desktop_lib::supervisor::apply_plan;
use tokio::sync::mpsc;
use wiremock::matchers::method as wm_method;
use wiremock::{Mock, MockServer, ResponseTemplate};

const FIXTURE: &str = include_str!("fixtures/champion_detail_ahri.json");

fn tmpdir(tag: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("rgg-e2e-{tag}-{}", std::process::id()))
}

fn creds_from(fake: &fake_lcu::FakeLcu) -> LcuCredentials {
    let body = std::fs::read_to_string(&fake.lockfile).unwrap();
    lockfile::parse_lockfile(&body).unwrap()
}

#[tokio::test]
async fn discovers_authenticates_and_reads_champ_select() {
    let fake = fake_lcu::start(&tmpdir("read")).await;
    let creds = creds_from(&fake);
    assert_eq!(creds.port, fake.port);
    assert_eq!(creds.protocol, "http");

    let client = LcuClient::new(&creds).unwrap();

    let me = apply::current_summoner(&client).await.unwrap();
    assert_eq!(me.summoner_id, 555);

    let aliases = apply::champion_alias_map(&client).await.unwrap();
    assert_eq!(aliases.get(&103).map(String::as_str), Some("Ahri"));
    // Wukong'un backend'deki adı alias'tır — sözlük doğru tarafı vermeli.
    assert_eq!(aliases.get(&62).map(String::as_str), Some("MonkeyKing"));
    assert!(!aliases.contains_key(&-1), "geçersiz 'None' girdisi elenmeli");

    let session = apply::champ_select_session(&client).await.unwrap().unwrap();
    assert_eq!(session.locked_champion_id(), Some(103));
    assert_eq!(session.assigned_position().as_deref(), Some("middle"));
    assert_eq!(session.opponent_champion_id(), Some(238));

    let gf = apply::gameflow_session(&client).await.unwrap().unwrap();
    assert_eq!(gf.game_data.queue.id, 420);
    assert!(is_ranked_queue(gf.game_data.queue.id));

    fake.cleanup();
}

#[tokio::test]
async fn rejects_wrong_password() {
    let fake = fake_lcu::start(&tmpdir("auth")).await;
    let bad = LcuCredentials {
        pid: 1,
        port: fake.port,
        password: "wrong-test-pw".into(),
        protocol: "http".into(),
    };
    let client = LcuClient::new(&bad).unwrap();
    assert!(
        apply::current_summoner(&client).await.is_err(),
        "yanlış şifreyle kimlik doğrulama geçmemeli"
    );
    fake.cleanup();
}

#[tokio::test]
async fn default_locator_finds_lockfile_via_env_override() {
    let fake = fake_lcu::start(&tmpdir("env")).await;
    std::env::set_var(LOCKFILE_ENV, &fake.lockfile);
    let creds = lockfile::discover(&DefaultLocator).unwrap();
    assert_eq!(creds.port, fake.port);
    std::env::remove_var(LOCKFILE_ENV);
    fake.cleanup();
}

#[tokio::test]
async fn websocket_delivers_champ_select_and_phase_events() {
    let fake = fake_lcu::start(&tmpdir("ws")).await;
    fake.push_frame(format!(
        r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{{"uri":"/lol-champ-select/v1/session","eventType":"Update","data":{}}}]"#,
        fake_lcu::champ_select_session()
    ));
    fake.push_frame(
        r#"[8,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",{"uri":"/lol-gameflow/v1/gameflow-phase","eventType":"Update","data":"ChampSelect"}]"#,
    );

    let creds = creds_from(&fake);
    let (tx, mut rx) = mpsc::channel(16);
    tokio::spawn(async move { stream_events(&creds, tx).await });

    let first = tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .expect("champ select olayı zamanında gelmeli")
        .expect("kanal kapandı");
    match first {
        LcuEvent::ChampSelect(s) => {
            assert_eq!(s.locked_champion_id(), Some(103));
            assert_eq!(s.assigned_position().as_deref(), Some("middle"));
        }
        other => panic!("beklenmeyen olay: {other:?}"),
    }

    let second = tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .expect("gameflow olayı zamanında gelmeli")
        .expect("kanal kapandı");
    assert!(matches!(second, LcuEvent::GameflowPhase(p) if p == "ChampSelect"));

    fake.cleanup();
}

/// Tam zincir: gerçek backend yanıtı (fixture) → plan → sahte istemciye yazım.
#[tokio::test]
async fn full_chain_backend_data_to_client_write() {
    let fake = fake_lcu::start(&tmpdir("full")).await;
    let creds = creds_from(&fake);
    let client = LcuClient::new(&creds).unwrap();

    // 1) Champ select'ten şampiyon + rol çözülür.
    let session = apply::champ_select_session(&client).await.unwrap().unwrap();
    let aliases = apply::champion_alias_map(&client).await.unwrap();
    let champion = aliases
        .get(&session.locked_champion_id().unwrap())
        .cloned()
        .unwrap();
    assert_eq!(champion, "Ahri");

    // 2) report.gg API'den (gerçek yanıt fixture'ı) build çekilir.
    let api_server = MockServer::start().await;
    Mock::given(wm_method("POST"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(serde_json::from_str::<serde_json::Value>(FIXTURE).unwrap()),
        )
        .mount(&api_server)
        .await;
    let detail = ApiClient::new(api_server.uri())
        .champion_detail(&champion, 420, "EMERALD+", "GLOBAL", Some("MIDDLE"))
        .await
        .unwrap();

    let plan = plan_from_detail(PlanInput {
        detail: &detail,
        champion_id: 103,
        role: Some("MIDDLE".into()),
        source: BuildSource::MostPopular,
        opponent: Some("Zed".into()),
    });

    // 3) İstemciye yazılır.
    let outcome = apply_plan(&client, &plan, &Settings::default(), &session)
        .await
        .unwrap();
    assert_eq!(outcome.runes_page_id, Some(4242));
    assert!(outcome.warnings.is_empty(), "{:?}", outcome.warnings);

    // 4) Sahte istemcinin GERÇEKTEN aldığı istekler doğrulanır.
    let page = fake
        .find("POST", "/lol-perks/v1/pages")
        .expect("rün sayfası yazılmadı");
    let body = page.body.unwrap();
    assert_eq!(body["name"], "report.gg Ahri MID");
    assert_eq!(
        body["selectedPerkIds"].as_array().unwrap().len(),
        9,
        "9 rün kimliği yazılmalı"
    );
    assert!(body["primaryStyleId"].as_i64().unwrap() > 0);

    let spells = fake
        .find("PATCH", "/lol-champ-select/v1/session/my-selection")
        .expect("summoner spell yazılmadı");
    let sb = spells.body.unwrap();
    // Oturumda Flash 2. yuvada (spell2Id=4) → öneri çevrilerek korunmalı.
    assert_eq!(sb["spell2Id"], 4, "Flash'ın tuşu değişmemeli");

    let items = fake
        .find("PUT", "/lol-item-sets/v1/item-sets/555/sets")
        .expect("eşya seti yazılmadı");
    let ib = items.body.unwrap();
    assert_eq!(ib["itemSets"][0]["title"], "report.gg Ahri MID");
    assert!(!ib["itemSets"][0]["blocks"].as_array().unwrap().is_empty());

    // Hiçbir istek LCU dışına çıkmadı.
    for r in fake.requests() {
        assert!(r.path.starts_with("/lol-"), "LCU dışı yol: {}", r.path);
    }

    fake.cleanup();
}
