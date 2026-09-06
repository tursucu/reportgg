//! Oturumun uçtan uca doğrulanması: backend `Set-Cookie` ile oturum açar,
//! sonraki istekler çerezi taşır, `logout` çerezi düşürür ve **yeni bir
//! süreçte** (yeni ApiClient) kavanoz diskten okununca oturum hâlâ durur.
//!
//! Bu davranış masaüstünün "giriş kalıcı olsun" şartının kanıtı.

use std::sync::Arc;

use reportgg_desktop_lib::api::{ApiClient, PersistentJar};
use serde_json::json;
use wiremock::matchers::{header, header_exists, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

const SESSION: &str = "rgg_session";

fn tmpdir(tag: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("rgg-session-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[tokio::test]
async fn login_persists_session_across_restarts_and_logout_clears_it() {
    let server = MockServer::start().await;

    // 1) login: çerezsiz gelen isteğe oturum çerezi yazar.
    Mock::given(method("POST"))
        .and(path("/query"))
        .and(wiremock::matchers::body_string_contains("mutation Login"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header(
                    "set-cookie",
                    "rgg_session=tok-123; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax",
                )
                .set_body_json(json!({
                    "data": { "login": { "me": { "id": "u1", "email": "a@b.c" }, "error": null } }
                })),
        )
        .mount(&server)
        .await;

    // 2) me: YALNIZ doğru çerezle gelirse kullanıcıyı döner.
    Mock::given(method("POST"))
        .and(path("/query"))
        .and(wiremock::matchers::body_string_contains("query Me"))
        .and(header("cookie", "rgg_session=tok-123"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": { "me": { "id": "u1", "email": "a@b.c" } }
        })))
        .mount(&server)
        .await;

    // 3) logout: çerezi geçmişe atar.
    Mock::given(method("POST"))
        .and(path("/query"))
        .and(wiremock::matchers::body_string_contains("mutation Logout"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("set-cookie", "rgg_session=; Path=/; Max-Age=-1; HttpOnly")
                .set_body_json(json!({ "data": { "logout": true } })),
        )
        .mount(&server)
        .await;

    let dir = tmpdir("flow");
    let path_json = dir.join("session.json");
    let url = format!("{}/query", server.uri());

    // --- 1. çalıştırma: giriş yap.
    {
        let jar = Arc::new(PersistentJar::load(&path_json));
        let api = ApiClient::with_jar(url.clone(), jar.clone());
        assert!(!jar.has(SESSION), "başlangıçta oturum olmamalı");
        let data = api
            .query(
                "mutation Login($e:String!,$p:String!){ login(email:$e,password:$p){ me{id email} error{code} } }",
                json!({"e":"a@b.c","p":"x"}),
            )
            .await
            .expect("login");
        assert_eq!(data["login"]["me"]["id"], "u1");
        assert!(jar.has(SESSION), "giriş sonrası çerez kavanozda olmalı");
    }

    // --- 2. çalıştırma (uygulama yeniden açıldı): kavanoz diskten gelir.
    let jar = Arc::new(PersistentJar::load(&path_json));
    assert!(jar.has(SESSION), "yeniden açılışta oturum diskten okunmalı");
    let api = ApiClient::with_jar(url.clone(), jar.clone());
    let me = api
        .query("query Me { me { id email } }", json!({}))
        .await
        .expect("me çerezle geçmeli");
    assert_eq!(me["me"]["email"], "a@b.c");

    // --- çıkış: sunucu çerezi düşürür, kavanoz da düşmeli.
    api.query("mutation Logout { logout }", json!({}))
        .await
        .expect("logout");
    assert!(!jar.has(SESSION), "çıkış sonrası çerez kalmamalı");
    assert!(
        !PersistentJar::load(&path_json).has(SESSION),
        "çıkış diske de yansımalı"
    );

    std::fs::remove_file(&path_json).ok();
}

#[tokio::test]
async fn anonymous_client_never_sends_cookies() {
    let server = MockServer::start().await;
    // Cookie başlığı VARSA eşleşen bir mock: eşleşirse test düşer.
    Mock::given(method("POST"))
        .and(header_exists("cookie"))
        .respond_with(ResponseTemplate::new(500).set_body_string("çerez sızdı"))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data":{"patches":[]}})))
        .mount(&server)
        .await;

    let api = ApiClient::new(format!("{}/query", server.uri()));
    let out = api.query("query P { patches }", json!({})).await;
    assert!(out.is_ok(), "çerezsiz istemci çerez göndermemeli: {out:?}");
}

#[tokio::test]
async fn typed_errors_come_back_as_data_not_transport_errors() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": { "login": { "me": null, "error": { "code": "INVALID_CREDENTIALS", "message": "hatalı" } } }
        })))
        .mount(&server)
        .await;

    let api = ApiClient::new(format!("{}/query", server.uri()));
    let data = api
        .query("mutation Login { login(email:\"\",password:\"\"){ error{code} } }", json!({}))
        .await
        .expect("tipli hata Err değil, data içinde gelmeli");
    assert_eq!(data["login"]["error"]["code"], "INVALID_CREDENTIALS");
}

#[tokio::test]
async fn schema_errors_surface_as_errors() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(422).set_body_json(json!({
            "errors": [{ "message": "Cannot query field \"nope\"" }], "data": null
        })))
        .mount(&server)
        .await;

    let api = ApiClient::new(format!("{}/query", server.uri()));
    let err = api
        .query("query { nope }", json!({}))
        .await
        .expect_err("şema hatası Err olmalı");
    assert!(err.to_string().contains("nope"), "mesaj taşınmalı: {err}");
}

/// GERÇEK backend'e karşı duman testi — yerel sunucu ayakta olmadan anlamsız
/// olduğu için `#[ignore]`. Çalıştırmak için:
/// `REPORTGG_API_URL=http://127.0.0.1:8080/query cargo test -- --ignored`
#[tokio::test]
#[ignore]
async fn live_backend_smoke() {
    let url = std::env::var("REPORTGG_API_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8080/query".into());
    let api = ApiClient::new(url);

    // Arayüzün açılışta attığı sorgunun aynısı.
    let session = api
        .query(
            "query Session { me { id } authConfig { googleEnabled mailer } }",
            json!({}),
        )
        .await
        .expect("authConfig");
    assert!(session["authConfig"]["mailer"].is_string());

    let champs = api
        .query(
            "query C($q:Int!,$t:String!,$r:String!){ championStats(queue:$q,tier:$t,region:$r){ patch items { champion winrate } } }",
            json!({"q":420,"t":"EMERALD+","r":"GLOBAL"}),
        )
        .await
        .expect("championStats");
    let items = champs["championStats"]["items"].as_array().expect("items");
    assert!(!items.is_empty(), "gerçek backend boş liste döndü");
    assert!(champs["championStats"]["patch"].as_str().is_some());
}
