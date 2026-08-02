"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { op } from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { championDisplayName, championIcon, nameColor } from "@/lib/ddragon";
import {
  bandOf,
  BAND_BG,
  championTotals,
  fmt1,
  isMainRole,
  LANES,
  laneLabel,
  minGames,
  REGION_OPTIONS,
  regionOptionLabel,
  scoreOf,
  TIER_OPTIONS,
  tierOptionLabel,
  wrColor,
  type ChampionStatsPage,
  type LaneId,
} from "@/lib/champstats";
import { Dropdown, DropCloser } from "@/components/champions/controls";
import EmptyState from "@/components/EmptyState";

const GRID = "44px 1fr 60px 80px 80px 80px 74px 60px";

type DropId = "region" | "tier" | "patch" | null;

export default function TiersClient({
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
  const [openDrop, setOpenDrop] = useState<DropId>(null);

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
    let items = data.items.filter((s) => s.games >= min);
    const laneDef = LANES.find((l) => l.id === lane);
    if (laneDef?.role) {
      // Tier listesi sıralama iddiasıdır: rol payı <%5 olan off-role denemeler
      // (bkz. champstats.MIN_ROLE_SHARE ölçümü) buraya hiç girmemeli.
      const totals = championTotals(data.items);
      items = items.filter((s) => s.role === laneDef.role && isMainRole(s, totals));
    } else {
      // "All": keep each champion's most-played role only
      const best = new Map<string, (typeof items)[number]>();
      for (const s of items) {
        const cur = best.get(s.champion);
        if (!cur || s.games > cur.games) best.set(s.champion, s);
      }
      items = [...best.values()];
    }
    return items
      .map((s) => ({ s, score: scoreOf(s) }))
      .sort((a, b) => b.score - a.score);
  }, [data, lane]);

  const nf = lang === "tr" ? "tr-TR" : "en-US";
  const shownPatch = data?.patch ?? patches[0] ?? "";
  const subLine = shownPatch
    ? `${L.patchWord} ${shownPatch} · ${tierOptionLabel(tier, L)} · ${regionOptionLabel(region, L)}`
    : "";
  const empty =
    !loading && (failed || data === null || data.totalMatches === 0 || rows.length === 0);

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <DropCloser show={openDrop !== null} onClose={() => setOpenDrop(null)} />

      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        <h1 className="serif" style={{ fontSize: 27, margin: 0 }}>{L.tierList}</h1>
        <span style={{ fontSize: 13, color: "var(--faint)" }}>{subLine}</span>
      </div>

      <div style={{ marginTop: 18, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        {LANES.map((l) => {
          const active = lane === l.id;
          return (
            <div
              key={l.id}
              onClick={() => setLane(l.id)}
              style={{
                padding: "8px 16px",
                borderRadius: 999,
                fontSize: 13.5,
                fontWeight: 700,
                cursor: "pointer",
                background: active ? "var(--ink)" : "var(--card)",
                color: active ? "var(--bg)" : "var(--sub)",
                border: `1px solid ${active ? "var(--ink)" : "var(--t12)"}`,
              }}
            >
              {l.id === "all" ? L.qAll : laneLabel(l.id, L)}
            </div>
          );
        })}
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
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

      {empty ? (
        <div style={{ marginTop: 16 }}>
          <EmptyState emoji="🏔️" title={L.emptyStatsTitle} body={L.emptyStatsBody} />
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
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: ".05em",
              textTransform: "uppercase",
              color: "var(--faint)",
              borderBottom: "1px solid var(--t08)",
            }}
          >
            <span>#</span>
            <span>{L.hChampion}</span>
            <span>{L.hTier}</span>
            <span>{L.hWin}</span>
            <span>{L.hPick}</span>
            <span>{L.hBan}</span>
            <span>{L.chGames}</span>
            <span>{L.hScore}</span>
          </div>

          {loading &&
            Array.from({ length: 8 }, (_, i) => (
              <div
                key={i}
                style={{
                  display: "grid",
                  gridTemplateColumns: GRID,
                  gap: 8,
                  padding: "12px 20px",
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

          {!loading &&
            rows.map(({ s, score }, i) => {
              const band = bandOf(score);
              return (
                <Link
                  key={`${s.champion}-${s.role}`}
                  href={`/lol/champions/${s.champion}`}
                  className="hover-t03"
                  style={{
                    display: "grid",
                    gridTemplateColumns: GRID,
                    gap: 8,
                    padding: "12px 20px",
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
                  <span style={{ fontWeight: 700, fontSize: 13.5, color: wrColor(s.winrate), fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(s.winrate)}%
                  </span>
                  <span style={{ fontSize: 13.5, color: "var(--sub)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(s.pickrate)}%
                  </span>
                  <span style={{ fontSize: 13.5, color: "var(--sub)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(s.banrate)}%
                  </span>
                  <span style={{ fontSize: 13.5, color: "var(--sub)", fontVariantNumeric: "tabular-nums" }}>
                    {s.games.toLocaleString(nf)}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: 13, color: "var(--faint)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt1(score)}
                  </span>
                </Link>
              );
            })}
        </div>
      )}
    </main>
  );
}
