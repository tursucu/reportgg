//! GERÇEK League Client'a karşı **salt okunur** doğrulama.
//!
//! `#[ignore]` — istemci kapalıyken anlamsız. Çalıştırmak için istemci açıkken:
//! `cargo test --test live_lcu -- --ignored --nocapture`
//!
//! ⚠️ Bu dosyadaki hiçbir test YAZMA yapmaz: rün sayfası oluşturmaz/silmez,
//! büyü değiştirmez, eşya seti yazmaz. Kullanıcının canlı hesabına dokunmak
//! açık onay ister; buradaki amaç yalnız "keşif + kimlik + akış" hattının
//! gerçek istemcide çalıştığını kanıtlamak.
//!
//! 2026-08-20'de macOS'ta (League 16.16, EUW, https protokolü) koştu ve geçti.

use std::time::Duration;

use reportgg_desktop_lib::lcu::apply;
use reportgg_desktop_lib::lcu::events::stream_events;
use reportgg_desktop_lib::lcu::lockfile::{self, DefaultLocator, LockfileLocator};
use reportgg_desktop_lib::lcu::models::PerkInventory;
use reportgg_desktop_lib::lcu::LcuClient;

fn skip_unless_client_running() -> Option<reportgg_desktop_lib::lcu::LcuCredentials> {
    match lockfile::discover(&DefaultLocator) {
        Ok(c) => Some(c),
        Err(e) => {
            eprintln!("League Client bulunamadı, test atlanıyor: {e}");
            None
        }
    }
}

#[tokio::test]
#[ignore]
async fn discovers_real_client_and_reads_state() {
    let Some(creds) = skip_unless_client_running() else {
        return;
    };
    // Aday yollardan hangisi tuttu — Windows/macOS farkını görünür kılar.
    let hit = DefaultLocator
        .candidates()
        .into_iter()
        .find(|p| p.exists())
        .expect("aday yollardan biri var olmalı");
    eprintln!("lockfile: {}", hit.display());
    eprintln!("protokol: {} · port: {}", creds.protocol, creds.port);

    // Kendi imzalı sertifika + basic auth: REST hattının gerçek kanıtı.
    let client = LcuClient::new(&creds).expect("istemci kurulmalı");

    let me = apply::current_summoner(&client)
        .await
        .expect("current-summoner okunmalı");
    assert!(
        !me.game_name.is_empty() || !me.display_name.is_empty(),
        "sihirdar adı boş geldi"
    );
    assert!(me.summoner_id > 0, "summonerId çözülmeli");
    eprintln!("sihirdar: {} (summonerId {})", me.game_name, me.summoner_id);

    let phase = apply::gameflow_phase(&client).await.expect("gameflow-phase");
    eprintln!("faz: {phase}");

    // Şampiyon takma adı sözlüğü — plan/UI adlandırmasının kaynağı.
    let aliases = apply::champion_alias_map(&client)
        .await
        .expect("champion-summary");
    assert!(aliases.len() > 100, "şampiyon sözlüğü şüpheli küçük");
    assert_eq!(aliases.get(&103).map(String::as_str), Some("Ahri"));

    // Rün yuvası semantiği (README'deki açık soru #4).
    let inv: PerkInventory = client
        .get("/lol-perks/v1/inventory")
        .await
        .expect("perks inventory");
    let pages: Vec<reportgg_desktop_lib::lcu::models::PerkPage> =
        client.get("/lol-perks/v1/pages").await.expect("perks pages");
    eprintln!(
        "rün yuvası: ownedPageCount={} · var olan sayfa={} · canAddCustomPage={:?}",
        inv.owned_page_count,
        pages.len(),
        inv.can_add_custom_page
    );
    assert!(
        inv.owned_page_count >= pages.len() as i64,
        "ownedPageCount kapasite olmalı, var olan sayfa sayısı değil"
    );
}

#[tokio::test]
#[ignore]
async fn websocket_handshake_against_real_client() {
    let Some(creds) = skip_unless_client_running() else {
        return;
    };
    let (tx, mut rx) = tokio::sync::mpsc::channel(8);
    let task = tokio::spawn(async move { stream_events(&creds, tx).await });

    // Bağlantı kurulamazsa görev HEMEN hata ile biter; olay gelmesi şart
    // değil (lobide olay akmayabilir), el sıkışmanın ayakta kalması yeter.
    tokio::select! {
        joined = &mut Box::pin(task) => {
            panic!("wss akışı erken kapandı: {joined:?}");
        }
        ev = rx.recv() => {
            eprintln!("olay geldi: {ev:?}");
        }
        _ = tokio::time::sleep(Duration::from_secs(4)) => {
            eprintln!("4 sn boyunca olay gelmedi ama bağlantı ayakta — el sıkışma başarılı");
        }
    }
}
