"use client";

/**
 * Champion detail — "build workbench" ekranı (design_handoff_reportgg_last,
 * report.gg.dc.html 1079-1506 birebir port; mock veriler gerçek agregatlara
 * bağlandı). Yapı: header (skill kareleri + 4 stat + intro + ✦ tips) →
 * lane/filtre barı → Build/Counters sekmeleri → workbench kartı (Builds/Runes
 * iç sekmeleri) → koç notu + özet kartı → prose bölümü → related champions.
 * Ability order matrisi bilinçli olarak yok: skill-order verisi timeline
 * fazında gelecek (CLAUDE.md backlog).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { localePath } from "@/lib/locales";
import Link from "next/link";
import { op } from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { tpl } from "@/lib/i18n";
import {
  championDisplayName,
  championIcon,
  itemIcon,
  keystoneName,
  loadChampionMeta,
  loadRuneTrees,
  nameColor,
  runeAssetUrl,
  runeStyleIcon,
  runeStyleName,
  spellIcon,
  spellName,
  tierLabel,
  type ChampionMeta,
  type RuneStyleTree,
} from "@/lib/ddragon";
import { getItemData, itemTipProps, textTipProps } from "@/lib/tooltip";
import { riotIdToSlug } from "@/lib/riotid";
import {
  bandOf,
  BAND_BG,
  fmt1,
  fmt2,
  LANES,
  laneLabel,
  laneOfRole,
  MIN_ROLE_SHARE,
  minGames,
  pushRecentChampion,
  REGION_OPTIONS,
  regionOptionLabel,
  scoreOf,
  TIER_OPTIONS,
  tierOptionLabel,
  wrColor,
  type ChampionDetail,
  type ChampionStat,
  type LaneId,
} from "@/lib/champstats";
import {
  Dropdown,
  DropCloser,
  LaneIcon,
  LaneTabs,
} from "@/components/champions/controls";
import EmptyState from "@/components/EmptyState";

type DropId = "region" | "tier" | "patch" | null;

interface PageData {
  patches: string[];
  championDetail: ChampionDetail;
  championStats: { items: ChampionStat[] };
}

const CARD: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--t08)",
  borderRadius: 16,
};

const SECTION_LABEL: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: ".05em",
  textTransform: "uppercase",
  color: "var(--faint)",
};

const COL_HEAD: React.CSSProperties = {
  marginTop: 9,
  display: "flex",
  justifyContent: "space-between",
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: ".05em",
  textTransform: "uppercase",
  color: "var(--faint2)",
  padding: "0 9px",
};

/** description HTML'inden düz metin (situational detay paragrafı). */
const stripTags = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export default function ChampionDetailClient({
  name,
  initial,
  initialLane = "all",
  initialTab = "build",
  initialView = "builds",
  facetPath = "",
  headingSuffix = "",
}: {
  name: string;
  initial: PageData | null;
  /** SSR'da ?lane= parametresinden gelir — URL paylaşılabilir/indekslenebilir. */
  initialLane?: LaneId;
  /** Facet alt sayfaları (SEO): /counters → "counters" sekmesiyle açılır. */
  initialTab?: "build" | "counters";
  /** /runes → workbench Runes görünümüyle açılır. */
  initialView?: "builds" | "runes";
  /** Facet sayfasında lane değişimi URL'in facet yolunu korusun ("/counters"). */
  facetPath?: string;
  /** H1'e eklenen intent ("Counters", "Top Build"). Ana şampiyon sayfasında
   *  boş — orada başlık yalnız şampiyon adıdır (prototipe sadık). Facet ve
   *  koridor sayfalarında H1 sayfanın hedefini taşımalı (denetim R4). */
  headingSuffix?: string;
}) {
  const champId = decodeURIComponent(name);
  const { L, lang } = usePrefs();

  // --- filtreler ---
  const [region, setRegion] = useState("GLOBAL");
  const [tier, setTier] = useState("ALL");
  const [patch, setPatch] = useState<string | null>(null);
  const [lane, setLaneState] = useState<LaneId>(initialLane);
  const [openDrop, setOpenDrop] = useState<DropId>(null);
  // URL'i sunucu turu tetiklemeden güncelle (paylaşılabilir ?lane= linki);
  // veriyi zaten aşağıdaki op() fetch'i getiriyor.
  const setLane = (id: LaneId) => {
    setLaneState(id);
    if (typeof window !== "undefined") {
      const base = `/lol/champions/${name}${facetPath}`;
      window.history.replaceState(null, "", id === "all" ? base : `${base}?lane=${id}`);
    }
  };

  // --- veri ---
  const [patches, setPatches] = useState<string[]>(initial?.patches ?? []);
  const [detail, setDetail] = useState<ChampionDetail | null>(initial?.championDetail ?? null);
  const [statsItems, setStatsItems] = useState<ChampionStat[]>(initial?.championStats.items ?? []);
  const [loading, setLoading] = useState(initial === null);
  const [failed, setFailed] = useState(false);

  // --- workbench durumu ---
  const [champTab, setChampTab] = useState<"build" | "counters">(initialTab);
  const [bwTab, setBwTab] = useState<"builds" | "runes">(initialView);
  const [buildSel, setBuildSel] = useState(0);
  const [vsSel, setVsSel] = useState(-1);
  const [sitSel, setSitSel] = useState(0);
  const [ksSel, setKsSel] = useState(0);
  const [copied, setCopied] = useState(false);
  // Top-players seçimi: oyuncunun kendi rün sayfası/eşyaları workbench'e yansır.
  const [playerSel, setPlayerSel] = useState(-1);
  const [playerBuild, setPlayerBuild] = useState<{
    games: number; wins: number; spell1: number; spell2: number; starters: number[];
    runePage: { primaryStyle: number; primary: number[]; subStyle: number; secondary: number[] } | null;
    items: { itemId: number; games: number; wins: number }[];
    skillLevels: { level: number; slot: number; games: number }[];
  } | null>(null);
  const pb = playerSel >= 0 ? playerBuild : null;

  // --- DDragon yardımcı verileri ---
  const [runeTrees, setRuneTrees] = useState<RuneStyleTree[] | null>(null);
  const [champMeta, setChampMeta] = useState<Record<string, ChampionMeta> | null>(null);
  const [itemInfo, setItemInfo] = useState<Record<number, { name: string; desc: string; gold: number }>>({});

  useEffect(() => {
    pushRecentChampion(champId);
  }, [champId]);

  useEffect(() => {
    let alive = true;
    loadRuneTrees(lang).then((t) => alive && setRuneTrees(t)).catch(() => {});
    loadChampionMeta(lang).then((m) => alive && setChampMeta(m)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [lang]);

  // İlk yük sunucudan (SSR); bu effect yalnızca filtre değişimlerinde çalışır.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    let alive = true;
    setLoading(true);
    setFailed(false);
    op<PageData>("championDetailPage", {
      champ: champId,
      tier,
      patch,
      region,
      role: LANES.find((l) => l.id === lane)?.role ?? null,
    })
      .then((d) => {
        if (!alive) return;
        setPatches(d.patches);
        setDetail(d.championDetail);
        setStatsItems(d.championStats.items);
        setBuildSel(0);
        setVsSel(-1);
        setSitSel(0);
        setKsSel(0);
        setPlayerSel(-1);
        setPlayerBuild(null);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [champId, tier, patch, region, lane]);

  const nf = lang === "tr" ? "tr-TR" : "en-US";
  const displayName = championDisplayName(champId);
  const shownPatch = detail?.patch ?? patches[0] ?? "";
  const patchLine = shownPatch
    ? `${L.patchWord} ${shownPatch} · ${tierOptionLabel(tier, L)} · ${regionOptionLabel(region, L)}`
    : "";

  // --- kapsam: lane filtresi rol istatistiğini belirler ---
  const roles = detail?.roles ?? [];
  const champGames = roles.reduce((sum, r) => sum + r.games, 0);
  const laneRole = LANES.find((l) => l.id === lane)?.role ?? null;
  const roleStat = laneRole
    ? roles.find((r) => r.role === laneRole) ?? null
    : roles[0] ?? null;
  const scopeGames = laneRole ? roleStat?.games ?? 0 : champGames;
  const scopeRoleLane: LaneId = roleStat ? laneOfRole(roleStat.role) : "mid";
  const scopeRoleLabel = laneLabel(scopeRoleLane, L);
  const band = roles[0] ? bandOf(scoreOf(roles[0])) : null;
  const hasData = !loading && !failed && detail !== null && scopeGames > 0;

  // op.gg deseni: payı %5'in ve 10 maçın altındaki roller segmentte gizlenir;
  // URL'den seçilirse yine açılır ama düşük-örnek notu gösterilir.
  const availableLanes = useMemo<LaneId[]>(
    () =>
      roles
        .filter((r) => r.games >= 10 && champGames > 0 && r.games / champGames >= MIN_ROLE_SHARE)
        .map((r) => laneOfRole(r.role)),
    [roles, champGames],
  );
  const lowSample = hasData && laneRole !== null && scopeGames < 50;

  const wrOf = (wins: number, games: number) => (games > 0 ? (wins / games) * 100 : 0);
  const pct = (games: number) => (scopeGames > 0 ? (games / scopeGames) * 100 : 0);

  // --- buildler: timeline'ın alım-SIRALI üçlüleri varsa onlar, yoksa final
  // slot üçlüleri → 4 etiketli satır ---
  const buildRows = useMemo(() => {
    const src = (detail?.buildOrders?.length ?? 0) > 0 ? detail!.buildOrders : detail?.builds ?? [];
    const bs = [...src].sort((a, b) => b.games - a.games);
    if (bs.length === 0) return [];
    const min = Math.max(10, bs[0].games * 0.2);
    const rows: { label: string; b: (typeof bs)[number] }[] = [
      { label: L.bMostPop, b: bs[0] },
    ];
    const used = new Set([0]);
    let hi = -1;
    let hiWr = -1;
    bs.forEach((b, i) => {
      if (i === 0 || b.games < min) return;
      const wr = b.wins / b.games;
      if (wr > hiWr) {
        hiWr = wr;
        hi = i;
      }
    });
    if (hi > 0) {
      rows.push({ label: L.bHighWr, b: bs[hi] });
      used.add(hi);
    }
    // Kalan etiketler sırayla: önce Alternatif, sonrası Meta dışı (Highest WR
    // adayı yoksa ikinci satır yanlışlıkla Off-meta olmasın).
    const rest = [L.bAlt, L.bOffMeta];
    for (let i = 1; i < bs.length && rows.length < 4; i++) {
      if (used.has(i)) continue;
      rows.push({ label: rest.shift() ?? L.bOffMeta, b: bs[i] });
      used.add(i);
    }
    return rows;
  }, [detail, L]);
  const selBuild = buildRows[Math.min(buildSel, Math.max(0, buildRows.length - 1))] ?? null;

  // --- item listeleri ---
  // Tam build: ucuz/başlangıç eşyaları final envanterde kalsa da build değildir
  // (fiyat item.json'dan; yüklenmediyse geçer — botlar 1100 dahil).
  const isBuildItem = (id: number) => {
    const g = itemInfo[id]?.gold;
    return g === undefined || g >= 1100;
  };
  const globalTopItems = (detail?.items ?? [])
    .filter((it) => isBuildItem(it.itemId))
    .slice(0, 6);
  const topItems = pb ? pb.items.filter((it) => isBuildItem(it.itemId)) : globalTopItems;
  const situational = useMemo(() => {
    const used = new Set<number>([
      ...(selBuild?.b.items ?? []),
      ...topItems.map((it) => it.itemId),
    ]);
    return (detail?.items ?? [])
      .filter((it) => !used.has(it.itemId) && isBuildItem(it.itemId))
      .slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, selBuild, topItems, itemInfo]);
  const sitCur = situational[Math.min(sitSel, Math.max(0, situational.length - 1))] ?? null;

  // Görünen item'ların adı/açıklaması/fiyatı (intro, copy build, situational
  // detayı, Early-items fiyat filtresi).
  useEffect(() => {
    const ids = new Set<number>();
    buildRows.forEach((r) => r.b.items.forEach((id) => ids.add(id)));
    (detail?.items ?? []).slice(0, 16).forEach((it) => ids.add(it.itemId));
    (detail?.starterItems ?? []).forEach((it) => ids.add(it.itemId));
    (detail?.itemTimings ?? []).slice(0, 20).forEach((it) => ids.add(it.itemId));
    (detail?.itemSlots ?? []).forEach((it) => ids.add(it.itemId));
    const missing = [...ids].filter((id) => !(id in itemInfo));
    if (missing.length === 0) return;
    let alive = true;
    Promise.all(missing.map((id) => getItemData(id, lang).then((d) => [id, d] as const))).then(
      (pairs) => {
        if (!alive) return;
        setItemInfo((prev) => {
          const next = { ...prev };
          for (const [id, d] of pairs) {
            next[id] = d
              ? { name: d.name, desc: d.plaintext || stripTags(d.description), gold: d.gold?.total ?? 0 }
              : { name: `#${id}`, desc: "", gold: 0 };
          }
          return next;
        });
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildRows, detail, lang]);
  const itemName = (id: number) => itemInfo[id]?.name ?? `#${id}`;

  // --- timeline türevleri: ability order + eşya zamanlamaları ---
  const SLOT_LETTER: Record<number, string> = { 1: "Q", 2: "W", 3: "E", 4: "R" };
  const timelineGames = detail?.timelineGames ?? 0;
  /** Seviye 1-18 için en çok basılan slot (0 = veri yok). */
  const skillWinners = useMemo(() => {
    const byLevel = new Map<number, Map<number, number>>();
    const src = pb?.skillLevels?.length ? pb.skillLevels : detail?.skillLevels ?? [];
    for (const s of src) {
      let m = byLevel.get(s.level);
      if (!m) {
        m = new Map();
        byLevel.set(s.level, m);
      }
      m.set(s.slot, (m.get(s.slot) ?? 0) + s.games);
    }
    // Sütun-bağımsız çoğunluk kural-dışı dizi üretebilir (ör. 6×Q) —
    // oyun kısıtlarıyla seç: temel yetenek ≤5 puan, R ≤3 ve yalnız 6. seviyeden
    // itibaren; tavana takılan slotun yerine o seviyenin sonraki popüleri gelir.
    const pts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    return Array.from({ length: 18 }, (_, i) => {
      const lvl = i + 1;
      const m = byLevel.get(lvl);
      if (!m) return 0;
      const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
      for (const [slot] of sorted) {
        if (pts[slot] >= (slot === 4 ? 3 : 5)) continue;
        if (slot === 4 && lvl < 6) continue;
        pts[slot]++;
        return slot;
      }
      return 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, pb]);
  // Maks sırası: oyuncu seçiliyken onun dizisinden (puan toplamı + ilk doluş).
  const maxOrder = useMemo(() => {
    if (pb?.skillLevels?.length) {
      const tot: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
      const first: Record<number, number> = { 1: 99, 2: 99, 3: 99 };
      skillWinners.forEach((slot, i) => {
        if (slot >= 1 && slot <= 3) {
          tot[slot]++;
          if (tot[slot] === 5) first[slot] = i;
        }
      });
      return [1, 2, 3]
        .sort((a, b) => (tot[b] - tot[a]) || (first[a] - first[b]))
        .map((s) => SLOT_LETTER[s]);
    }
    return (detail?.maxOrders?.[0]?.slots ?? []).map((s) => SLOT_LETTER[s] ?? "?");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, pb, skillWinners]);
  const showAbility = timelineGames >= 5 && skillWinners.some((s) => s > 0);

  const timingSec = useMemo(() => {
    const m = new Map<number, number>();
    for (const t of detail?.itemTimings ?? []) m.set(t.itemId, t.avgSec);
    return m;
  }, [detail]);
  const fmtAt = (sec: number) =>
    sec < 120 ? tpl(L.atSec, { n: Math.round(sec) }) : tpl(L.atMin, { n: Math.round(sec / 60) });

  /** Starter satırı: 90 sn içi alımlar; oyun başına ortalama adet kadar ikon.
   * Trinket'ler hariç — bedava totem "başlangıç eşyası" değil. */
  const TRINKETS = new Set([3340, 3363, 3364, 3330]);
  const starterRow = useMemo(() => {
    if (pb?.starters?.length) return pb.starters.filter((id) => !TRINKETS.has(id));
    const st = (detail?.starterItems ?? []).filter((it) => !TRINKETS.has(it.itemId)).slice(0, 4);
    if (st.length === 0 || timelineGames === 0) return [];
    const out: number[] = [];
    for (const it of st) {
      const ratio = it.games / timelineGames;
      if (ratio < 0.4) continue; // azınlık starter seçimi — modal sete girmez
      const copies = Math.min(3, Math.max(1, Math.round(ratio)));
      for (let i = 0; i < copies && out.length < 5; i++) out.push(it.itemId);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, timelineGames, pb]);
  const starterSec = useMemo(() => {
    const secs = (detail?.starterItems ?? [])
      .map((it) => timingSec.get(it.itemId))
      .filter((s): s is number => s !== undefined);
    return secs.length ? Math.min(...secs) : null;
  }, [detail, timingSec]);

  /** Early: 10 dk'dan önce tamamlanan, starter/çekirdek dışı ara eşyalar
   * (fiyat 300-1600 — botlar/komponentler; item.json fiyatından). */
  const earlyRow = useMemo(() => {
    const skip = new Set<number>([
      ...(detail?.starterItems ?? []).map((i) => i.itemId),
      ...(buildRows[0]?.b.items ?? []),
    ]);
    return (detail?.itemTimings ?? [])
      .filter((t) => {
        const gold = itemInfo[t.itemId]?.gold ?? 0;
        return !skip.has(t.itemId) && t.avgSec >= 90 && t.avgSec < 600 && gold >= 300 && gold <= 1600;
      })
      .slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, buildRows, itemInfo]);

  // --- rünler ---
  const ksOptions = (detail?.runes ?? []).filter((r) => r.games >= 3).slice(0, 5);
  const ksCur = ksOptions[Math.min(ksSel, Math.max(0, ksOptions.length - 1))] ?? null;
  const perksMap = useMemo(() => {
    const m = new Map<number, { g: number; w: number }>();
    for (const p of detail?.perks ?? []) m.set(p.perk, { g: p.games, w: p.wins });
    return m;
  }, [detail]);

  useEffect(() => {
    if (playerSel < 0) {
      setPlayerBuild(null);
      return;
    }
    const tp = detail?.topPlayers?.[playerSel];
    if (!tp) return;
    let alive = true;
    op<{ playerChampionBuild: NonNullable<typeof playerBuild> }>("playerChampionBuild", {
      p: tp.puuid,
      c: champId,
    })
      .then((d) => alive && setPlayerBuild(d.playerChampionBuild))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerSel, champId]);

  const primaryTree = useMemo(() => {
    if (!runeTrees) return null;
    if (pb?.runePage) return runeTrees.find((t) => t.id === pb.runePage!.primaryStyle) ?? null;
    if (!ksCur) return null;
    return runeTrees.find((t) => t.slots[0]?.runes.some((r) => r.id === ksCur.keystone)) ?? null;
  }, [runeTrees, ksCur, pb]);
  const secondaryTree = useMemo(() => {
    if (!runeTrees) return null;
    if (pb?.runePage) return runeTrees.find((t) => t.id === pb.runePage!.subStyle) ?? null;
    if (!ksCur) return null;
    return runeTrees.find((t) => t.id === ksCur.subStyle) ?? null;
  }, [runeTrees, ksCur, pb]);

  /** Ağaçta "seçili" rünler: primary'de keystone + satır başına en oynanan;
   * secondary'de keystone satırı hariç en oynanan 2 rün. */
  const chosenPerks = useMemo(() => {
    const chosen = new Set<number>();
    if (pb?.runePage) {
      pb.runePage.primary.forEach((id) => chosen.add(id));
      pb.runePage.secondary.forEach((id) => chosen.add(id));
      return chosen;
    }
    if (ksCur) chosen.add(ksCur.keystone);
    if (primaryTree) {
      for (const slot of primaryTree.slots.slice(1)) {
        let best: number | null = null;
        let bestG = 0;
        for (const rn of slot.runes) {
          const g = perksMap.get(rn.id)?.g ?? 0;
          if (g > bestG) {
            bestG = g;
            best = rn.id;
          }
        }
        if (best !== null && bestG > 0) chosen.add(best);
      }
    }
    if (secondaryTree) {
      const cands: { id: number; g: number }[] = [];
      for (const slot of secondaryTree.slots.slice(1)) {
        for (const rn of slot.runes) {
          const g = perksMap.get(rn.id)?.g ?? 0;
          if (g > 0) cands.push({ id: rn.id, g });
        }
      }
      cands.sort((a, b) => b.g - a.g);
      cands.slice(0, 2).forEach((c) => chosen.add(c.id));
    }
    return chosen;
  }, [ksCur, primaryTree, secondaryTree, perksMap, pb]);

  /** Ağaç renkleri (prototip: Domination #B0604F, Sorcery #8A5A9E ...). */
  const TREE_COLORS: Record<number, string> = {
    8000: "#9A7A4F",
    8100: "#B0604F",
    8200: "#8A5A9E",
    8300: "#4F8A83",
    8400: "#4E7A62",
  };

  // --- eşleşmeler ---
  const matchups = detail?.matchups ?? [];
  const sortedByWr = [...matchups].sort((a, b) => b.winrate - a.winrate);
  const good = sortedByWr.slice(0, 5);
  const bad = sortedByWr.length > 5 ? sortedByWr.slice(-5).reverse() : [];
  const goodSix = sortedByWr.slice(0, 6);
  const badSix = sortedByWr.length > 6 ? sortedByWr.slice(-6).reverse() : [];
  const vsList = [...matchups].sort((a, b) => b.games - a.games).slice(0, 3);
  const vsCur = vsSel >= 0 ? vsList[vsSel] : null;

  // --- spells ---
  const topSpells = (detail?.spells ?? []).filter((s) => s.games >= 3).slice(0, 1);
  const spellPair = pb
    ? { spell1: pb.spell1, spell2: pb.spell2, games: pb.games, wins: pb.wins }
    : topSpells[0] ?? null;

  // --- related champions: aynı rolün en yüksek skorlu diğerleri ---
  const related = useMemo(() => {
    if (!roleStat) return [];
    const min = minGames(statsItems.reduce((s, it) => s + it.games, 0));
    return statsItems
      .filter((s) => s.role === roleStat.role && s.champion !== champId && s.games >= Math.max(5, min))
      .map((s) => ({ s, score: scoreOf(s) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }, [statsItems, roleStat, champId]);

  // --- veri-tabanlı ipuçları (✦ Champion tips) ---
  const tips = useMemo(() => {
    const out: string[] = [];
    if (roles[0] && roles[0].games >= 10) {
      out.push(
        tpl(L.tipRole, {
          role: laneLabel(laneOfRole(roles[0].role), L),
          wr: fmt1(roles[0].winrate),
          games: roles[0].games.toLocaleString(nf),
        }),
      );
    }
    if (good[0]) {
      out.push(
        tpl(L.tipPick, {
          opp: championDisplayName(good[0].opponent),
          wr: fmt1(good[0].winrate),
          games: good[0].games.toLocaleString(nf),
        }),
      );
    }
    if (bad[0]) {
      out.push(
        tpl(L.tipAvoid, {
          opp: championDisplayName(bad[0].opponent),
          wr: fmt1(bad[0].winrate),
          games: bad[0].games.toLocaleString(nf),
        }),
      );
    }
    return out;
  }, [roles, good, bad, L, nf]);

  // --- intro paragrafı ---
  const intro = useMemo(() => {
    if (!roleStat || !selBuild || !ksCur || !band) return "";
    return tpl(L.champIntro, {
      name: displayName,
      role: scopeRoleLabel,
      wr: fmt1(roleStat.winrate),
      pick: fmt1(roleStat.pickrate),
      tier: tierOptionLabel(tier, L),
      band,
      games: scopeGames.toLocaleString(nf),
      patch: shownPatch,
      items: selBuild.b.items.map(itemName).join(", "),
      keystone: keystoneName(ksCur.keystone),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleStat, selBuild, ksCur, band, L, tier, scopeGames, shownPatch, itemInfo, nf]);

  const copyBuild = () => {
    if (!selBuild) return;
    const text = tpl(L.buildCopied, {
      name: `${displayName} ${scopeRoleLabel}`,
      spells: spellPair ? `${spellName(spellPair.spell1)} + ${spellName(spellPair.spell2)}` : "—",
      keystone: ksCur ? `${keystoneName(ksCur.keystone)} / ${runeStyleName(ksCur.subStyle)}` : "—",
      items: selBuild.b.items.map(itemName).join(" → "),
    });
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // --- rün ağacı hücresi ---
  function RuneCell({
    rune,
    keystoneRow,
    color,
    withStats,
  }: {
    rune: { id: number; name: string; icon: string };
    keystoneRow: boolean;
    color: string;
    withStats: boolean;
  }) {
    const stat = perksMap.get(rune.id);
    const on = chosenPerks.has(rune.id);
    const sz = keystoneRow ? 42 : 32;
    const wr = stat ? wrOf(stat.w, stat.g) : 0;
    const circle = (
      <div
        {...textTipProps(rune.name)}
        className={on ? undefined : "rune-dim"}
        style={{
          width: sz,
          height: sz,
          borderRadius: "50%",
          background: `var(--t06) url('${runeAssetUrl(rune.icon)}') center/cover no-repeat`,
          border: on ? `2px solid ${color}` : "1px solid var(--t08)",
          opacity: withStats ? 1 : on ? 1 : 0.35,
          filter: on ? "none" : "grayscale(1)",
        }}
      />
    );
    if (!withStats) return circle;
    return (
      <div
        className="rune-stat-cell"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
          width: 64,
          opacity: on ? 1 : 0.55,
        }}
      >
        {circle}
        <div
          style={{
            fontSize: 11,
            fontWeight: on ? 800 : 600,
            color: stat ? wrColor(wr) : "var(--faint2)",
            lineHeight: 1.1,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {stat ? `${fmt1(wr)}%` : "—"}
        </div>
        <div
          style={{
            fontSize: 10.5,
            fontWeight: on ? 800 : 600,
            color: "var(--sub)",
            lineHeight: 1.1,
            marginTop: -2,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {stat ? `${fmt1(pct(stat.g))}%` : ""}
        </div>
        <div
          style={{
            fontSize: 9.5,
            color: "var(--faint2)",
            lineHeight: 1.1,
            marginTop: -2,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {stat ? stat.g.toLocaleString(nf) : ""}
        </div>
      </div>
    );
  }

  function RuneTreeView({
    tree,
    withStats,
  }: {
    tree: RuneStyleTree;
    withStats: boolean;
  }) {
    const color = TREE_COLORS[tree.id] ?? "var(--sub)";
    return (
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 9,
            fontWeight: 800,
            fontSize: 14.5,
            color,
          }}
        >
          <div
            style={{
              width: 22,
              height: 22,
              background: `url('${runeAssetUrl(tree.icon)}') center/contain no-repeat`,
            }}
          />
          {tree.name}
        </div>
        <div
          style={{
            marginTop: withStats ? 8 : 6,
            display: "flex",
            flexDirection: "column",
            gap: withStats ? 16 : 14,
          }}
        >
          {tree.slots.map((slot, ri) => (
            <div
              key={ri}
              style={{
                display: "flex",
                justifyContent: "center",
                gap: withStats ? "clamp(6px,6%,18px)" : "clamp(8px,8%,20px)",
                alignItems: withStats ? "flex-start" : "center",
              }}
            >
              {slot.runes.map((rn) => (
                <RuneCell key={rn.id} rune={rn} keystoneRow={ri === 0} color={color} withStats={withStats} />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- item ikonu (zengin tooltip'li) ---
  const itemBox = (id: number, size: number, radius: number) => (
    <div
      key={id}
      {...itemTipProps(id, lang)}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        border: "1px solid var(--t08)",
        background: `var(--t07) url('${itemIcon(id)}') center/cover no-repeat`,
        flex: "none",
      }}
    />
  );

  const accentText = "var(--accent-text)";

  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <DropCloser show={openDrop !== null} onClose={() => setOpenDrop(null)} />

      {/* back link (yeni tasarım: üstte yalnızca bu var) */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
        <Link
          href="/lol/champions"
          className="hover-accent-pill"
          style={{
            display: "inline-flex",
            fontSize: 13,
            fontWeight: 700,
            color: "var(--faint)",
            cursor: "pointer",
            padding: "4px 8px",
            borderRadius: 8,
            marginLeft: -8,
            textDecoration: "none",
          }}
        >
          {L.backToChamps}
        </Link>
      </div>

      {/* header */}
      <div style={{ display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
        <div
          style={{
            width: 84,
            height: 84,
            borderRadius: 26,
            background: `${nameColor(champId)} url('${championIcon(champId)}') center/cover`,
            flex: "none",
          }}
        />
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1 className="serif" style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}>
              {headingSuffix ? `${displayName} ${headingSuffix}` : displayName}
            </h1>
            {band && (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  padding: "4px 11px",
                  borderRadius: 999,
                  background: BAND_BG[band],
                  color: "#FBF9F4",
                }}
              >
                {band} tier
              </span>
            )}
            {roleStat && (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "4px 11px",
                  borderRadius: 999,
                  background: "var(--t07)",
                  color: "var(--sub)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <LaneIcon lane={scopeRoleLane} size={11} />
                {scopeRoleLabel}
              </span>
            )}
          </div>
          <div style={{ marginTop: 6, fontSize: 13.5, color: "var(--mut)" }}>
            {patchLine}
            {hasData && ` · ${scopeGames.toLocaleString(nf)} ${L.gamesAnalyzed}`}
          </div>
          <div style={{ marginTop: 9, display: "flex", gap: 5 }}>
            {["P", "Q", "W", "E", "R"].map((k, ki) => (
              <div
                key={k}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 8,
                  background: ki === 0 ? "var(--t07)" : "#5F7E8C",
                  color: ki === 0 ? "var(--sub)" : "#FBF9F4",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 11,
                }}
              >
                {k}
              </div>
            ))}
          </div>
        </div>
        {roleStat && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 26 }}>
            {[
              { label: L.winrate, val: `${fmt1(roleStat.winrate)}%`, color: wrColor(roleStat.winrate) },
              { label: L.pickrate, val: `${fmt1(roleStat.pickrate)}%`, color: "var(--sub)" },
              { label: L.banrate, val: `${fmt1(roleStat.banrate)}%`, color: "var(--sub)" },
              { label: L.hMatches, val: scopeGames.toLocaleString(nf), color: "var(--sub)" },
            ].map((s) => (
              <div key={s.label} style={{ textAlign: "right" }}>
                <div style={{ fontWeight: 700, fontSize: 20, color: s.color, fontVariantNumeric: "tabular-nums" }}>
                  {s.val}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 1 }}>{s.label}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* intro */}
      {hasData && intro && (
        <div style={{ marginTop: 14, fontSize: 13.5, lineHeight: 1.6, color: "var(--mut)", maxWidth: 780 }}>
          {intro}
        </div>
      )}

      {/* ✦ champion tips (veri tabanlı) */}
      {hasData && tips.length > 0 && (
        <div
          style={{
            marginTop: 16,
            background: "var(--coach-bg)",
            border: "1px solid rgba(188,90,60,.22)",
            borderRadius: 14,
            padding: "15px 18px",
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: ".05em",
              textTransform: "uppercase",
              color: "#A84F33",
            }}
          >
            ✦ {L.champTipsLabel}
          </div>
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
            {tips.map((tp, i) => (
              <div key={i} style={{ fontSize: 13, lineHeight: 1.55, color: "var(--sub)" }}>
                {tp}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* filtre barı: lane segmented + dropdown'lar — tabların hemen üstünde */}
      <div style={{ marginTop: 20, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <LaneTabs current={lane} onPick={setLane} L={L} available={availableLanes} />
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Dropdown
            small
            label={regionOptionLabel(region, L)}
            items={REGION_OPTIONS.map((r) => ({ value: r, label: regionOptionLabel(r, L) }))}
            current={region}
            open={openDrop === "region"}
            onToggle={() => setOpenDrop(openDrop === "region" ? null : "region")}
            onPick={(v) => {
              setRegion(v);
              setOpenDrop(null);
            }}
          />
          <Dropdown
            small
            label={tierOptionLabel(tier, L)}
            items={TIER_OPTIONS.map((t) => ({ value: t, label: tierOptionLabel(t, L) }))}
            current={tier}
            open={openDrop === "tier"}
            onToggle={() => setOpenDrop(openDrop === "tier" ? null : "tier")}
            onPick={(v) => {
              setTier(v);
              setOpenDrop(null);
            }}
          />
          <Dropdown
            small
            label={shownPatch ? `${L.patchWord} ${patch ?? shownPatch}` : "…"}
            items={patches.map((p) => ({ value: p, label: `${L.patchWord} ${p}` }))}
            current={patch ?? patches[0] ?? ""}
            open={openDrop === "patch"}
            onToggle={() => setOpenDrop(openDrop === "patch" ? null : "patch")}
            onPick={(v) => {
              setPatch(v);
              setOpenDrop(null);
            }}
          />
        </div>
      </div>

      {/* Build / Counters sekmeleri */}
      <div style={{ marginTop: 14, display: "flex", gap: 2, borderBottom: "1px solid var(--t08)" }}>
        {(
          [
            ["build", L.champTabBuild],
            ["counters", L.tabCounters],
          ] as const
        ).map(([id, label]) => (
          <div
            key={id}
            onClick={() => setChampTab(id)}
            style={{
              padding: "9px 16px 11px",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
              color: champTab === id ? accentText : "var(--faint)",
              borderBottom: `2px solid ${champTab === id ? "#BC5A3C" : "transparent"}`,
              marginBottom: -1,
            }}
          >
            {label}
          </div>
        ))}
      </div>

      {loading && (
        <div style={{ marginTop: 20, display: "grid", gap: 16 }}>
          {[420, 160, 220].map((h, i) => (
            <div
              key={i}
              style={{ height: h, borderRadius: 18, background: "var(--t05)", animation: "rlcskel 1.4s infinite" }}
            />
          ))}
        </div>
      )}

      {!loading && !hasData && (
        <div style={{ marginTop: 20 }}>
          <EmptyState emoji="🔭" title={L.emptyChampTitle} body={L.emptyChampBody} />
        </div>
      )}

      {/* op.gg paritesi: rol var ama örneklem küçük — dürüst uyarı, sayfa yine çalışır */}
      {lowSample && (
        <div
          style={{
            marginTop: 16,
            padding: "10px 14px",
            borderRadius: 11,
            background: "var(--t04)",
            border: "1px solid var(--t08)",
            fontSize: 13,
            color: "var(--mut)",
          }}
        >
          {L.lowSampleNote}
        </div>
      )}

      {/* ================= BUILD SEKMESİ ================= */}
      {hasData && champTab === "build" && (
        <>
          {/* build workbench kartı */}
          <div style={{ marginTop: 20, ...CARD, borderRadius: 18, overflow: "hidden" }}>
            {/* iç sekmeler: Builds / Runes */}
            <div style={{ display: "flex", background: "var(--t04)", borderBottom: "1px solid var(--t08)" }}>
              {(
                [
                  ["builds", L.bwBuildsTab],
                  ["runes", L.bwRunesTab],
                ] as const
              ).map(([id, label]) => (
                <div
                  key={id}
                  onClick={() => setBwTab(id)}
                  style={{
                    padding: "13px 24px",
                    fontSize: 13.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    color: bwTab === id ? accentText : "var(--faint)",
                    background: bwTab === id ? "var(--card)" : "transparent",
                    borderRight: "1px solid var(--t08)",
                    borderBottom: `2px solid ${bwTab === id ? "#BC5A3C" : "transparent"}`,
                    marginBottom: -1,
                  }}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* header strip */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                padding: "14px 22px",
                borderBottom: "1px solid var(--t08)",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: "50%",
                    background: `${nameColor(champId)} url('${championIcon(champId)}') center/cover`,
                    border: "2px solid #9A7A4F",
                  }}
                />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".03em" }}>
                    {displayName.toUpperCase()} {L.buildWord}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
                    {scopeRoleLabel} · {L.patchWord} {shownPatch}
                  </div>
                </div>
              </div>
              <div style={{ width: 1, height: 34, background: "var(--t08)" }} />
              {selBuild && (
                <div>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      textTransform: "uppercase",
                      color: "#A84F33",
                    }}
                  >
                    {selBuild.label}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--mut)" }}>
                    {tpl(L.bwSelLine, {
                      wr: fmt1(wrOf(selBuild.b.wins, selBuild.b.games)),
                      games: selBuild.b.games.toLocaleString(nf),
                    })}
                  </div>
                </div>
              )}
              <div
                onClick={copyBuild}
                style={{
                  marginLeft: "auto",
                  padding: "9px 18px",
                  borderRadius: 10,
                  background: copied ? "#4E7A62" : "#BC5A3C",
                  color: "#FBF9F4",
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                {copied ? L.copiedL : L.copyBuildL}
              </div>
            </div>

            {/* ---- Builds görünümü: 3 kolon ---- */}
            {bwTab === "builds" && (
              <div style={{ display: "grid", gridTemplateColumns: "236px minmax(0,1fr) 270px" }}>
                {/* sol ray */}
                <div
                  style={{
                    borderRight: "1px solid var(--t08)",
                    padding: "18px 15px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 22,
                    background: "var(--t03)",
                  }}
                >
                  {/* önerilen buildler */}
                  <div>
                    <div style={SECTION_LABEL}>{L.recBuilds}</div>
                    <div style={COL_HEAD}>
                      <span>{L.buildH}</span>
                      <span>WR</span>
                    </div>
                    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                      {buildRows.length === 0 && (
                        <div style={{ padding: "0 9px", fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                      )}
                      {buildRows.map((bv, vi) => {
                        const wr = wrOf(bv.b.wins, bv.b.games);
                        const sel = vi === buildSel;
                        return (
                          <div
                            key={vi}
                            onClick={() => setBuildSel(vi)}
                            className="hover-accent-border"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "7px 9px",
                              borderRadius: 10,
                              background: sel ? "rgba(188,90,60,.07)" : "transparent",
                              border: `1px solid ${sel ? "rgba(188,90,60,.35)" : "var(--t08)"}`,
                              cursor: "pointer",
                            }}
                          >
                            <div style={{ display: "flex", gap: 3 }}>
                              {bv.b.items.map((id) => (
                                <div
                                  key={id}
                                  {...itemTipProps(id, lang)}
                                  style={{
                                    width: 22,
                                    height: 22,
                                    borderRadius: 6,
                                    border: "1px solid var(--t08)",
                                    background: `var(--t07) url('${itemIcon(id)}') center/cover no-repeat`,
                                  }}
                                />
                              ))}
                            </div>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: sel ? 800 : 700,
                                flex: 1,
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {bv.label}
                            </span>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 800,
                                color:
                                  roleStat && wr >= roleStat.winrate + 1 ? "var(--win)" : "var(--sub)",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {fmt1(wr)}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* top players */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <div style={SECTION_LABEL}>{L.topPlayersT}</div>
                      {/* Tam liste ayrı bir SEO yüzeyi: /lol/leaderboard/champions/<ad> */}
                      <a
                        href={localePath(lang, `/lol/leaderboard/champions/${champId}`)}
                        style={{ fontSize: 10, fontWeight: 800, color: "#A84F33", textDecoration: "none" }}
                      >
                        {L.allCaps}
                      </a>
                    </div>
                    <div style={COL_HEAD}>
                      <span>{L.playerNameH}</span>
                      <span>WR</span>
                    </div>
                    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 2 }}>
                      {(detail?.topPlayers ?? []).length === 0 && (
                        <div style={{ padding: "0 9px", fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                      )}
                      {(detail?.topPlayers ?? []).map((tp2, tpi) => (
                        <div
                          key={tp2.puuid}
                          onClick={() => setPlayerSel(playerSel === tpi ? -1 : tpi)}
                          className="hover-accent-border"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 9,
                            padding: "6px 9px",
                            borderRadius: 10,
                            cursor: "pointer",
                            background: playerSel === tpi ? "rgba(188,90,60,.07)" : "transparent",
                            border: `1px solid ${playerSel === tpi ? "rgba(188,90,60,.35)" : "transparent"}`,
                          }}
                        >
                          <div
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: "50%",
                              background: nameColor(tp2.gameName),
                              color: "#FBF9F4",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontWeight: 800,
                              fontSize: 11,
                              flex: "none",
                            }}
                          >
                            {tp2.gameName.charAt(0).toUpperCase()}
                          </div>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              flex: 1,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {tp2.gameName}{" "}
                            {tp2.tier && (
                              <span style={{ fontWeight: 600, color: "var(--faint2)", fontSize: 10.5 }}>
                                {tierLabel(tp2.tier)}
                              </span>
                            )}
                          </span>
                          <span
                            style={{ fontSize: 12, fontWeight: 800, color: "var(--win)", fontVariantNumeric: "tabular-nums" }}
                          >
                            {fmt1(tp2.winrate)}%
                          </span>
                          <Link
                            href={`/lol/${tp2.region}/${riotIdToSlug({ name: tp2.gameName, tag: tp2.tagLine })}`}
                            onClick={(e) => e.stopPropagation()}
                            title={tp2.gameName}
                            style={{ fontSize: 11, color: "var(--faint)", textDecoration: "none", flex: "none" }}
                          >
                            ↗
                          </Link>
                        </div>
                      ))}
                    </div>
                    <Link
                      href="/"
                      className="hover-accent-chip"
                      style={{
                        marginTop: 8,
                        padding: "0 9px",
                        fontSize: 12,
                        fontWeight: 800,
                        color: "#A84F33",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        textDecoration: "none",
                      }}
                    >
                      ⌕ {L.searchSummonerL}
                    </Link>
                  </div>

                  {/* matchup specific */}
                  <div>
                    <div style={SECTION_LABEL}>{L.matchupSpec}</div>
                    <div style={{ ...COL_HEAD, display: "flex" }}>
                      <span>{L.vsChamp}</span>
                      <span>WR</span>
                    </div>
                    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 2 }}>
                      {vsList.length === 0 && (
                        <div style={{ padding: "0 9px", fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                      )}
                      {vsList.map((vs, vi) => {
                        const sel = vi === vsSel;
                        return (
                          <div
                            key={vs.opponent}
                            onClick={() => setVsSel(sel ? -1 : vi)}
                            className="hover-accent-border"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 9,
                              padding: "6px 9px",
                              borderRadius: 10,
                              background: sel ? "rgba(188,90,60,.07)" : "transparent",
                              border: `1px solid ${sel ? "rgba(188,90,60,.35)" : "var(--t08)"}`,
                              cursor: "pointer",
                            }}
                          >
                            <div
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: "50%",
                                background: `${nameColor(vs.opponent)} url('${championIcon(vs.opponent)}') center/cover`,
                                flex: "none",
                              }}
                            />
                            <span style={{ fontSize: 12.5, fontWeight: 700, flex: 1 }}>
                              {championDisplayName(vs.opponent)}
                            </span>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 800,
                                color: vs.winrate >= 50 ? "var(--win)" : "var(--loss)",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {fmt1(vs.winrate)}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <Link
                      href="/lol/champions"
                      className="hover-accent-chip"
                      style={{
                        marginTop: 8,
                        padding: "0 9px",
                        fontSize: 12,
                        fontWeight: 800,
                        color: "#A84F33",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        textDecoration: "none",
                      }}
                    >
                      ⌕ {L.searchChampionL}
                    </Link>
                  </div>
                </div>

                {/* orta: rün ağaçları */}
                <div style={{ padding: "20px 24px", minWidth: 0 }}>
                  {pb && detail?.topPlayers?.[playerSel] && (
                    <div
                      style={{
                        marginBottom: 16,
                        padding: "9px 13px",
                        borderRadius: 11,
                        background: "rgba(188,90,60,.09)",
                        border: "1px solid rgba(188,90,60,.28)",
                        fontSize: 12.5,
                        fontWeight: 800,
                        color: "#A84F33",
                        letterSpacing: ".02em",
                      }}
                    >
                      {tpl(L.playerBuildBanner, {
                        name: detail.topPlayers[playerSel].gameName.toUpperCase(),
                        wr: fmt1(wrOf(pb.wins, pb.games)),
                        games: pb.games.toLocaleString(nf),
                      })}
                    </div>
                  )}
                  {vsCur && (
                    <div
                      style={{
                        marginBottom: 16,
                        padding: "9px 13px",
                        borderRadius: 11,
                        background: "rgba(188,90,60,.09)",
                        border: "1px solid rgba(188,90,60,.28)",
                        fontSize: 12.5,
                        fontWeight: 800,
                        color: "#A84F33",
                        letterSpacing: ".02em",
                      }}
                    >
                      {tpl(L.vsBanner, {
                        name: championDisplayName(vsCur.opponent).toUpperCase(),
                        wr: fmt1(vsCur.winrate),
                        games: vsCur.games.toLocaleString(nf),
                      })}
                    </div>
                  )}
                  <div style={SECTION_LABEL}>{L.runes}</div>
                  {primaryTree || secondaryTree ? (
                    <div
                      style={{
                        marginTop: 16,
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))",
                        gap: "clamp(12px,3%,30px)",
                      }}
                    >
                      {primaryTree && <RuneTreeView tree={primaryTree} withStats={false} />}
                      {secondaryTree && secondaryTree.id !== primaryTree?.id && (
                        <RuneTreeView tree={secondaryTree} withStats={false} />
                      )}
                    </div>
                  ) : (
                    <div style={{ marginTop: 14, fontSize: 13, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                  )}

                  {/* ability order matrisi (timeline'dan) */}
                  {showAbility && (
                    <div style={{ marginTop: 24, paddingTop: 18, borderTop: "1px solid var(--t06)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <div style={SECTION_LABEL}>{L.abilityOrder}</div>
                        {maxOrder.length >= 3 && (
                          <>
                            <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--faint2)" }}>
                              {L.maxL}
                            </span>
                            {maxOrder.map((k, mi) => (
                              <div key={mi} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span
                                  style={{
                                    fontSize: 12.5,
                                    fontWeight: 800,
                                    color: ["#5F7E8C", "#4F8A83", "#4E7A62"][mi] ?? "var(--sub)",
                                  }}
                                >
                                  {k}
                                </span>
                                {mi < maxOrder.length - 1 && (
                                  <span style={{ color: "var(--faint3)", fontSize: 11 }}>→</span>
                                )}
                              </div>
                            ))}
                          </>
                        )}
                      </div>
                      <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ width: 24, flex: "none" }} />
                        <div style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(18,1fr)", gap: 3 }}>
                          {Array.from({ length: 18 }, (_, i) => (
                            <div
                              key={i}
                              style={{ textAlign: "center", fontSize: 9.5, fontWeight: 700, color: "var(--faint2)" }}
                            >
                              {i + 1}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div style={{ marginTop: 5, display: "flex", flexDirection: "column", gap: 4 }}>
                        {[1, 2, 3, 4].map((slot) => {
                          const k = SLOT_LETTER[slot];
                          const kbg = slot === 4 ? "#BC5A3C" : "#5F7E8C";
                          return (
                            <div key={slot} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <div
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: 7,
                                  background: kbg,
                                  color: "#FBF9F4",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 800,
                                  fontSize: 11.5,
                                  flex: "none",
                                }}
                              >
                                {k}
                              </div>
                              <div style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(18,1fr)", gap: 3 }}>
                                {skillWinners.map((w, ci) => {
                                  const on = w === slot;
                                  return (
                                    <div
                                      key={ci}
                                      style={{
                                        aspectRatio: "1",
                                        borderRadius: 5,
                                        background: on ? kbg : "var(--t05)",
                                        color: "#FBF9F4",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        fontSize: 9.5,
                                        fontWeight: 800,
                                      }}
                                    >
                                      {on ? k : ""}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* sağ ray */}
                <div
                  style={{
                    borderLeft: "1px solid var(--t08)",
                    padding: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 20,
                  }}
                >
                  {/* sihirdar büyüleri */}
                  <div>
                    <div style={SECTION_LABEL}>{L.spellsLabel}</div>
                    <div style={{ marginTop: 10, display: "flex", gap: 7 }}>
                      {spellPair ? (
                        [spellPair.spell1, spellPair.spell2].map((id, k) => {
                          const icon = spellIcon(id);
                          return icon ? (
                            <div
                              key={k}
                              {...textTipProps(spellName(id))}
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 9,
                                border: "1px solid var(--t08)",
                                background: `var(--t07) url('${icon}') center/cover no-repeat`,
                              }}
                            />
                          ) : (
                            <span key={k} style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)" }}>
                              #{id}
                            </span>
                          );
                        })
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</span>
                      )}
                    </div>
                  </div>

                  {/* eşyalar: starter/early/core/full — süreler timeline'dan */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <div style={SECTION_LABEL}>{L.itemsT}</div>
                      {timelineGames > 0 && (
                        <span style={{ fontSize: 10, fontWeight: 700, color: "var(--faint2)" }}>
                          {L.timeTargetL}
                        </span>
                      )}
                    </div>
                    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 14 }}>
                      {starterRow.length > 0 && (
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                            <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--mut)" }}>{L.stStarter}</span>
                            {starterSec !== null && (
                              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)", fontVariantNumeric: "tabular-nums" }}>
                                {fmtAt(starterSec)}
                              </span>
                            )}
                          </div>
                          <div style={{ marginTop: 6, display: "flex", gap: 5, flexWrap: "wrap" }}>
                            {starterRow.map((id, i) => (
                              <div key={`${id}-${i}`}>{itemBox(id, 34, 9)}</div>
                            ))}
                          </div>
                        </div>
                      )}
                      {earlyRow.length > 0 && (
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                            <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--mut)" }}>{L.stEarly}</span>
                            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)", fontVariantNumeric: "tabular-nums" }}>
                              {fmtAt(earlyRow.reduce((s, t) => s + t.avgSec, 0) / earlyRow.length)}
                            </span>
                          </div>
                          <div style={{ marginTop: 6, display: "flex", gap: 5, flexWrap: "wrap" }}>
                            {earlyRow.map((t) => itemBox(t.itemId, 34, 9))}
                          </div>
                        </div>
                      )}
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--mut)" }}>{L.stCore}</span>
                          {selBuild &&
                            (() => {
                              const secs = selBuild.b.items
                                .map((id) => timingSec.get(id))
                                .filter((s): s is number => s !== undefined);
                              return secs.length > 0 ? (
                                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)", fontVariantNumeric: "tabular-nums" }}>
                                  {fmtAt(Math.max(...secs))}
                                </span>
                              ) : null;
                            })()}
                        </div>
                        <div style={{ marginTop: 6, display: "flex", gap: 5, flexWrap: "wrap" }}>
                          {selBuild ? (
                            selBuild.b.items.map((id) => itemBox(id, 34, 9))
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--mut)" }}>{L.stFull}</div>
                        <div style={{ marginTop: 6, display: "flex", gap: 5, flexWrap: "wrap" }}>
                          {topItems.length > 0 ? (
                            topItems.map((it) => itemBox(it.itemId, 34, 9))
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* duruma göre eşyalar */}
                  <div>
                    <div style={SECTION_LABEL}>{L.situationalT}</div>
                    <div style={{ marginTop: 10, display: "flex", gap: 5 }}>
                      {situational.length === 0 && (
                        <span style={{ fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</span>
                      )}
                      {situational.map((si, i) => (
                        <div
                          key={si.itemId}
                          onClick={() => setSitSel(i)}
                          style={{
                            paddingBottom: 6,
                            borderBottom: `2px solid ${i === sitSel ? "#BC5A3C" : "transparent"}`,
                            cursor: "pointer",
                          }}
                        >
                          <div
                            {...itemTipProps(si.itemId, lang)}
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 9,
                              border: "1px solid var(--t08)",
                              background: `var(--t07) url('${itemIcon(si.itemId)}') center/cover no-repeat`,
                              opacity: i === sitSel ? 1 : 0.55,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    {sitCur && (
                      <div style={{ marginTop: 11 }}>
                        <div style={{ fontSize: 14, fontWeight: 800 }}>{itemName(sitCur.itemId)}</div>
                        <div style={{ marginTop: 3, fontSize: 11.5, color: "var(--faint)" }}>
                          <span style={{ fontWeight: 800, color: "#A84F33" }}>
                            {fmt1(wrOf(sitCur.wins, sitCur.games))}% WR
                          </span>{" "}
                          · {fmt1(pct(sitCur.games))}% · {sitCur.games.toLocaleString(nf)} {L.hGames2}
                        </div>
                        {itemInfo[sitCur.itemId]?.desc && (
                          <div style={{ marginTop: 7, fontSize: 12.5, lineHeight: 1.6, color: "var(--sub)" }}>
                            {itemInfo[sitCur.itemId].desc}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ---- Runes görünümü: 2 kolon ---- */}
            {bwTab === "runes" && (
              <div style={{ display: "grid", gridTemplateColumns: "236px 1fr" }}>
                {/* sol: keystone seçenekleri */}
                <div style={{ borderRight: "1px solid var(--t08)", padding: "18px 15px", background: "var(--t03)" }}>
                  <div style={SECTION_LABEL}>{L.ksOptionsT}</div>
                  <div
                    style={{
                      marginTop: 9,
                      display: "grid",
                      gridTemplateColumns: "1fr 52px 52px",
                      fontSize: 10,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      textTransform: "uppercase",
                      color: "var(--faint2)",
                      padding: "0 9px",
                    }}
                  >
                    <span>{L.keystoneH}</span>
                    <span style={{ textAlign: "right" }}>WR</span>
                    <span style={{ textAlign: "right" }}>PR</span>
                  </div>
                  <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                    {ksOptions.length === 0 && (
                      <div style={{ padding: "0 9px", fontSize: 12, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                    )}
                    {ksOptions.map((ks, ki) => {
                      const wr = wrOf(ks.wins, ks.games);
                      const kIcon = perkIconFromTrees(runeTrees, ks.keystone);
                      const sIcon = runeStyleIcon(ks.subStyle);
                      const sel = ki === ksSel;
                      return (
                        <div
                          key={`${ks.keystone}-${ks.subStyle}`}
                          onClick={() => setKsSel(ki)}
                          className="hover-accent-border"
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 52px 52px",
                            alignItems: "center",
                            padding: "6px 9px",
                            borderRadius: 10,
                            background: sel ? "rgba(188,90,60,.07)" : "transparent",
                            border: `1px solid ${sel ? "rgba(188,90,60,.35)" : "transparent"}`,
                            cursor: "pointer",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <div
                              {...textTipProps(keystoneName(ks.keystone))}
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: "50%",
                                background: kIcon
                                  ? `var(--t06) url('${kIcon}') center/cover no-repeat`
                                  : "var(--t06)",
                              }}
                            />
                            <div
                              {...textTipProps(runeStyleName(ks.subStyle))}
                              style={{
                                width: 16,
                                height: 16,
                                background: sIcon ? `url('${sIcon}') center/contain no-repeat` : "var(--t06)",
                              }}
                            />
                          </div>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 800,
                              color: wr >= 51 ? "var(--win)" : "var(--sub)",
                              textAlign: "right",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {fmt1(wr)}%
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: "var(--sub)",
                              textAlign: "right",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {fmt1(pct(ks.games))}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* sağ: seçili sayfanın ağaçları + rün-başına istatistik */}
                <div style={{ padding: "20px 26px", minWidth: 0 }}>
                  {ksCur && (
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ display: "flex", alignItems: "center" }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: "50%",
                            background: (() => {
                              const icon = perkIconFromTrees(runeTrees, ksCur.keystone);
                              return icon ? `var(--t06) url('${icon}') center/cover no-repeat` : "var(--t06)";
                            })(),
                            border: "2px solid #B0604F",
                          }}
                        />
                        <div
                          style={{
                            width: 18,
                            height: 18,
                            background: (() => {
                              const icon = runeStyleIcon(ksCur.subStyle);
                              return icon ? `url('${icon}') center/contain no-repeat` : "var(--t06)";
                            })(),
                            marginLeft: -6,
                          }}
                        />
                      </div>
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: ".04em", color: "var(--ink)" }}>
                          {(primaryTree?.name ?? "").toUpperCase()} / {(secondaryTree?.name ?? runeStyleName(ksCur.subStyle)).toUpperCase()}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--mut)" }}>
                          {tpl(L.rnHeaderLine, {
                            wr: fmt1(wrOf(ksCur.wins, ksCur.games)),
                            pr: fmt1(pct(ksCur.games)),
                            games: ksCur.games.toLocaleString(nf),
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                  {ksCur && (
                    <div
                      style={{
                        marginTop: 14,
                        padding: "12px 15px",
                        borderRadius: 11,
                        background: "var(--coach-bg)",
                        fontSize: 13,
                        lineHeight: 1.6,
                        color: "var(--sub)",
                      }}
                    >
                      {tpl(L.rnProse, {
                        patch: shownPatch,
                        keystone: keystoneName(ksCur.keystone),
                        name: displayName,
                        role: scopeRoleLabel,
                        wr: fmt1(wrOf(ksCur.wins, ksCur.games)),
                        primary: namesOfChosen(primaryTree, chosenPerks, ksCur.keystone),
                        secondary: namesOfChosen(secondaryTree, chosenPerks, -1),
                      })}
                    </div>
                  )}
                  {(primaryTree || secondaryTree) && (
                    <div
                      style={{
                        marginTop: 20,
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))",
                        gap: "clamp(14px,3.5%,34px)",
                      }}
                    >
                      {primaryTree && <RuneTreeView tree={primaryTree} withStats />}
                      {secondaryTree && secondaryTree.id !== primaryTree?.id && (
                        <RuneTreeView tree={secondaryTree} withStats />
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* koç notu + özet kartı */}
          <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 16, alignItems: "start" }}>
            <div
              style={{
                background: "var(--coach-bg)",
                border: "1px solid rgba(188,90,60,.22)",
                borderRadius: 14,
                padding: "15px 18px",
                fontSize: 13,
                lineHeight: 1.55,
                color: "var(--sub)",
              }}
            >
              <b style={{ color: "#A84F33" }}>{L.whyLabel}</b>{" "}
              {selBuild && roleStat
                ? tpl(L.whyBuild, {
                    build: selBuild.label,
                    wr: fmt1(wrOf(selBuild.b.wins, selBuild.b.games)),
                    games: selBuild.b.games.toLocaleString(nf),
                    delta: (() => {
                      const d = wrOf(selBuild.b.wins, selBuild.b.games) - roleStat.winrate;
                      return `${d >= 0 ? "+" : ""}${fmt1(d)}`;
                    })(),
                  })
                : L.sectionEmpty}
            </div>
            <div style={{ ...CARD, padding: "18px 20px" }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: ".06em",
                  color: "var(--faint)",
                  textTransform: "uppercase",
                }}
              >
                {L.hMatches} · {displayName}
              </div>
              <div style={{ marginTop: 10, display: "flex", alignItems: "baseline", gap: 10 }}>
                <span className="serif" style={{ fontWeight: 600, fontSize: 24, fontVariantNumeric: "tabular-nums" }}>
                  {scopeGames.toLocaleString(nf)}
                </span>
                {roleStat && (
                  <span style={{ fontSize: 13, color: "var(--mut)" }}>
                    {fmt2(roleStat.kda)} KDA · {fmt1(roleStat.cspm)} {L.statCs}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 4./5./6. eşya seçenekleri (timeline alım pozisyonundan) */}
          {(detail?.itemSlots?.length ?? 0) > 0 && (
            <div style={{ marginTop: 16, ...CARD, padding: 22 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: ".05em",
                  textTransform: "uppercase",
                  color: "var(--faint)",
                }}
              >
                {L.itemSlotsT}
              </div>
              <div
                style={{
                  marginTop: 14,
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))",
                  gap: 18,
                }}
              >
                {[4, 5, 6].map((slot) => {
                  const rows = (detail?.itemSlots ?? [])
                    .filter((s) => s.slot === slot)
                    .slice(0, 4);
                  if (rows.length === 0) return null;
                  return (
                    <div key={slot}>
                      <div
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          letterSpacing: ".05em",
                          textTransform: "uppercase",
                          color: "var(--faint2)",
                        }}
                      >
                        {tpl(L.slotNth, { n: slot })}
                      </div>
                      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 7 }}>
                        {rows.map((row) => {
                          const wr = wrOf(row.wins, row.games);
                          return (
                            <div
                              key={row.itemId}
                              style={{ display: "flex", alignItems: "center", gap: 9 }}
                            >
                              {itemBox(row.itemId, 28, 7)}
                              <span
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  flex: 1,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {itemName(row.itemId)}
                              </span>
                              <span
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 800,
                                  color: wrColor(wr),
                                  fontVariantNumeric: "tabular-nums",
                                }}
                              >
                                {fmt1(wr)}%
                              </span>
                              <span
                                style={{
                                  fontSize: 11,
                                  color: "var(--faint)",
                                  fontVariantNumeric: "tabular-nums",
                                  minWidth: 52,
                                  textAlign: "right",
                                }}
                              >
                                {row.games.toLocaleString(nf)} {L.hGames2}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* prose bölümü */}
          <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 16, alignItems: "start" }}>
            <div style={{ ...CARD, padding: 24 }}>
              <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--faint)" }}>
                {tpl(L.proseTitle, { name: displayName, role: scopeRoleLabel, tier: tierOptionLabel(tier, L) })}
              </div>
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 16 }}>
                {buildRows.slice(0, 3).map((bv, i) => {
                  const wr = fmt1(wrOf(bv.b.wins, bv.b.games));
                  const games = bv.b.games.toLocaleString(nf);
                  const items = bv.b.items.map(itemName).join(" → ");
                  const maxSentence =
                    i === 0 && maxOrder.length >= 2
                      ? " " + tpl(L.proseMax, { a: maxOrder[0], b: maxOrder[1] })
                      : "";
                  const p =
                    (i === 0
                      ? tpl(L.proseMostPop, {
                          name: displayName,
                          role: scopeRoleLabel,
                          spells: spellPair
                            ? `${spellName(spellPair.spell1)} + ${spellName(spellPair.spell2)}`
                            : "—",
                          keystone: ksCur ? keystoneName(ksCur.keystone) : "—",
                          items,
                          wr,
                          games,
                        })
                      : i === 1
                        ? tpl(L.proseAlt, { items, wr, games })
                        : tpl(L.proseOff, { items, wr, games })) + maxSentence;
                  return (
                    <div key={i}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--ink)" }}>{bv.label}</div>
                      <div style={{ marginTop: 6, fontSize: 13, lineHeight: 1.65, color: "var(--sub)" }}>{p}</div>
                    </div>
                  );
                })}
                {buildRows.length === 0 && (
                  <div style={{ fontSize: 13, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                )}
              </div>
            </div>
            <div style={{ ...CARD, padding: 24 }}>
              <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--faint)" }}>
                {tpl(L.countersTitle, { name: displayName, role: scopeRoleLabel })}
              </div>
              <div style={{ marginTop: 14, fontSize: 14, fontWeight: 800 }}>{L.bestMatchH}</div>
              <div style={{ marginTop: 5, fontSize: 13, lineHeight: 1.6, color: "var(--sub)" }}>
                {tpl(L.bestMatchIntro, { patch: shownPatch, name: displayName, role: scopeRoleLabel })}
              </div>
              <div style={{ marginTop: 9, display: "flex", flexDirection: "column", gap: 6 }}>
                {good.map((mu) => (
                  <div key={`${mu.opponent}-${mu.role}`} style={{ fontSize: 13, color: "var(--sub)" }}>
                    <span style={{ fontWeight: 800, color: "#A84F33" }}>
                      vs. {championDisplayName(mu.opponent)}
                    </span>{" "}
                    — <span style={{ fontWeight: 700, color: "var(--win)" }}>{fmt1(mu.winrate)}%</span> ·{" "}
                    {mu.games.toLocaleString(nf)} {L.hGames2}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 16, fontSize: 14, fontWeight: 800 }}>{L.worstMatchH}</div>
              <div style={{ marginTop: 5, fontSize: 13, lineHeight: 1.6, color: "var(--sub)" }}>
                {tpl(L.worstMatchIntro, { name: displayName, role: scopeRoleLabel })}
              </div>
              <div style={{ marginTop: 9, display: "flex", flexDirection: "column", gap: 6 }}>
                {bad.map((mu) => (
                  <div key={`${mu.opponent}-${mu.role}`} style={{ fontSize: 13, color: "var(--sub)" }}>
                    <span style={{ fontWeight: 800, color: "#A84F33" }}>
                      vs. {championDisplayName(mu.opponent)}
                    </span>{" "}
                    — <span style={{ fontWeight: 700, color: "var(--loss)" }}>{fmt1(mu.winrate)}%</span> ·{" "}
                    {mu.games.toLocaleString(nf)} {L.hGames2}
                  </div>
                ))}
              </div>
              <div
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: "1px solid var(--t06)",
                  fontSize: 12.5,
                  lineHeight: 1.6,
                  color: "var(--mut)",
                }}
              >
                {tpl(L.countersNote, { name: displayName })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ================= COUNTERS SEKMESİ ================= */}
      {hasData && champTab === "counters" && (
        <>
          <div
            style={{
              marginTop: 20,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))",
              gap: 14,
            }}
          >
            {[
              { title: L.weakA, c: "var(--loss)", champs: badSix },
              { title: L.strongA2, c: "var(--win)", champs: goodSix },
            ].map((ov) => (
              <div key={ov.title} style={{ ...CARD, padding: 20 }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    letterSpacing: ".06em",
                    textTransform: "uppercase",
                    color: ov.c,
                  }}
                >
                  {ov.title}
                </div>
                <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "14px 8px" }}>
                  {ov.champs.map((oc) => (
                    <Link
                      key={`${oc.opponent}-${oc.role}`}
                      href={`/lol/champions/${champId}/vs/${oc.opponent}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 5,
                        textAlign: "center",
                        color: "inherit",
                        textDecoration: "none",
                      }}
                    >
                      <div
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: "50%",
                          background: `${nameColor(oc.opponent)} url('${championIcon(oc.opponent)}') center/cover`,
                          border: `2px solid ${ov.c}`,
                        }}
                      />
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          maxWidth: "100%",
                        }}
                      >
                        {championDisplayName(oc.opponent)}
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: ov.c, marginTop: -3, fontVariantNumeric: "tabular-nums" }}>
                        {fmt1(oc.winrate)}%
                      </div>
                    </Link>
                  ))}
                  {ov.champs.length === 0 && (
                    <div style={{ gridColumn: "1/-1", fontSize: 13, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {[
              { label: L.strong, list: good, color: "var(--win)", bar: "#7FA98E" },
              { label: L.struggles, list: bad, color: "var(--loss)", bar: "#CC9285" },
            ].map((col) => (
              <div key={col.label} style={{ ...CARD, padding: 22 }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: ".06em",
                    color: col.color,
                    textTransform: "uppercase",
                  }}
                >
                  {col.label}
                </div>
                {col.list.length === 0 ? (
                  <div style={{ marginTop: 14, fontSize: 13, color: "var(--mut)" }}>{L.sectionEmpty}</div>
                ) : (
                  <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                    {col.list.map((mu) => {
                      const barW = Math.max(4, Math.min(100, ((mu.winrate - 40) / 20) * 100));
                      return (
                        <Link
                          key={`${mu.opponent}-${mu.role}`}
                          href={`/lol/champions/${champId}/vs/${mu.opponent}`}
                          style={{ display: "flex", alignItems: "center", gap: 11, color: "inherit", textDecoration: "none" }}
                        >
                          <div
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: "50%",
                              background: `${nameColor(mu.opponent)} url('${championIcon(mu.opponent)}') center/cover`,
                              flex: "none",
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                              <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                                {championDisplayName(mu.opponent)}
                              </span>
                              <span
                                style={{ fontSize: 13, fontWeight: 800, color: col.color, fontVariantNumeric: "tabular-nums" }}
                              >
                                {fmt1(mu.winrate)}%
                              </span>
                            </div>
                            <div style={{ marginTop: 5, height: 6, borderRadius: 999, background: "var(--t08)" }}>
                              <div style={{ width: `${barW}%`, height: "100%", borderRadius: 999, background: col.bar }} />
                            </div>
                            <div style={{ marginTop: 3, fontSize: 10.5, color: "var(--faint)" }}>
                              {laneLabel(laneOfRole(mu.role), L)} · {mu.games.toLocaleString(nf)} {L.hGames2}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* related champions */}
      {hasData && related.length > 0 && (
        <div style={{ marginTop: 28 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: ".06em",
              color: "var(--faint)",
              textTransform: "uppercase",
            }}
          >
            {L.relatedT}
          </div>
          <div
            style={{
              marginTop: 12,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
              gap: 14,
            }}
          >
            {related.map(({ s }) => {
              const meta = champMeta?.[s.champion];
              const hard = (meta?.difficulty ?? 0) >= 7;
              return (
                <Link
                  key={s.champion}
                  href={`/lol/champions/${s.champion}`}
                  className="hover-accent-border"
                  style={{
                    ...CARD,
                    padding: 20,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 8,
                    textAlign: "center",
                    cursor: "pointer",
                    color: "inherit",
                    textDecoration: "none",
                  }}
                >
                  <div
                    style={{
                      width: 58,
                      height: 58,
                      borderRadius: "50%",
                      background: `${nameColor(s.champion)} url('${championIcon(s.champion)}') center/cover`,
                      border: "2px solid #9A7A4F",
                    }}
                  />
                  <div style={{ fontSize: 15, fontWeight: 800 }}>{championDisplayName(s.champion)}</div>
                  {meta?.title && (
                    <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: -5 }}>{meta.title}</div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: "var(--mut)",
                    }}
                  >
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        border: `2px solid ${hard ? "#B0604F" : "#5F7E8C"}`,
                      }}
                    />
                    {hard ? L.diffSevere : L.diffAvg}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </main>
  );
}

/** Ağaç verisinden tekil rün ikonu (keystone opsiyonları — statik haritaya
 * düşmeden runesReforged'dan). */
function perkIconFromTrees(trees: RuneStyleTree[] | null, perkId: number): string | null {
  if (!trees) return null;
  for (const t of trees) {
    for (const slot of t.slots) {
      for (const rn of slot.runes) {
        if (rn.id === perkId) return runeAssetUrl(rn.icon);
      }
    }
  }
  return null;
}

/** Seçili (en oynanan) rünlerin adları — rün özet paragrafı için. */
function namesOfChosen(
  tree: RuneStyleTree | null,
  chosen: Set<number>,
  skipId: number,
): string {
  if (!tree) return "—";
  const names: string[] = [];
  for (const slot of tree.slots) {
    for (const rn of slot.runes) {
      if (rn.id !== skipId && chosen.has(rn.id)) names.push(rn.name);
    }
  }
  return names.length > 0 ? names.join(", ") : "—";
}
