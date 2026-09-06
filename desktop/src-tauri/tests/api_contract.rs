//! report.gg GraphQL sözleşme testi.
//!
//! `tests/fixtures/champion_detail_ahri.json` GERÇEK backend'den (localhost:8080,
//! yama 16.16, EMERALD+, GLOBAL, rol MIDDLE) alınmış ham yanıttır. Test, alan
//! adlarının Rust modelleriyle uyuştuğunu ve gerçek veriden LCU'ya yazılabilir
//! tam bir rün sayfası çıktığını doğrular.

use reportgg_desktop_lib::api::ApiClient;
use reportgg_desktop_lib::build_plan::{plan_from_detail, BuildSource, PlanInput};
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, ResponseTemplate};

const FIXTURE: &str = include_str!("fixtures/champion_detail_ahri.json");

async fn server_with_fixture(body: &str) -> MockServer {
    let server = MockServer::start().await;
    let json: serde_json::Value = serde_json::from_str(body).unwrap();
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json))
        .mount(&server)
        .await;
    server
}

#[tokio::test]
async fn parses_real_backend_response() {
    let server = server_with_fixture(FIXTURE).await;
    let api = ApiClient::new(server.uri());
    let d = api
        .champion_detail("Ahri", 420, "EMERALD+", "GLOBAL", Some("MIDDLE"))
        .await
        .expect("gerçek backend yanıtı çözülmeli");

    assert_eq!(d.champion, "Ahri");
    assert!(!d.patch.is_empty());
    assert!(!d.rune_pages.is_empty(), "runePages boş geldi");
    assert!(!d.stat_shards.is_empty(), "statShards boş geldi");
    assert!(!d.spells.is_empty());
    assert!(!d.starter_items.is_empty());
    assert!(!d.build_orders.is_empty());
    assert!(!d.item_slots.is_empty());

    // Sözleşmenin kritik şekli: 4 primary + 2 secondary.
    for p in &d.rune_pages {
        assert_eq!(p.primary.len(), 4, "primary 4 rün olmalı: {p:?}");
        assert_eq!(p.secondary.len(), 2, "secondary 2 rün olmalı: {p:?}");
        assert!(p.primary_style > 0 && p.sub_style > 0);
    }
}

#[tokio::test]
async fn real_data_yields_a_writable_rune_page() {
    let server = server_with_fixture(FIXTURE).await;
    let api = ApiClient::new(server.uri());
    let d = api
        .champion_detail("Ahri", 420, "EMERALD+", "GLOBAL", Some("MIDDLE"))
        .await
        .unwrap();

    for source in [BuildSource::MostPopular, BuildSource::HighestWinrate] {
        let plan = plan_from_detail(PlanInput {
            detail: &d,
            champion_id: 103,
            role: Some("MIDDLE".into()),
            source,
            opponent: None,
        });
        let runes = plan.runes.as_ref().expect("rün planı üretilmeli");
        assert!(
            runes.is_complete(),
            "{source:?} için eksik rün sayfası: {runes:?}"
        );
        assert_eq!(runes.selected_perk_ids().len(), 9);
        assert!(plan.spells.is_some());
        assert!(!plan.starter_items.is_empty());
        assert!(!plan.core_items.is_empty());
        assert!(plan.page_name().starts_with("report.gg"));
    }
}

#[tokio::test]
async fn surfaces_graphql_errors() {
    let server = server_with_fixture(r#"{"errors":[{"message":"champion not found"}]}"#).await;
    let api = ApiClient::new(server.uri());
    let err = api
        .champion_detail("Nope", 420, "EMERALD+", "GLOBAL", None)
        .await
        .unwrap_err();
    assert!(err.to_string().contains("champion not found"));
}
