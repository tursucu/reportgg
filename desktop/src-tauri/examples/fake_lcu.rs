//! Elle deneme aracı: gerçek League Client olmadan uygulamayı çalıştırmak için
//! sahte bir istemci ayağa kaldırır (REST + WebSocket + lockfile).
//!
//! Kullanım (iki terminal):
//!   1) cargo run --example fake_lcu
//!   2) REPORTGG_LCU_LOCKFILE=<yazdırılan yol> npm run tauri:dev
//!
//! Uygulama "Bağlı" duruma geçmeli, Ahri/MID champ select'i göstermeli ve
//! (mod=Otomatik ise) rün + spell + eşya setini sahte istemciye yazmalıdır.
//! Bu araç Riot yazılımına ait HİÇBİR şey içermez; yalnız LCU'nun HTTP
//! sözleşmesini taklit eder.

#[path = "../tests/fake_lcu/mod.rs"]
mod fake_lcu;

#[tokio::main]
async fn main() {
    let dir = std::env::temp_dir().join("reportgg-fake-lcu");
    let fake = fake_lcu::start(&dir).await;

    fake.push_frame(format!(
        r#"[8,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",{{"uri":"/lol-gameflow/v1/gameflow-phase","eventType":"Update","data":"ChampSelect"}}]"#
    ));
    fake.push_frame(format!(
        r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{{"uri":"/lol-champ-select/v1/session","eventType":"Update","data":{}}}]"#,
        fake_lcu::champ_select_session()
    ));

    println!("Sahte League Client çalışıyor:  http://127.0.0.1:{}", fake.port);
    println!("lockfile: {}", fake.lockfile.display());
    println!();
    println!("Uygulamayı şöyle başlatın (desktop/ dizininden):");
    println!(
        "  REPORTGG_LCU_LOCKFILE=\"{}\" npm run tauri:dev",
        fake.lockfile.display()
    );
    println!();
    println!("Beklenen: Ahri · Orta koridor · rakip Zed · Dereceli Tekli/İkili (420)");
    println!("Ctrl-C ile durdurun. Gelen istekler aşağıda listelenir.\n");

    let mut seen = 0usize;
    loop {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        let reqs = fake.requests();
        for r in reqs.iter().skip(seen) {
            let extra = r
                .body
                .as_ref()
                .map(|b| {
                    let s = b.to_string();
                    if s.len() > 160 {
                        format!("  {}…", &s[..160])
                    } else {
                        format!("  {s}")
                    }
                })
                .unwrap_or_default();
            println!("{:6} {}{}", r.method, r.path, extra);
        }
        seen = reqs.len();
    }
}
