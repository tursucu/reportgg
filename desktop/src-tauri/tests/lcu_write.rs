//! Sahte LCU sunucusuna karşı uçtan uca yazım doğrulaması.
//!
//! Gerçek League istemcisi olmadan doğrulanabilen en güçlü katman: istemciye
//! GİDEN isteklerin yolu, metodu ve gövdesi. wiremock 127.0.0.1'de düz HTTP
//! sunar; LcuClient loopback'e izin verdiği için birebir aynı kod yolu çalışır.

use reportgg_desktop_lib::build_plan::{BuildPlan, BuildSource, RunePlan};
use reportgg_desktop_lib::lcu::apply;
use reportgg_desktop_lib::lcu::models::ChampSelectSession;
use reportgg_desktop_lib::lcu::LcuClient;
use reportgg_desktop_lib::settings::Settings;
use reportgg_desktop_lib::supervisor::apply_plan;
use serde_json::json;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn plan() -> BuildPlan {
    BuildPlan {
        champion: "Ahri".into(),
        champion_id: 103,
        role: Some("MIDDLE".into()),
        patch: "16.15".into(),
        tier: "EMERALD+".into(),
        source: BuildSource::MostPopular,
        runes: Some(RunePlan {
            primary_style: 8100,
            primary: vec![8112, 8139, 8138, 8135],
            sub_style: 8200,
            secondary: vec![8210, 8237],
            shards: vec![5008, 5008, 5001],
            games: 1000,
            wins: 510,
        }),
        spells: Some((4, 14)),
        starter_items: vec![1056, 2003, 3340],
        core_items: vec![6655, 3020, 3157],
        late_items: vec![(4, vec![3089, 3135])],
        total_matches: 10_000,
        notes: vec![],
    }
}

fn session() -> ChampSelectSession {
    serde_json::from_str(
        r#"{"localPlayerCellId":1,
            "myTeam":[{"cellId":1,"championId":103,"assignedPosition":"middle","spell1Id":14,"spell2Id":4}],
            "theirTeam":[{"cellId":6,"championId":238,"assignedPosition":"middle"}],
            "actions":[[{"actorCellId":1,"championId":103,"completed":true,"type":"pick"}]]}"#,
    )
    .unwrap()
}

fn client(server: &MockServer) -> LcuClient {
    LcuClient::with_base(server.uri(), "Basic cmlvdDp0ZXN0").unwrap()
}

/// İki sayfalık envanterde bir yuva bizim eski sayfamız — geri dönüştürülür,
/// kullanıcının sayfasına DOKUNULMAZ.
#[tokio::test]
async fn writes_rune_page_reusing_our_own_slot() {
    let server = MockServer::start().await;

    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([
            {"id":1,"name":"Kullanıcının sayfası","isDeletable":true,"isEditable":true,"isTemporary":false,"current":true,"order":0},
            {"id":2,"name":"report.gg Ahri MID","isDeletable":true,"isEditable":true,"isTemporary":false,"current":false,"order":1}
        ])))
        .mount(&server)
        .await;
    Mock::given(method("DELETE"))
        .and(path("/lol-perks/v1/pages/2"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/inventory"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"ownedPageCount":2})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "id":77,"name":"report.gg Ahri MID","isDeletable":true,"isEditable":true,"current":true,"order":1
        })))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/lol-perks/v1/currentpage"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;

    let id = apply::apply_runes(&client(&server), &plan(), false)
        .await
        .expect("rün sayfası yazılmalı");
    assert_eq!(id, 77);

    let reqs = server.received_requests().await.unwrap();
    // Kullanıcının 1 numaralı sayfası ASLA silinmemeli.
    assert!(
        !reqs.iter().any(|r| r.url.path() == "/lol-perks/v1/pages/1"),
        "kullanıcının rün sayfası silindi"
    );
    let post = reqs
        .iter()
        .find(|r| r.method == wiremock::http::Method::POST)
        .expect("POST /pages yok");
    let body: serde_json::Value = serde_json::from_slice(&post.body).unwrap();
    assert_eq!(body["primaryStyleId"], 8100);
    assert_eq!(body["subStyleId"], 8200);
    assert_eq!(body["name"], "report.gg Ahri MID");
    assert_eq!(
        body["selectedPerkIds"],
        json!([8112, 8139, 8138, 8135, 8210, 8237, 5008, 5008, 5001]),
        "LCU sırası: 4 primary + 2 secondary + 3 shard"
    );
}

/// Yuva doluysa ve kullanıcı izin vermediyse: hata döner, HİÇBİR sayfa silinmez.
#[tokio::test]
async fn refuses_to_delete_user_pages_without_consent() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([
            {"id":1,"name":"Sayfa 1","isDeletable":true,"isTemporary":false,"order":0},
            {"id":2,"name":"Sayfa 2","isDeletable":true,"isTemporary":false,"order":1}
        ])))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/inventory"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"ownedPageCount":2})))
        .mount(&server)
        .await;

    let err = apply::apply_runes(&client(&server), &plan(), false)
        .await
        .unwrap_err();
    assert!(matches!(err, apply::ApplyError::NoFreeRunePage));

    let reqs = server.received_requests().await.unwrap();
    assert!(
        !reqs
            .iter()
            .any(|r| r.method == wiremock::http::Method::DELETE),
        "izinsiz silme yapıldı"
    );
}

/// İzin verilirse en sondaki sayfa geri dönüştürülür.
#[tokio::test]
async fn recycles_last_page_when_user_opted_in() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([
            {"id":1,"name":"Sayfa 1","isDeletable":true,"isTemporary":false,"order":0},
            {"id":2,"name":"Sayfa 2","isDeletable":true,"isTemporary":false,"order":9}
        ])))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/inventory"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"ownedPageCount":2})))
        .mount(&server)
        .await;
    Mock::given(method("DELETE"))
        .and(path("/lol-perks/v1/pages/2"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id":88,"name":"report.gg Ahri MID"})))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/lol-perks/v1/currentpage"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;

    let id = apply::apply_runes(&client(&server), &plan(), true)
        .await
        .unwrap();
    assert_eq!(id, 88);
}

/// Eşya seti LCU ucundan yazılır; kullanıcının diğer setleri korunur,
/// bizim eski setimiz çoğalmaz.
#[tokio::test]
async fn writes_item_set_without_touching_user_sets() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/lol-item-sets/v1/item-sets/555/sets"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "accountId": 999,
            "timestamp": 0,
            "itemSets": [
                {"uid":"user-1","title":"Kendi setim","blocks":[]},
                {"uid":"report.gg-103","title":"report.gg Ahri MID","blocks":[]}
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/lol-item-sets/v1/item-sets/555/sets"))
        .respond_with(ResponseTemplate::new(201))
        .expect(1)
        .mount(&server)
        .await;

    let title = apply::apply_item_set(&client(&server), 555, 999, &plan())
        .await
        .unwrap();
    assert_eq!(title, "report.gg Ahri MID");

    let reqs = server.received_requests().await.unwrap();
    let put = reqs
        .iter()
        .find(|r| r.method == wiremock::http::Method::PUT)
        .unwrap();
    let body: serde_json::Value = serde_json::from_slice(&put.body).unwrap();
    let sets = body["itemSets"].as_array().unwrap();
    assert_eq!(sets.len(), 2, "bizim set çoğalmamalı");
    assert_eq!(sets[0]["uid"], "report.gg-103");
    assert_eq!(sets[1]["uid"], "user-1", "kullanıcının seti korunmalı");
    assert_eq!(body["accountId"], 999);
    let blocks = sets[0]["blocks"].as_array().unwrap();
    assert_eq!(blocks.len(), 3); // başlangıç + çekirdek + 4. eşya
}

/// Summoner spell yazımı Flash'ın tuşunu korur.
#[tokio::test]
async fn patches_spells_preserving_flash_key() {
    let server = MockServer::start().await;
    Mock::given(method("PATCH"))
        .and(path("/lol-champ-select/v1/session/my-selection"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    // Kullanıcı Flash'ı 2. yuvada tutuyor; öneri (4,14) → (14,4) olmalı.
    let out = apply::apply_spells(&client(&server), &plan(), (14, 4))
        .await
        .unwrap();
    assert_eq!(out, (14, 4));

    let reqs = server.received_requests().await.unwrap();
    let body: serde_json::Value = serde_json::from_slice(&reqs[0].body).unwrap();
    assert_eq!(body["spell1Id"], 14);
    assert_eq!(body["spell2Id"], 4);
}

/// Tam aktarım: rün + spell + eşya seti tek çağrıda.
#[tokio::test]
async fn full_apply_writes_all_three() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/inventory"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"ownedPageCount":5})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id":42,"name":"report.gg Ahri MID"})))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/lol-perks/v1/currentpage"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/lol-champ-select/v1/session/my-selection"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-summoner/v1/current-summoner"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "summonerId": 555, "accountId": 999, "gameName": "Test", "tagLine": "TR1"
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-item-sets/v1/item-sets/555/sets"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"accountId":999,"itemSets":[],"timestamp":0})))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/lol-item-sets/v1/item-sets/555/sets"))
        .respond_with(ResponseTemplate::new(201))
        .mount(&server)
        .await;

    let settings = Settings::default();
    let out = apply_plan(&client(&server), &plan(), &settings, &session())
        .await
        .unwrap();

    assert_eq!(out.runes_page_id, Some(42));
    assert_eq!(out.spells, Some((14, 4))); // oturumda Flash 2. yuvada
    assert_eq!(out.item_set_title.as_deref(), Some("report.gg Ahri MID"));
    assert!(out.warnings.is_empty(), "uyarı beklenmiyordu: {:?}", out.warnings);
}

/// Hiçbir yazım yolu dosya sistemine dokunmaz — tüm trafik LCU HTTP uçlarında.
#[tokio::test]
async fn every_write_goes_through_lcu_endpoints_only() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/lol-perks/v1/inventory"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"ownedPageCount":5})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/lol-perks/v1/pages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id":1})))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;

    apply::apply_runes(&client(&server), &plan(), false)
        .await
        .unwrap();

    for r in server.received_requests().await.unwrap() {
        assert!(
            r.url.path().starts_with("/lol-"),
            "LCU dışı yol: {}",
            r.url.path()
        );
    }
}
