//! Sahte League Client: TEK portta hem REST hem WebSocket sunar ve gerçek
//! istemci gibi bir lockfile yazar. Gerçek istemcisiz uçtan uca doğrulama için.
//!
//! Not: protokol alanı `http` — böylece TLS gerekmez; LcuClient loopback
//! üzerinde http'ye izin verir ve ws_url() `ws://` üretir. Kimlik doğrulama,
//! yol yönlendirme ve olay akışı gerçek kod yollarının aynısıdır.

#![allow(dead_code)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

#[derive(Debug, Clone)]
pub struct RecordedRequest {
    pub method: String,
    pub path: String,
    pub body: Option<Value>,
}

#[derive(Clone)]
pub struct FakeLcu {
    pub port: u16,
    pub lockfile: PathBuf,
    pub password: String,
    requests: Arc<Mutex<Vec<RecordedRequest>>>,
    /// WS istemcisine gönderilecek çerçeveler (abone olunduktan sonra).
    frames: Arc<Mutex<Vec<String>>>,
}

impl FakeLcu {
    pub fn requests(&self) -> Vec<RecordedRequest> {
        self.requests.lock().unwrap().clone()
    }

    pub fn find(&self, method: &str, path: &str) -> Option<RecordedRequest> {
        self.requests()
            .into_iter()
            .find(|r| r.method == method && r.path == path)
    }

    pub fn push_frame(&self, frame: impl Into<String>) {
        self.frames.lock().unwrap().push(frame.into());
    }

    pub fn cleanup(&self) {
        let _ = std::fs::remove_file(&self.lockfile);
    }
}

fn routes() -> HashMap<&'static str, Value> {
    let mut m = HashMap::new();
    m.insert(
        "/lol-summoner/v1/current-summoner",
        json!({"summonerId": 555, "accountId": 999, "gameName": "Sahte", "tagLine": "TR1", "puuid": "p-1"}),
    );
    m.insert(
        "/lol-game-data/assets/v1/champion-summary.json",
        json!([
            {"id": -1, "name": "None", "alias": "None"},
            {"id": 103, "name": "Ahri", "alias": "Ahri"},
            {"id": 238, "name": "Zed", "alias": "Zed"},
            {"id": 62, "name": "Wukong", "alias": "MonkeyKing"}
        ]),
    );
    m.insert("/lol-gameflow/v1/gameflow-phase", json!("ChampSelect"));
    m.insert(
        "/lol-gameflow/v1/session",
        json!({"phase": "ChampSelect", "gameData": {"queue": {"id": 420, "gameMode": "CLASSIC"}}}),
    );
    m.insert("/lol-champ-select/v1/session", champ_select_session());
    m.insert("/lol-perks/v1/pages", json!([]));
    m.insert("/lol-perks/v1/inventory", json!({"ownedPageCount": 5}));
    m.insert(
        "/lol-item-sets/v1/item-sets/555/sets",
        json!({"accountId": 999, "itemSets": [], "timestamp": 0}),
    );
    m
}

pub fn champ_select_session() -> Value {
    json!({
        "localPlayerCellId": 1,
        "myTeam": [{"cellId": 1, "championId": 103, "assignedPosition": "middle",
                    "summonerId": 555, "spell1Id": 14, "spell2Id": 4}],
        "theirTeam": [{"cellId": 6, "championId": 238, "assignedPosition": "middle"}],
        "timer": {"phase": "BAN_PICK"},
        "actions": [[{"actorCellId": 1, "championId": 103, "completed": true, "type": "pick"}]]
    })
}

pub async fn start(dir: &Path) -> FakeLcu {
    std::fs::create_dir_all(dir).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let password = "sahte-token".to_string();
    let lockfile = dir.join("lockfile");
    std::fs::write(
        &lockfile,
        format!("LeagueClient:4242:{port}:{password}:http"),
    )
    .unwrap();

    let fake = FakeLcu {
        port,
        lockfile,
        password: password.clone(),
        requests: Arc::new(Mutex::new(Vec::new())),
        frames: Arc::new(Mutex::new(Vec::new())),
    };

    let srv = fake.clone();
    tokio::spawn(async move {
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            let srv = srv.clone();
            tokio::spawn(async move {
                let _ = handle_conn(stream, srv).await;
            });
        }
    });

    fake
}

async fn handle_conn(stream: TcpStream, srv: FakeLcu) -> std::io::Result<()> {
    // WS yükseltmesini tüketmeden anlamak için peek.
    let mut peek = [0u8; 1024];
    let n = stream.peek(&mut peek).await?;
    let head = String::from_utf8_lossy(&peek[..n]).to_lowercase();

    if head.contains("upgrade: websocket") {
        if !head.contains(&expected_auth(&srv.password).to_lowercase()) {
            return Ok(()); // yetkisiz soket
        }
        let mut ws = tokio_tungstenite::accept_async(stream)
            .await
            .map_err(std::io::Error::other)?;
        // Abonelik mesajlarını bekle, sonra kuyruktaki çerçeveleri gönder.
        let mut subscribed = 0;
        while let Some(Ok(msg)) = ws.next().await {
            if msg.is_text() {
                subscribed += 1;
            }
            if subscribed >= 2 {
                break;
            }
        }
        // Kuyruktaki çerçeveler baştan oynatılır; sonradan eklenenler de akar.
        // Bağlantı gerçek istemcideki gibi açık kalır.
        let mut cursor = 0usize;
        loop {
            let pending: Vec<String> = {
                let all = srv.frames.lock().unwrap();
                let out = all[cursor.min(all.len())..].to_vec();
                cursor = all.len();
                out
            };
            for f in pending {
                if ws
                    .send(tokio_tungstenite::tungstenite::Message::Text(f.into()))
                    .await
                    .is_err()
                {
                    return Ok(());
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
    }

    let mut stream = stream;
    let mut buf = Vec::new();
    let mut tmp = [0u8; 4096];
    // Başlıkların tamamı gelene kadar oku.
    let header_end = loop {
        let n = stream.read(&mut tmp).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = find_subsequence(&buf, b"\r\n\r\n") {
            break i + 4;
        }
    };
    let head_text = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head_text.lines();
    let request_line = lines.next().unwrap_or_default().to_string();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let raw_path = parts.next().unwrap_or("").to_string();
    let path = raw_path.split('?').next().unwrap_or("").to_string();

    let lower = head_text.to_lowercase();
    if !lower.contains(&expected_auth(&srv.password).to_lowercase()) {
        return respond(&mut stream, 401, &json!({"message": "unauthorized"})).await;
    }

    // Gövde (varsa) Content-Length kadar okunur.
    let content_length = head_text
        .lines()
        .find(|l| l.to_lowercase().starts_with("content-length:"))
        .and_then(|l| l.split(':').nth(1)?.trim().parse::<usize>().ok())
        .unwrap_or(0);
    let mut body_bytes = buf[header_end..].to_vec();
    while body_bytes.len() < content_length {
        let n = stream.read(&mut tmp).await?;
        if n == 0 {
            break;
        }
        body_bytes.extend_from_slice(&tmp[..n]);
    }
    let body: Option<Value> = if body_bytes.is_empty() {
        None
    } else {
        serde_json::from_slice(&body_bytes).ok()
    };

    srv.requests.lock().unwrap().push(RecordedRequest {
        method: method.clone(),
        path: path.clone(),
        body: body.clone(),
    });

    // Yazma uçları
    if method == "POST" && path == "/lol-perks/v1/pages" {
        return respond(
            &mut stream,
            200,
            &json!({"id": 4242, "name": body.and_then(|b| b["name"].as_str().map(String::from)).unwrap_or_default()}),
        )
        .await;
    }
    if method == "PUT" || method == "PATCH" || method == "DELETE" {
        return respond(&mut stream, 200, &json!(null)).await;
    }

    match routes().get(path.as_str()) {
        Some(v) => respond(&mut stream, 200, v).await,
        None => respond(&mut stream, 404, &json!({"message": "not found"})).await,
    }
}

fn expected_auth(password: &str) -> String {
    use base64::Engine as _;
    format!(
        "authorization: Basic {}",
        base64::engine::general_purpose::STANDARD.encode(format!("riot:{password}"))
    )
}

async fn respond(stream: &mut TcpStream, status: u16, body: &Value) -> std::io::Result<()> {
    let payload = serde_json::to_vec(body).unwrap();
    let head = format!(
        "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    stream.write_all(head.as_bytes()).await?;
    stream.write_all(&payload).await?;
    stream.flush().await
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|w| w == needle)
}
