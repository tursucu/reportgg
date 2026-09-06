//! backend/graph/schema.graphqls `ChampionDetail` alt kümesi — masaüstü
//! aktarım sözleşmesi. Alan adları şemayla BİREBİR aynı olmalı.

use serde::{Deserialize, Serialize};

/// TAM rün sayfası kombosu (satır bazlı değil — sayfanın kendisi).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RunePageCount {
    pub primary_style: i64,
    /// Keystone + 3 primary minör, seçim sırasıyla.
    pub primary: Vec<i64>,
    pub sub_style: i64,
    pub secondary: Vec<i64>,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShardCount {
    pub offense: i64,
    pub flex: i64,
    pub defense: i64,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpellPair {
    pub spell1: i64,
    pub spell2: i64,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ItemCount {
    pub item_id: i64,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BuildCount {
    pub items: Vec<i64>,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SlotItemCount {
    pub slot: i64,
    pub item_id: i64,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MatchupStat {
    pub opponent: String,
    pub role: String,
    pub games: i64,
    pub wins: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionDetail {
    pub champion: String,
    pub patch: String,
    pub tier: String,
    /// DİKKAT: bu, şampiyonun maç sayısı DEĞİL — yama+tier+bölge kesitindeki
    /// toplam örneklem (pickrate paydası). Gerçek backend'de üç farklı
    /// şampiyon için aynı değer döndüğü doğrulandı (2026-08-19).
    pub total_matches: i64,
    #[serde(default)]
    pub rune_pages: Vec<RunePageCount>,
    #[serde(default)]
    pub stat_shards: Vec<ShardCount>,
    #[serde(default)]
    pub spells: Vec<SpellPair>,
    #[serde(default)]
    pub starter_items: Vec<ItemCount>,
    #[serde(default)]
    pub build_orders: Vec<BuildCount>,
    #[serde(default)]
    pub builds: Vec<BuildCount>,
    #[serde(default)]
    pub item_slots: Vec<SlotItemCount>,
    #[serde(default)]
    pub matchups: Vec<MatchupStat>,
}

pub fn winrate(wins: i64, games: i64) -> f64 {
    if games <= 0 {
        0.0
    } else {
        wins as f64 / games as f64
    }
}
