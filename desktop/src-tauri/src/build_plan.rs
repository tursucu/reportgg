//! championDetail → aktarılacak somut plan (rün sayfası + shard + spell +
//! eşya seti). Kaynak seçimi (en popüler / en yüksek WR / matchup-özel)
//! burada, LCU'ya yazımdan bağımsız ve saf olarak yapılır — testlenebilir.

use serde::{Deserialize, Serialize};

use crate::api::model::{
    winrate, BuildCount, ChampionDetail, ItemCount, RunePageCount, ShardCount, SlotItemCount,
    SpellPair,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum BuildSource {
    #[default]
    MostPopular,
    HighestWinrate,
    MatchupSpecific,
}

/// "En yüksek WR" seçilirken kabul edilecek asgari örneklem:
/// mutlak taban 20 maç VE en popüler seçeneğin en az %5'i.
fn min_sample(best_games: i64) -> i64 {
    std::cmp::max(20, best_games / 20)
}

fn pick<'a, T, G, W>(items: &'a [T], source: BuildSource, games: G, wins: W) -> Option<&'a T>
where
    G: Fn(&T) -> i64,
    W: Fn(&T) -> i64,
{
    if items.is_empty() {
        return None;
    }
    let best_games = items.iter().map(&games).max().unwrap_or(0);
    match source {
        BuildSource::MostPopular => items.iter().max_by_key(|x| games(x)),
        // matchup-özel veri henüz yok (bkz. PlanNote::MatchupUnavailable) —
        // istatistiksel olarak en güvenli yakınsama en yüksek WR'dir.
        BuildSource::HighestWinrate | BuildSource::MatchupSpecific => {
            let floor = min_sample(best_games);
            let mut pool: Vec<&T> = items.iter().filter(|x| games(x) >= floor).collect();
            if pool.is_empty() {
                pool = items.iter().collect();
            }
            pool.into_iter().max_by(|a, b| {
                winrate(wins(a), games(a))
                    .partial_cmp(&winrate(wins(b), games(b)))
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| games(a).cmp(&games(b)))
            })
        }
    }
}

/// Plan üretilirken kullanıcıya gösterilecek şeffaflık notları.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanNote {
    /// Backend matchup-özel build varyantı DÖNMÜYOR (yalnız matchup winrate'i
    /// var). Kaynak "en yüksek WR"ye düşürüldü.
    MatchupUnavailable { opponent: Option<String> },
    /// Rol çözülemedi; rol filtresiz (tüm roller) veri kullanıldı.
    RoleUnknown,
    /// Örneklem düşük — aktarım yapılır ama güven düşüktür.
    LowSample { games: i64 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunePlan {
    pub primary_style: i64,
    /// Keystone + 3 minör.
    pub primary: Vec<i64>,
    pub sub_style: i64,
    pub secondary: Vec<i64>,
    /// offense, flex, defense.
    pub shards: Vec<i64>,
    pub games: i64,
    pub wins: i64,
}

impl RunePlan {
    /// LCU `selectedPerkIds` sırası: 4 primary + 2 secondary + 3 shard.
    pub fn selected_perk_ids(&self) -> Vec<i64> {
        let mut v = Vec::with_capacity(9);
        v.extend(self.primary.iter().copied());
        v.extend(self.secondary.iter().copied());
        v.extend(self.shards.iter().copied());
        v
    }

    pub fn is_complete(&self) -> bool {
        self.primary_style > 0
            && self.sub_style > 0
            && self.primary.len() == 4
            && self.secondary.len() == 2
            && self.shards.len() == 3
            && self.selected_perk_ids().iter().all(|id| *id > 0)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildPlan {
    pub champion: String,
    pub champion_id: i64,
    pub role: Option<String>,
    pub patch: String,
    pub tier: String,
    pub source: BuildSource,
    pub runes: Option<RunePlan>,
    /// (spell1, spell2) — Flash tarafı LCU yazımında korunur.
    pub spells: Option<(i64, i64)>,
    pub starter_items: Vec<i64>,
    /// Sıralı çekirdek build (buildOrders).
    pub core_items: Vec<i64>,
    /// 4./5./6. eşya seçenekleri, slot → seçenek listesi.
    pub late_items: Vec<(i64, Vec<i64>)>,
    pub total_matches: i64,
    pub notes: Vec<PlanNote>,
}

impl BuildPlan {
    /// LCU'ya yazılacak sayfa/set adı — silme sırasında bizim ürettiğimizi
    /// tanımak için sabit önek kullanılır.
    pub const PREFIX: &'static str = "report.gg";

    pub fn page_name(&self) -> String {
        let role = self
            .role
            .as_deref()
            .map(short_role)
            .unwrap_or("")
            .to_string();
        let name = if role.is_empty() {
            format!("{} {}", Self::PREFIX, self.champion)
        } else {
            format!("{} {} {}", Self::PREFIX, self.champion, role)
        };
        // LCU rün sayfası adı 25 karakterle sınırlı.
        truncate_chars(&name, 25)
    }
}

fn truncate_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

pub fn short_role(role: &str) -> &'static str {
    match role.to_ascii_uppercase().as_str() {
        "TOP" => "TOP",
        "JUNGLE" => "JGL",
        "MIDDLE" => "MID",
        "BOTTOM" => "ADC",
        "UTILITY" => "SUP",
        _ => "",
    }
}

/// LCU `assignedPosition` → backend `teamPosition` (Match-V5) eşlemesi.
pub fn lcu_position_to_role(pos: &str) -> Option<&'static str> {
    match pos.to_ascii_lowercase().as_str() {
        "top" => Some("TOP"),
        "jungle" => Some("JUNGLE"),
        "middle" | "mid" => Some("MIDDLE"),
        "bottom" | "bot" | "adc" => Some("BOTTOM"),
        "utility" | "support" => Some("UTILITY"),
        _ => None,
    }
}

pub struct PlanInput<'a> {
    pub detail: &'a ChampionDetail,
    pub champion_id: i64,
    pub role: Option<String>,
    pub source: BuildSource,
    pub opponent: Option<String>,
}

pub fn plan_from_detail(input: PlanInput<'_>) -> BuildPlan {
    let d = input.detail;
    let mut notes = Vec::new();
    if input.role.is_none() {
        notes.push(PlanNote::RoleUnknown);
    }
    if input.source == BuildSource::MatchupSpecific {
        notes.push(PlanNote::MatchupUnavailable {
            opponent: input.opponent.clone(),
        });
    }

    let page: Option<&RunePageCount> = pick(&d.rune_pages, input.source, |x| x.games, |x| x.wins);
    let shard: Option<&ShardCount> = pick(&d.stat_shards, input.source, |x| x.games, |x| x.wins);
    let spell: Option<&SpellPair> = pick(&d.spells, input.source, |x| x.games, |x| x.wins);

    if let Some(p) = page {
        if p.games < 20 {
            notes.push(PlanNote::LowSample { games: p.games });
        }
    }

    let runes = page.map(|p| RunePlan {
        primary_style: p.primary_style,
        primary: p.primary.clone(),
        sub_style: p.sub_style,
        secondary: p.secondary.clone(),
        shards: shard
            .map(|s| vec![s.offense, s.flex, s.defense])
            .unwrap_or_default(),
        games: p.games,
        wins: p.wins,
    });

    let starter_items = top_items(&d.starter_items, 3);
    let core: Option<&BuildCount> = pick(
        if d.build_orders.is_empty() {
            &d.builds
        } else {
            &d.build_orders
        },
        input.source,
        |x| x.games,
        |x| x.wins,
    );
    let late_items = late_slots(&d.item_slots, input.source);

    BuildPlan {
        champion: d.champion.clone(),
        champion_id: input.champion_id,
        role: input.role,
        patch: d.patch.clone(),
        tier: d.tier.clone(),
        source: input.source,
        runes,
        spells: spell.map(|s| (s.spell1, s.spell2)),
        starter_items,
        core_items: core.map(|b| b.items.clone()).unwrap_or_default(),
        late_items,
        total_matches: d.total_matches,
        notes,
    }
}

fn top_items(items: &[ItemCount], n: usize) -> Vec<i64> {
    let mut v: Vec<&ItemCount> = items.iter().collect();
    v.sort_by(|a, b| b.games.cmp(&a.games));
    v.into_iter().take(n).map(|i| i.item_id).collect()
}

fn late_slots(slots: &[SlotItemCount], source: BuildSource) -> Vec<(i64, Vec<i64>)> {
    let mut out: Vec<(i64, Vec<i64>)> = Vec::new();
    for slot in [4_i64, 5, 6] {
        let mut rows: Vec<&SlotItemCount> = slots.iter().filter(|s| s.slot == slot).collect();
        if rows.is_empty() {
            continue;
        }
        let best_games = rows.iter().map(|r| r.games).max().unwrap_or(0);
        match source {
            BuildSource::MostPopular => rows.sort_by(|a, b| b.games.cmp(&a.games)),
            _ => {
                let floor = min_sample(best_games);
                rows.sort_by(|a, b| {
                    let (aw, bw) = (
                        if a.games >= floor { winrate(a.wins, a.games) } else { -1.0 },
                        if b.games >= floor { winrate(b.wins, b.games) } else { -1.0 },
                    );
                    bw.partial_cmp(&aw)
                        .unwrap_or(std::cmp::Ordering::Equal)
                        .then_with(|| b.games.cmp(&a.games))
                });
            }
        }
        out.push((slot, rows.into_iter().take(4).map(|r| r.item_id).collect()));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(primary_style: i64, keystone: i64, games: i64, wins: i64) -> RunePageCount {
        RunePageCount {
            primary_style,
            primary: vec![keystone, 8139, 8138, 8135],
            sub_style: 8200,
            secondary: vec![8210, 8237],
            games,
            wins,
        }
    }

    fn detail() -> ChampionDetail {
        ChampionDetail {
            champion: "Ahri".into(),
            patch: "16.15".into(),
            tier: "EMERALD+".into(),
            total_matches: 10_000,
            rune_pages: vec![
                page(8100, 8112, 1000, 510),  // popüler, %51
                page(8200, 8214, 300, 180),   // %60, örneklem yeterli (>=50)
                page(8300, 8351, 5, 5),       // %100 ama 5 maç — elenmeli
            ],
            stat_shards: vec![
                ShardCount { offense: 5008, flex: 5008, defense: 5001, games: 900, wins: 460 },
                ShardCount { offense: 5005, flex: 5008, defense: 5002, games: 200, wins: 130 },
            ],
            spells: vec![
                SpellPair { spell1: 4, spell2: 14, games: 800, wins: 400 },
                SpellPair { spell1: 4, spell2: 12, games: 200, wins: 130 },
            ],
            starter_items: vec![
                ItemCount { item_id: 1056, games: 700, wins: 360 },
                ItemCount { item_id: 2003, games: 690, wins: 350 },
                ItemCount { item_id: 3340, games: 650, wins: 330 },
                ItemCount { item_id: 1055, games: 10, wins: 5 },
            ],
            build_orders: vec![
                BuildCount { items: vec![6655, 3020, 3157], games: 500, wins: 260 },
                BuildCount { items: vec![6653, 3020, 3165], games: 120, wins: 80 },
            ],
            builds: vec![],
            item_slots: vec![
                SlotItemCount { slot: 4, item_id: 3089, games: 300, wins: 160 },
                SlotItemCount { slot: 4, item_id: 3135, games: 100, wins: 70 },
                SlotItemCount { slot: 5, item_id: 3157, games: 200, wins: 100 },
            ],
            matchups: vec![],
        }
    }

    fn plan(source: BuildSource) -> BuildPlan {
        plan_from_detail(PlanInput {
            detail: &detail(),
            champion_id: 103,
            role: Some("MIDDLE".into()),
            source,
            opponent: None,
        })
    }

    #[test]
    fn most_popular_picks_highest_games() {
        let p = plan(BuildSource::MostPopular);
        let r = p.runes.unwrap();
        assert_eq!(r.primary_style, 8100);
        assert_eq!(r.games, 1000);
        assert_eq!(p.spells, Some((4, 14)));
        assert_eq!(p.core_items, vec![6655, 3020, 3157]);
    }

    #[test]
    fn highest_winrate_respects_min_sample() {
        let p = plan(BuildSource::HighestWinrate);
        let r = p.runes.unwrap();
        // %100'lük 5 maçlık sayfa elenmeli, %60'lık 300 maçlık kazanmalı.
        assert_eq!(r.primary_style, 8200);
        assert_eq!(r.games, 300);
        assert_eq!(p.spells, Some((4, 12)));
    }

    #[test]
    fn matchup_source_degrades_with_note() {
        let p = plan_from_detail(PlanInput {
            detail: &detail(),
            champion_id: 103,
            role: Some("MIDDLE".into()),
            source: BuildSource::MatchupSpecific,
            opponent: Some("Zed".into()),
        });
        assert!(p.notes.contains(&PlanNote::MatchupUnavailable {
            opponent: Some("Zed".into())
        }));
        // Yine de kullanılabilir bir plan üretilmeli.
        assert!(p.runes.is_some());
    }

    #[test]
    fn selected_perk_ids_have_nine_entries_in_lcu_order() {
        let p = plan(BuildSource::MostPopular);
        let r = p.runes.unwrap();
        let ids = r.selected_perk_ids();
        assert_eq!(ids.len(), 9);
        assert_eq!(&ids[..4], &[8112, 8139, 8138, 8135]);
        assert_eq!(&ids[4..6], &[8210, 8237]);
        assert_eq!(&ids[6..], &[5008, 5008, 5001]);
        assert!(r.is_complete());
    }

    #[test]
    fn page_name_is_prefixed_and_short() {
        let p = plan(BuildSource::MostPopular);
        assert_eq!(p.page_name(), "report.gg Ahri MID");
        assert!(p.page_name().chars().count() <= 25);
    }

    #[test]
    fn long_champion_name_is_truncated_to_lcu_limit() {
        let mut d = detail();
        d.champion = "Nunu & Willump the Yeti".into();
        let p = plan_from_detail(PlanInput {
            detail: &d,
            champion_id: 20,
            role: Some("JUNGLE".into()),
            source: BuildSource::MostPopular,
            opponent: None,
        });
        assert_eq!(p.page_name().chars().count(), 25);
    }

    #[test]
    fn empty_detail_yields_no_runes_but_no_panic() {
        let d = ChampionDetail {
            champion: "Ahri".into(),
            patch: "16.15".into(),
            tier: "EMERALD+".into(),
            total_matches: 0,
            rune_pages: vec![],
            stat_shards: vec![],
            spells: vec![],
            starter_items: vec![],
            build_orders: vec![],
            builds: vec![],
            item_slots: vec![],
            matchups: vec![],
        };
        let p = plan_from_detail(PlanInput {
            detail: &d,
            champion_id: 103,
            role: None,
            source: BuildSource::MostPopular,
            opponent: None,
        });
        assert!(p.runes.is_none());
        assert!(p.notes.contains(&PlanNote::RoleUnknown));
    }

    #[test]
    fn position_mapping_matches_backend_roles() {
        assert_eq!(lcu_position_to_role("middle"), Some("MIDDLE"));
        assert_eq!(lcu_position_to_role("utility"), Some("UTILITY"));
        assert_eq!(lcu_position_to_role(""), None);
    }
}
