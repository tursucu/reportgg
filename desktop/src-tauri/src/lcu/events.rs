//! LCU olay akışı (WebSocket) + yoklama yedeği.
//!
//! İstemci, REST ile aynı port üzerinde `wss://127.0.0.1:<port>/` adresinde
//! bir WAMP benzeri soket sunar. `[5, "OnJsonApiEvent_<uri>"]` ile abone
//! olunur, olaylar `[8, "<olay>", {uri, eventType, data}]` biçiminde gelir.

use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use super::lockfile::LcuCredentials;
use super::models::ChampSelectSession;

pub const CHAMP_SELECT_URI: &str = "/lol-champ-select/v1/session";
pub const GAMEFLOW_PHASE_URI: &str = "/lol-gameflow/v1/gameflow-phase";

const SUBSCRIBE_CHAMP_SELECT: &str = r#"[5,"OnJsonApiEvent_lol-champ-select_v1_session"]"#;
const SUBSCRIBE_GAMEFLOW: &str = r#"[5,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase"]"#;

#[derive(Debug, Clone)]
pub enum LcuEvent {
    ChampSelect(Box<ChampSelectSession>),
    ChampSelectEnded,
    GameflowPhase(String),
}

#[derive(Debug, thiserror::Error)]
pub enum EventsError {
    #[error("websocket: {0}")]
    Ws(#[from] tokio_tungstenite::tungstenite::Error),
    #[error("tls: {0}")]
    Tls(#[from] native_tls::Error),
    #[error("başlık: {0}")]
    Header(#[from] tokio_tungstenite::tungstenite::http::header::InvalidHeaderValue),
}

/// Tek bir olay çerçevesini çözer. Saf fonksiyon — istemci olmadan test edilir.
pub fn parse_event_frame(text: &str) -> Option<LcuEvent> {
    let v: Value = serde_json::from_str(text).ok()?;
    let arr = v.as_array()?;
    if arr.len() < 3 || arr[0].as_i64() != Some(8) {
        return None;
    }
    let payload = &arr[2];
    let uri = payload.get("uri")?.as_str()?;
    let event_type = payload
        .get("eventType")
        .and_then(|v| v.as_str())
        .unwrap_or("Update");
    let data = payload.get("data");
    match uri {
        CHAMP_SELECT_URI => {
            if event_type == "Delete" || data.map(|d| d.is_null()).unwrap_or(true) {
                Some(LcuEvent::ChampSelectEnded)
            } else {
                serde_json::from_value::<ChampSelectSession>(data?.clone())
                    .ok()
                    .map(|s| LcuEvent::ChampSelect(Box::new(s)))
            }
        }
        GAMEFLOW_PHASE_URI => data
            .and_then(|d| d.as_str())
            .map(|s| LcuEvent::GameflowPhase(s.to_string())),
        _ => None,
    }
}

/// Sokete bağlanır ve bağlantı düşene kadar olayları kanala akıtır.
/// Bağlantı kopması normaldir (istemci kapandı) — çağıran yeniden dener.
pub async fn stream_events(
    creds: &LcuCredentials,
    tx: mpsc::Sender<LcuEvent>,
) -> Result<(), EventsError> {
    let mut request = creds
        .ws_url()
        .into_client_request()
        .map_err(EventsError::Ws)?;
    request.headers_mut().insert(
        "Authorization",
        HeaderValue::from_str(&creds.basic_auth_header())?,
    );

    // Riot'un lokal sertifikası CA zincirinde değil; yalnız 127.0.0.1 için.
    let tls = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(true)
        .danger_accept_invalid_hostnames(true)
        .build()?;
    let connector = tokio_tungstenite::Connector::NativeTls(tls);

    let (mut socket, _) =
        tokio_tungstenite::connect_async_tls_with_config(request, None, false, Some(connector))
            .await?;

    socket
        .send(Message::Text(SUBSCRIBE_CHAMP_SELECT.into()))
        .await?;
    socket.send(Message::Text(SUBSCRIBE_GAMEFLOW.into())).await?;

    while let Some(msg) = socket.next().await {
        match msg? {
            Message::Text(t) => {
                if let Some(ev) = parse_event_frame(&t) {
                    if tx.send(ev).await.is_err() {
                        break; // alıcı kapandı
                    }
                }
            }
            Message::Ping(p) => {
                socket.send(Message::Pong(p)).await?;
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_champ_select_update() {
        let frame = r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{"data":{"localPlayerCellId":1,"myTeam":[{"cellId":1,"championId":103,"assignedPosition":"middle"}]},"eventType":"Update","uri":"/lol-champ-select/v1/session"}]"#;
        match parse_event_frame(frame) {
            Some(LcuEvent::ChampSelect(s)) => {
                assert_eq!(s.locked_champion_id(), Some(103));
                assert_eq!(s.assigned_position().as_deref(), Some("middle"));
            }
            other => panic!("beklenmeyen: {other:?}"),
        }
    }

    #[test]
    fn delete_event_ends_champ_select() {
        let frame = r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{"data":null,"eventType":"Delete","uri":"/lol-champ-select/v1/session"}]"#;
        assert!(matches!(
            parse_event_frame(frame),
            Some(LcuEvent::ChampSelectEnded)
        ));
    }

    #[test]
    fn parses_gameflow_phase() {
        let frame = r#"[8,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",{"data":"ChampSelect","eventType":"Update","uri":"/lol-gameflow/v1/gameflow-phase"}]"#;
        match parse_event_frame(frame) {
            Some(LcuEvent::GameflowPhase(p)) => assert_eq!(p, "ChampSelect"),
            other => panic!("beklenmeyen: {other:?}"),
        }
    }

    #[test]
    fn ignores_unrelated_frames() {
        assert!(parse_event_frame(r#"[8,"OnJsonApiEvent",{"uri":"/lol-chat/v1/me","eventType":"Update","data":{}}]"#).is_none());
        assert!(parse_event_frame("not json").is_none());
        assert!(parse_event_frame("[5,\"x\"]").is_none());
    }
}
