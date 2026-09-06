//! Plan → League Client'a yazım.
//!
//! ⚠️ SINIR: burada YALNIZCA LCU REST uçları kullanılır. Hiçbir oyun dosyası
//! (Config/ItemSets, Game/ dizini, herhangi bir .cfg) okunmaz ya da yazılmaz.
//! Eşya setleri de istemcinin `/lol-item-sets` ucundan geçer — dosya sistemine
//! DOKUNULMAZ. Bu, Riot'un üçüncü taraf uygulama politikasının çizdiği sınırdır.

use std::collections::HashMap;

use serde_json::{json, Value};

use super::client::{LcuClient, LcuError};
use super::models::{
    ChampSelectSession, ChampionSummary, CurrentSummoner, GameflowSession, ItemSetsDocument,
    PerkInventory, PerkPage,
};
use crate::build_plan::BuildPlan;

pub const FLASH_SPELL_ID: i64 = 4;

#[derive(Debug, thiserror::Error)]
pub enum ApplyError {
    #[error(transparent)]
    Lcu(#[from] LcuError),
    #[error("plan eksik: {0}")]
    IncompletePlan(String),
    #[error("boş rün sayfası yuvası yok — istemcide bir sayfa açın ya da 'dolu sayfayı geri dönüştür' ayarını açın")]
    NoFreeRunePage,
}

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyOutcome {
    pub runes_page_id: Option<i64>,
    pub spells: Option<(i64, i64)>,
    pub item_set_title: Option<String>,
    pub warnings: Vec<String>,
}

// ---- okuma uçları ----

pub async fn current_summoner(c: &LcuClient) -> Result<CurrentSummoner, LcuError> {
    c.get("/lol-summoner/v1/current-summoner").await
}

pub async fn gameflow_phase(c: &LcuClient) -> Result<String, LcuError> {
    c.get::<String>("/lol-gameflow/v1/gameflow-phase").await
}

pub async fn gameflow_session(c: &LcuClient) -> Result<Option<GameflowSession>, LcuError> {
    c.get::<Option<GameflowSession>>("/lol-gameflow/v1/session")
        .await
}

pub async fn champ_select_session(c: &LcuClient) -> Result<Option<ChampSelectSession>, LcuError> {
    match c
        .get::<Option<ChampSelectSession>>("/lol-champ-select/v1/session")
        .await
    {
        Ok(v) => Ok(v),
        // Champ select dışında istemci 404 döner — bu bir hata değil.
        Err(LcuError::Status { status: 404, .. }) => Ok(None),
        Err(e) => Err(e),
    }
}

/// championId → alias ("MonkeyKing"). Alias, Match-V5 `championName` ve
/// backend `championDetail(champion:)` ile aynı sözlüktür.
pub async fn champion_alias_map(c: &LcuClient) -> Result<HashMap<i64, String>, LcuError> {
    let rows: Vec<ChampionSummary> = c
        .get("/lol-game-data/assets/v1/champion-summary.json")
        .await?;
    Ok(rows
        .into_iter()
        .filter(|r| r.id > 0)
        .map(|r| {
            let alias = if r.alias.is_empty() { r.name.clone() } else { r.alias.clone() };
            (r.id, alias)
        })
        .collect())
}

// ---- rün sayfası ----

/// Kendi ürettiğimiz sayfaları temizler, gerekiyorsa yer açar, yeni sayfayı
/// yazar ve aktif hâle getirir. Dönen değer yeni sayfanın id'sidir.
pub async fn apply_runes(
    c: &LcuClient,
    plan: &BuildPlan,
    recycle_when_full: bool,
) -> Result<i64, ApplyError> {
    let runes = plan
        .runes
        .as_ref()
        .ok_or_else(|| ApplyError::IncompletePlan("rün sayfası verisi yok".into()))?;
    if !runes.is_complete() {
        return Err(ApplyError::IncompletePlan(format!(
            "eksik rün seçimi: {} primary, {} secondary, {} shard",
            runes.primary.len(),
            runes.secondary.len(),
            runes.shards.len()
        )));
    }

    let pages: Vec<PerkPage> = c.get("/lol-perks/v1/pages").await?;
    let ours: Vec<&PerkPage> = pages
        .iter()
        .filter(|p| p.name.starts_with(BuildPlan::PREFIX) && p.is_deletable)
        .collect();
    for p in &ours {
        c.delete(&format!("/lol-perks/v1/pages/{}", p.id)).await?;
    }

    let inventory: PerkInventory = c.get("/lol-perks/v1/inventory").await?;
    let remaining: Vec<&PerkPage> = pages
        .iter()
        .filter(|p| !p.name.starts_with(BuildPlan::PREFIX) && !p.is_temporary)
        .collect();
    // İstemci "yeni sayfa açamazsın" diyorsa ona uy; demiyorsa (alan yoksa)
    // kapasite karşılaştırmasına düş.
    let owned = inventory.owned_page_count;
    let full = match inventory.can_add_custom_page {
        Some(can) => !can,
        None => owned > 0 && (remaining.len() as i64) >= owned,
    };
    if full {
        if !recycle_when_full {
            return Err(ApplyError::NoFreeRunePage);
        }
        // Kullanıcı açıkça izin verdiyse: en sondaki silinebilir sayfayı geri dönüştür.
        let victim = remaining
            .iter()
            .filter(|p| p.is_deletable)
            .max_by_key(|p| p.order)
            .ok_or(ApplyError::NoFreeRunePage)?;
        c.delete(&format!("/lol-perks/v1/pages/{}", victim.id))
            .await?;
    }

    let body = json!({
        "name": plan.page_name(),
        "primaryStyleId": runes.primary_style,
        "subStyleId": runes.sub_style,
        "selectedPerkIds": runes.selected_perk_ids(),
        "current": true,
        "isTemporary": false,
    });
    let created: PerkPage = c.post("/lol-perks/v1/pages", &body).await?;
    // Bazı istemci sürümlerinde POST gövdesindeki `current` yok sayılıyor.
    let _ = c
        .put::<Value>("/lol-perks/v1/currentpage", &json!(created.id))
        .await;
    Ok(created.id)
}

// ---- summoner spell ----

/// Flash'ı kullanıcının alışık olduğu tuşta bırakır (D/F kas hafızası).
pub fn order_spells(recommended: (i64, i64), current: (i64, i64)) -> (i64, i64) {
    let (a, b) = recommended;
    if a == FLASH_SPELL_ID && current.1 == FLASH_SPELL_ID {
        (b, a)
    } else if b == FLASH_SPELL_ID && current.0 == FLASH_SPELL_ID {
        (b, a)
    } else {
        (a, b)
    }
}

pub async fn apply_spells(
    c: &LcuClient,
    plan: &BuildPlan,
    current: (i64, i64),
) -> Result<(i64, i64), ApplyError> {
    let rec = plan
        .spells
        .ok_or_else(|| ApplyError::IncompletePlan("summoner spell verisi yok".into()))?;
    let (s1, s2) = order_spells(rec, current);
    let body = json!({ "spell1Id": s1, "spell2Id": s2 });
    c.patch::<Value>("/lol-champ-select/v1/session/my-selection", &body)
        .await?;
    Ok((s1, s2))
}

// ---- eşya seti ----

pub fn item_set_json(plan: &BuildPlan) -> Value {
    let mut blocks: Vec<Value> = Vec::new();
    let block = |title: &str, ids: &[i64]| -> Value {
        json!({
            "type": title,
            "hideIfSummonerSpell": "",
            "showIfSummonerSpell": "",
            "items": ids.iter().map(|id| json!({"id": id.to_string(), "count": 1})).collect::<Vec<_>>(),
        })
    };
    if !plan.starter_items.is_empty() {
        blocks.push(block("Başlangıç", &plan.starter_items));
    }
    if !plan.core_items.is_empty() {
        blocks.push(block("Çekirdek build", &plan.core_items));
    }
    for (slot, ids) in &plan.late_items {
        if !ids.is_empty() {
            blocks.push(block(&format!("{slot}. eşya"), ids));
        }
    }
    json!({
        "title": plan.page_name(),
        "type": "custom",
        "map": "any",
        "mode": "any",
        "sortrank": 1,
        "startedFrom": "blank",
        "preferredItemSlots": [],
        "associatedChampions": [plan.champion_id],
        "associatedMaps": [11, 12],
        "uid": format!("{}-{}", BuildPlan::PREFIX, plan.champion_id),
        "blocks": blocks,
    })
}

pub async fn apply_item_set(
    c: &LcuClient,
    summoner_id: i64,
    account_id: i64,
    plan: &BuildPlan,
) -> Result<String, ApplyError> {
    let path = format!("/lol-item-sets/v1/item-sets/{summoner_id}/sets");
    let mut doc: ItemSetsDocument = c.get(&path).await.unwrap_or_default();
    let new_set = item_set_json(plan);
    let our_uid = new_set["uid"].as_str().unwrap_or_default().to_string();
    doc.item_sets.retain(|s| {
        let uid = s.get("uid").and_then(|v| v.as_str()).unwrap_or("");
        let title = s.get("title").and_then(|v| v.as_str()).unwrap_or("");
        uid != our_uid && !title.starts_with(BuildPlan::PREFIX)
    });
    doc.item_sets.insert(0, new_set);
    if doc.account_id == 0 {
        doc.account_id = account_id;
    }
    let body = json!({
        "accountId": doc.account_id,
        "itemSets": doc.item_sets,
        "timestamp": doc.timestamp,
    });
    c.put::<Value>(&path, &body).await?;
    Ok(plan.page_name())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::build_plan::{BuildSource, RunePlan};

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
            starter_items: vec![1056, 2003],
            core_items: vec![6655, 3020, 3157],
            late_items: vec![(4, vec![3089])],
            total_matches: 10_000,
            notes: vec![],
        }
    }

    #[test]
    fn flash_stays_on_the_same_key() {
        // Kullanıcı Flash'ı F'de (slot 2) tutuyor, öneri (4,14) → (14,4).
        assert_eq!(order_spells((4, 14), (14, 4)), (14, 4));
        // Kullanıcı Flash'ı D'de (slot 1) tutuyor → sıra korunur.
        assert_eq!(order_spells((4, 14), (4, 12)), (4, 14));
        // Öneride Flash ikinci sırada, kullanıcı D'de tutuyor → çevrilir.
        assert_eq!(order_spells((14, 4), (4, 12)), (4, 14));
    }

    #[test]
    fn item_set_has_no_file_path_and_uses_blocks() {
        let v = item_set_json(&plan());
        assert_eq!(v["title"], "report.gg Ahri MID");
        assert_eq!(v["associatedChampions"][0], 103);
        let blocks = v["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), 3);
        assert_eq!(blocks[0]["items"][0]["id"], "1056");
        // uid sabit → tekrar yazımda çoğalmaz.
        assert_eq!(v["uid"], "report.gg-103");
    }
}
