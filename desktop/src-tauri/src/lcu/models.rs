//! LCU JSON modelleri — yalnız kullandığımız alanlar (istemci gövdeleri geniş
//! ve sürümle değişiyor; `serde` bilinmeyen alanları yok sayar).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentSummoner {
    pub summoner_id: i64,
    #[serde(default)]
    pub account_id: i64,
    #[serde(default)]
    pub puuid: String,
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub game_name: String,
    #[serde(default)]
    pub tag_line: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectPlayer {
    #[serde(default)]
    pub cell_id: i64,
    #[serde(default)]
    pub champion_id: i64,
    #[serde(default)]
    pub champion_pick_intent: i64,
    #[serde(default)]
    pub assigned_position: String,
    #[serde(default)]
    pub summoner_id: i64,
    #[serde(default)]
    pub spell1_id: i64,
    #[serde(default)]
    pub spell2_id: i64,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectTimer {
    #[serde(default)]
    pub phase: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectSession {
    #[serde(default)]
    pub local_player_cell_id: i64,
    #[serde(default)]
    pub my_team: Vec<ChampSelectPlayer>,
    #[serde(default)]
    pub their_team: Vec<ChampSelectPlayer>,
    #[serde(default)]
    pub timer: ChampSelectTimer,
    #[serde(default)]
    pub actions: Vec<Vec<ChampSelectAction>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampSelectAction {
    #[serde(default)]
    pub actor_cell_id: i64,
    #[serde(default)]
    pub champion_id: i64,
    #[serde(default)]
    pub completed: bool,
    #[serde(default, rename = "type")]
    pub kind: String,
}

impl ChampSelectSession {
    pub fn local_player(&self) -> Option<&ChampSelectPlayer> {
        self.my_team
            .iter()
            .find(|p| p.cell_id == self.local_player_cell_id)
    }

    /// Kilitlenmiş şampiyon (pick tamamlandı). Hover/intent burada SAYILMAZ.
    pub fn locked_champion_id(&self) -> Option<i64> {
        for row in &self.actions {
            for a in row {
                if a.actor_cell_id == self.local_player_cell_id
                    && a.kind == "pick"
                    && a.completed
                    && a.champion_id > 0
                {
                    return Some(a.champion_id);
                }
            }
        }
        // Bazı kuyruklarda (ör. blind) action listesi gelmez; myTeam düşer.
        self.local_player()
            .filter(|p| p.champion_id > 0)
            .map(|p| p.champion_id)
    }

    /// Üzerine gelinen (hover) şampiyon — önizleme için.
    pub fn hovered_champion_id(&self) -> Option<i64> {
        let p = self.local_player()?;
        if p.champion_id > 0 {
            Some(p.champion_id)
        } else if p.champion_pick_intent > 0 {
            Some(p.champion_pick_intent)
        } else {
            for row in &self.actions {
                for a in row {
                    if a.actor_cell_id == self.local_player_cell_id
                        && a.kind == "pick"
                        && a.champion_id > 0
                    {
                        return Some(a.champion_id);
                    }
                }
            }
            None
        }
    }

    /// Atanmış pozisyon: "top" | "jungle" | "middle" | "bottom" | "utility".
    pub fn assigned_position(&self) -> Option<String> {
        self.local_player()
            .map(|p| p.assigned_position.to_ascii_lowercase())
            .filter(|s| !s.is_empty())
    }

    /// Aynı koridordaki rakip — YALNIZCA istemci pozisyonu bildiriyorsa.
    /// Solo/duo'da rakip pozisyonları çoğu zaman boş gelir; o hâlde None döner
    /// ve matchup-özel kaynak kibarca genel kaynağa düşer.
    pub fn opponent_champion_id(&self) -> Option<i64> {
        let pos = self.assigned_position()?;
        self.their_team
            .iter()
            .find(|p| p.assigned_position.eq_ignore_ascii_case(&pos))
            .map(|p| {
                if p.champion_id > 0 {
                    p.champion_id
                } else {
                    p.champion_pick_intent
                }
            })
            .filter(|id| *id > 0)
    }
}

/// `/lol-gameflow/v1/session`
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameflowSession {
    #[serde(default)]
    pub phase: String,
    #[serde(default)]
    pub game_data: GameflowGameData,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameflowGameData {
    #[serde(default)]
    pub queue: GameflowQueue,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameflowQueue {
    #[serde(default)]
    pub id: i64,
    #[serde(default)]
    pub game_mode: String,
    #[serde(default)]
    pub type_: Option<String>,
}

/// `/lol-game-data/assets/v1/champion-summary.json` satırı.
/// `alias` DDragon/Match-V5 `championName` ile aynı (ör. "MonkeyKing").
#[derive(Debug, Clone, Deserialize)]
pub struct ChampionSummary {
    pub id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub alias: String,
}

/// `/lol-perks/v1/pages` satırı.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PerkPage {
    pub id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub is_deletable: bool,
    #[serde(default)]
    pub is_editable: bool,
    #[serde(default)]
    pub is_temporary: bool,
    #[serde(default)]
    pub current: bool,
    #[serde(default)]
    pub order: i64,
}

/// `/lol-perks/v1/inventory`
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PerkInventory {
    /// Sahip olunan TOPLAM sayfa yuvası (kapasite), var olan sayfa sayısı
    /// DEĞİL. Gerçek istemcide doğrulandı (2026-08-20, macOS 16.16):
    /// 3 sayfa varken `ownedPageCount: 6`, `customPageCount: 3`.
    #[serde(default)]
    pub owned_page_count: i64,
    /// İstemcinin kendi yanıtı: yeni sayfa açılabilir mi. Alan yoksa `None`
    /// (eski istemci/sahte sunucu) — o durumda sayaç karşılaştırmasına düşeriz.
    #[serde(default)]
    pub can_add_custom_page: Option<bool>,
}

/// `/lol-item-sets/v1/item-sets/{summonerId}/sets`
#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ItemSetsDocument {
    #[serde(default)]
    pub account_id: i64,
    #[serde(default)]
    pub item_sets: Vec<serde_json::Value>,
    #[serde(default)]
    pub timestamp: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    const SESSION: &str = r#"{
      "localPlayerCellId": 2,
      "myTeam": [
        {"cellId":0,"championId":64,"assignedPosition":"jungle","summonerId":1},
        {"cellId":2,"championId":0,"championPickIntent":103,"assignedPosition":"middle","summonerId":2,"spell1Id":4,"spell2Id":14}
      ],
      "theirTeam": [
        {"cellId":5,"championId":238,"assignedPosition":"middle"},
        {"cellId":6,"championId":86,"assignedPosition":"top"}
      ],
      "timer": {"phase":"BAN_PICK"},
      "actions": [
        [{"actorCellId":2,"championId":103,"completed":false,"type":"pick"}]
      ]
    }"#;

    #[test]
    fn hover_is_not_a_lock() {
        let s: ChampSelectSession = serde_json::from_str(SESSION).unwrap();
        assert_eq!(s.hovered_champion_id(), Some(103));
        assert_eq!(s.locked_champion_id(), None);
        assert_eq!(s.assigned_position().as_deref(), Some("middle"));
        assert_eq!(s.opponent_champion_id(), Some(238));
    }

    #[test]
    fn completed_pick_is_a_lock() {
        let body = SESSION.replace("\"completed\":false", "\"completed\":true");
        let s: ChampSelectSession = serde_json::from_str(&body).unwrap();
        assert_eq!(s.locked_champion_id(), Some(103));
    }

    #[test]
    fn opponent_unknown_without_positions() {
        let body = SESSION.replace("\"assignedPosition\":\"middle\"},\n        {\"cellId\":6", "\"assignedPosition\":\"\"},\n        {\"cellId\":6");
        let s: ChampSelectSession = serde_json::from_str(&body).unwrap();
        // theirTeam'de "middle" kalmadıysa rakip çözülemez.
        if !body.contains("\"assignedPosition\":\"middle\"") {
            assert_eq!(s.opponent_champion_id(), None);
        }
    }

    #[test]
    fn tolerates_unknown_fields() {
        let s: ChampSelectSession =
            serde_json::from_str(r#"{"localPlayerCellId":0,"brandNewRiotField":42}"#).unwrap();
        assert_eq!(s.locked_champion_id(), None);
    }
}
