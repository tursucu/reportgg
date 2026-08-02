"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { op } from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { tpl } from "@/lib/i18n";
import { championDisplayName, championIcon, nameColor, timeAgo } from "@/lib/ddragon";
import {
  bandOf,
  BAND_BG,
  fmt1,
  LANES,
  championTotals,
  isMainRole,
  laneLabel,
  laneOfRole,
  minGames,
  recentChampions,
  REGION_OPTIONS,
  regionOptionLabel,
  scoreOf,
  TIER_OPTIONS,
  tierOptionLabel,
  wrColor,
  type ChampionStatsPage,
  type LaneId,
} from "@/lib/champstats";
import {
  Dropdown,
  DropCloser,
  LaneIcon,
  LaneTabs,
} from "@/components/champions/controls";
import EmptyState from "@/components/EmptyState";

const GRID =
  "40px minmax(150px,1.5fr) 52px 56px minmax(72px,.9fr) minmax(64px,.8fr) minmax(64px,.8fr) minmax(88px,1fr)";

type DropId = "region" | "tier" | "patch" | null;

export default function ChampionsClient({
  initial,
}: {
  initial: { patches: string[]; championStats: ChampionStatsPage } | null;
}) {
  const { L, lang } = usePrefs();

  const [region, setRegion] = useState("GLOBAL");
  const [tier, setTier] = useState("ALL");
  const [patch, setPatch] = useState<string | null>(null);
  const [patches, setPatches] = useState<string[]>(initial?.patches ?? []);
  const [data, setData] = useState<ChampionStatsPage | null>(initial?.championStats ?? null);
  const [loading, setLoading] = useState(initial === null);
  const [failed, setFailed] = useState(false);
  const [lane, setLane] = useState<LaneId>("all");
  const [search, setSearch] = useState("");
  const [openDrop, setOpenDrop] = useState<DropId>(null);
  const [searchFocus, setSearchFocus] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(recentChampions()), []);

  // İlk yük sunucudan gelir (SSR/SEO); bu effect yalnızca filtre
  // değişimlerinde (veya sunucu fetch'i başarısızsa) çalışır.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    let alive = true;
    setLoading(true);
    setFailed(false);
    op<{ patches: string[]; championStats: ChampionStatsPage }>("championStatsPage", {
      tier,
      patch,
      region,
    })
      .then((d) => {
        if (!alive) return;
        setPatches(d.patches);
        setData(d.championStats);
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
  }, [tier, patch, region]);

  const rows = useMemo(() => {
    if (!data) return [];
    const min = minGames(data.totalMatches);
    // Arama varken min-maç eşiği ATLANIR (2026-07-20): taze şampiyon (Locke)
    // eşiğin altında kaldığı için adıyla arandığında bile listeye çıkmıyordu.
    // Eşik yalnız keşif görünümünün gürültüsünü süzer; arayan kesin sonuç ister.
    const searching = search.trim().length > 0;
    let items = searching ? [...data.items] : data.items.filter((s) => s.games >= min);
    const laneDef = LANES.find((l) => l.id === lane);
    if (laneDef?.role) {
      // Lane seçiliyken o rolün ANA rol olması şart: şampiyonun kapsam-içi
      // maçlarının <%5'i olan denemeler (Thresh TOP gibi) listeyi kirletiyordu.
      // Arama yine eşiksiz — arayan kesin sonuç ister.
      const totals = championTotals(data.items);
      items = items.filter(
        (s) => s.role === laneDef.role && (searching || isMainRole(s, totals)),
      );
    } else {
      // "All lanes": keep each champion's most-played role only
      const best = new Map<string, (typeof items)[number]>();
      for (const s of items) {
        const cur = best.get(s.champion);
        if (!cur || s.games > cur.games) best.set(s.champion, s);
      }
      items = [...best.values()];
    }
    const q = search.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (s) =>
          s.champion.toLowerCase().includes(q) ||
          championDisplayName(s.champion).toLowerCase().includes(q),
      );
    }
    return items
      .map((s) => ({ s, score: scoreOf(s) }))
      .sort((a, b) => b.score - a.score);
  }, [data, lane, search]);

  const nf = lang === "tr" ? "tr-TR" : "en-US";
  const shownPatch = data?.patch ?? patches[0] ?? "";
  const patchLine = shownPatch
    ? `${L.patchWord} ${shownPatch} · ${tierOptionLabel(tier, L)} · ${regionOptionLabel(region, L)}`
    : "";
  const noData = !loading && !failed && data !== null && data.totalMatches === 0;
  const noResults =
    !loading && !failed && data !== null && data.totalMatches > 0 && rows.length === 0;

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <DropCloser show={openDrop !== null} onClose={() => setOpenDrop(null)} />

      {/* header: title + description | live stats card */}
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 280 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <h1 className="serif" style={{ fontSize: 27, margin: 0 }}>{L.champsTitle}</h1>
            <span style={{ fontSize: 13, color: "var(--faint)" }}>{patchLine}</span>
          </div>
          <div style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.6, color: "var(--mut)", maxWidth: 520 }}>
            {L.champsDesc}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            gap: 22,
            background: "var(--card)",
            border: "1px solid var(--t08)",
            borderRadius: 14,
            padding: "14px 20px",
          }}
        >
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--faint)" }}>
              {L.cpUpdated}
            </div>
            <div style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ width: 7, height: 7, borderRadius: "50%", background: "#4E7A62", animation: "livepulse 2s infinite" }} />
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                {data?.updatedAt ? timeAgo(Date.parse(data.updatedAt), lang) : L.cpLiveVal}
              </span>
            </div>
          </div>
          <div style={{ width: 1, background: "var(--t08)" }} />
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--faint)" }}>
              {L.cpSamples}
            </div>
            <div style={{ marginTop: 4, fontSize: 13.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {data ? data.totalMatches.toLocaleString(nf) : "—"}
            </div>
          </div>
        </div>
      </div>

      {/* controls: lane tabs + tier/patch dropdowns + search */}
      <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <LaneTabs current={lane} onPick={setLane} L={L} />
        <Dropdown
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
        <div style={{ position: "relative", marginLeft: "auto" }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => setSearchFocus(true)}
            onBlur={() => setTimeout(() => setSearchFocus(false), 150)}
            placeholder={L.chSearchPh}
            style={{
              padding: "9px 15px",
              borderRadius: 11,
              border: "1px solid var(--t12)",
              background: "var(--card)",
              fontFamily: "var(--font-karla), sans-serif",
              fontSize: 13,
              fontWeight: 600,
              outline: "none",
              color: "var(--ink)",
              width: 200,
            }}
          />
          {searchFocus && search.length === 0 && recent.length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "calc(100% + 6px)",
                right: 0,
                width: 240,
                background: "var(--card)",
                border: "1px solid var(--t12)",
                borderRadius: 12,
                boxShadow: "0 8px 24px rgba(0,0,0,.14)",
                padding: 11,
                zIndex: 80,
              }}
            >
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: ".05em",
                  textTransform: "uppercase",
                  color: "var(--faint)",
                  marginBottom: 9,
                }}
              >
                {L.cpRecentLabel}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {recent.map((rc) => (
                  <Link
                    key={rc}
                    href={`/lol/champions/${rc}`}
                    className="hover-accent-chip"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "5px 10px 5px 5px",
                      borderRadius: 999,
                      background: "var(--t04)",
                      border: "1px solid var(--t08)",
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--sub)",
                      textDecoration: "none",
                    }}
                  >
                    <div
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: "50%",
                        background: `${nameColor(rc)} url('${championIcon(rc)}') center/cover`,
                        flex: "none",
                      }}
                    />
                    {championDisplayName(rc)}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* table */}
      {noData || failed ? (
        <div style={{ marginTop: 16 }}>
          <EmptyState emoji="🌱" title={L.emptyStatsTitle} body={L.emptyStatsBody} />
        </div>
      ) : (
        <div
          style={{
            marginTop: 16,
            background: "var(--card)",
            border: "1px solid var(--t08)",
            borderRadius: 16,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: GRID,
              gap: 8,
              padding: "12px 20px",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: ".05em",
              textTransform: "uppercase",
              color: "var(--faint2)",
              borderBottom: "1px solid var(--t08)",
            }}
          >
            <span>#</span>
            <span>{L.hChampion}</span>
            <span>{L.hLane}</span>
            <span>{L.hTier}</span>
            <span>{L.hWin}</span>
            <span>{L.hPick}</span>
            <span>{L.hBan}</span>
            <span>{L.hWeak}</span>
          </div>

          {loading &&
            Array.from({ length: 8 }, (_, i) => (
              <div
                key={i}
                style={{
                  display: "grid",
                  gridTemplateColumns: GRID,
                  gap: 8,
                  padding: "11px 20px",
                  alignItems: "center",
                  borderBottom: "1px solid var(--t05)",
                }}
              >
                <span />
                <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                  <div style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--t06)", animation: "rlcskel 1.4s infinite" }} />
                  <div style={{ width: 110, height: 12, borderRadius: 6, background: "var(--t06)", animation: "rlcskel 1.4s infinite" }} />
                </div>
                {Array.from({ length: 6 }, (_, j) => (
                  <div key={j} style={{ width: "70%", height: 12, borderRadius: 6, background: "var(--t05)", animation: "rlcskel 1.4s infinite" }} />
                ))}
              </div>
            ))}

          {!loading && noResults && (
            <div style={{ padding: "40px 20px", textAlign: "center", fontSize: 13.5, color: "var(--mut)" }}>
              {L.chNoResults}
            </div>
          )}

          {!loading &&
            rows.map(({ s, score }, i) => {
              const band = bandOf(score);
              const rowLane = laneOfRole(s.role);
              const barW = Math.max(4, Math.min(100, ((s.winrate - 40) / 20) * 100));
              return (
                <Link
                  key={`${s.champion}-${s.role}`}
                  href={`/lol/champions/${s.champion}`}
                  className="hover-t03"
                  style={{
                    display: "grid",
                    gridTemplateColumns: GRID,
                    gap: 8,
                    padding: "11px 20px",
                    alignItems: "center",
                    cursor: "pointer",
                    borderBottom: "1px solid var(--t05)",
                    color: "inherit",
                    textDecoration: "none",
                  }}
                >
                  <span style={{ fontWeight: 700, color: "var(--faint)", fontSize: 13 }}>{i + 1}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: "50%",
                        background: `${nameColor(s.champion)} url('${championIcon(s.champion)}') center/cover`,
                        flex: "none",
                      }}
                    />
                    <span style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {championDisplayName(s.champion)}
                    </span>
                  </div>
                  <div title={laneLabel(rowLane, L)} style={{ color: "var(--faint2)", display: "flex", alignItems: "center" }}>
                    <LaneIcon lane={rowLane} />
                  </div>
                  <span
                    style={{
                      width: 34,
                      height: 24,
                      borderRadius: 8,
                      background: BAND_BG[band],
                      color: "#FBF9F4",
                      fontWeight: 800,
                      fontSize: 12,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {band}
                  </span>
                  <div>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: wrColor(s.winrate), fontVariantNumeric: "tabular-nums" }}>
                      {fmt1(s.winrate)}%
                    </span>
                    <div style={{ marginTop: 4, height: 4, borderRadius: 999, background: "var(--t08)", maxWidth: 64 }}>
                      <div
                        style={{
                          width: `${barW}%`,
                          height: "100%",
                          borderRadius: 999,
                          background: s.winrate >= 50 ? "#7FA98E" : "#CC9285",
                        }}
                      />
                    </div>
                  </div>
                  <span style={{ fontSize: 13.5, color: "var(--sub)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(s.pickrate)}%
                  </span>
                  <span style={{ fontSize: 13.5, color: "var(--sub)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(s.banrate)}%
                  </span>
                  <div style={{ display: "flex" }}>
                    {(s.counters ?? []).map((ct) => (
                      <div
                        key={ct.opponent}
                        className="counter-avatar"
                        title={tpl(L.weakVsTip, {
                          wr: fmt1(ct.winrate),
                          name: championDisplayName(ct.opponent),
                        })}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: "50%",
                          background: `${nameColor(ct.opponent)} url('${championIcon(ct.opponent)}') center/cover`,
                          border: "2px solid var(--card)",
                          marginLeft: -6,
                          cursor: "default",
                          position: "relative",
                        }}
                      />
                    ))}
                  </div>
                </Link>
              );
            })}
        </div>
      )}
    </main>
  );
}
