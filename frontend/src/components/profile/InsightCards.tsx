"use client";

/**
 * Overview sidebar insight cards, ported from the design handoff
 * (design_handoff_reportgg/report.gg.dc.html — sideVals + card markup):
 *  1. LP sparkline — last 50 ranked-solo games; tier bands, dashed division
 *     lines, tier-gradient line, per-game hover tooltips. Real data comes from
 *     each match's embedded LP attribution (subject.lp) — games the tracker
 *     couldn't attribute simply don't produce a point.
 *  2. Recent activity — 120-day GitHub-style heatmap; hue = day win rate,
 *     alpha = games played; 4-line tooltip; two legends.
 * One shared GraphQL fetch feeds both.
 */

import { useEffect, useState } from "react";
import { op, type LpChange, type PlayerResult } from "@/lib/graphql";
import { absDivLabel, compactRank, rankAbs, TIER_COLORS } from "@/lib/ddragon";
import { textTipProps } from "@/lib/tooltip";
import type { Strings } from "@/lib/i18n";

interface SparkGame {
  champion: string;
  win: boolean;
  lp: LpChange;
}
interface ActivityDay {
  date: string;
  games: number;
  wins: number;
  durationSec: number;
}

const card: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--t08)",
  borderRadius: 16,
  padding: 20,
};
const cardTitle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: ".06em",
  color: "var(--faint)",
  textTransform: "uppercase",
};

export default function InsightCards({
  name,
  tag,
  platform,
  L,
  lang,
}: {
  name: string;
  tag: string;
  platform: string;
  L: Strings;
  lang: "en" | "tr";
}) {
  const [games, setGames] = useState<SparkGame[] | null>(null);
  const [activity, setActivity] = useState<ActivityDay[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await op<{ player: PlayerResult }>("profileInsights", {
          g: name,
          t: tag,
          r: platform,
        });
        if (!alive) return;
        const p = data.player.player;
        const items = p?.matches?.items ?? [];
        setGames(
          items
            .filter((m) => m.subject?.lp)
            .map((m) => ({
              champion: m.subject!.championName,
              win: m.subject!.win,
              lp: m.subject!.lp!,
            })),
        );
        setActivity((p as { activity?: ActivityDay[] } | null)?.activity ?? []);
      } catch {
        if (alive) {
          setGames([]);
          setActivity([]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [name, tag, platform]);

  return (
    <>
      <LpSparkCard games={games} L={L} />
      <ActivityCard days={activity} L={L} lang={lang} />
    </>
  );
}

// --- 1. LP sparkline ---

function LpSparkCard({ games, L }: { games: SparkGame[] | null; L: Strings }) {
  // API newest-first → walk oldest-first
  const seq = games ? [...games].reverse() : [];
  const n = seq.length;

  let body: React.ReactNode;
  let net = 0;
  if (n >= 2) {
    const abs = seq.map((g) => rankAbs(g.lp.afterTier, g.lp.afterRank, g.lp.afterLp));
    const first = seq[0].lp;
    net = abs[n - 1] - rankAbs(first.beforeTier, first.beforeRank, first.beforeLp);
    let lo = Math.min(...abs);
    let hi = Math.max(...abs);
    if (hi - lo < 40) {
      lo -= 20;
      hi += 20;
    }
    const Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * 84;
    const X = (i: number) => (i / (n - 1)) * 100;
    const path = abs
      .map((v, i) => `${i ? "L" : "M"} ${X(i).toFixed(2)} ${Y(v).toFixed(2)}`)
      .join(" ");

    // division dashed lines + tier bands + gradient stops (prototipteki mantık)
    const divLines: { top: string; label: string; c: string }[] = [];
    for (let v = Math.ceil(lo / 100) * 100; v <= hi; v += 100) {
      const d = absDivLabel(v);
      divLines.push({ top: Y(v).toFixed(2), label: d.label, c: d.color });
    }
    const bands: { top: string; h: string; bg: string }[] = [];
    const stops: { off: string; c: string }[] = [];
    for (let dv = Math.floor((hi - 1) / 100); dv >= Math.floor(lo / 100); dv--) {
      const c = absDivLabel(dv * 100).color;
      const yTop = Y(Math.min(hi, (dv + 1) * 100));
      const yBot = Y(Math.max(lo, dv * 100));
      bands.push({ top: yTop.toFixed(2), h: (yBot - yTop).toFixed(2), bg: c });
      stops.push({ off: ((yTop + yBot) / 2 / 100).toFixed(3), c });
    }

    const hits = seq.map((g, i) => {
      const ago = n - 1 - i;
      const rankTxt = `${compactRank(g.lp.afterTier, g.lp.afterRank)} ${g.lp.afterLp} LP`;
      const change = g.lp.promoted
        ? `${L.promoted}!`
        : g.lp.demoted
          ? `${L.demoted}`
          : g.lp.diff != null
            ? `${g.lp.diff > 0 ? "+" : "−"}${Math.abs(g.lp.diff)}`
            : "—";
      return {
        x: X(i),
        tip:
          `${g.champion} · ${ago === 0 ? L.sparkLast : `${ago}${L.gamesAgo}`}\n` +
          `${L.sparkRank}${rankTxt}\n` +
          `${L.sparkChange}${change} · ${g.win ? L.victory : L.defeat}`,
      };
    });
    const lastColor = TIER_COLORS[seq[n - 1].lp.afterTier] ?? "#4F8A83";

    body = (
      <>
        <div style={{ marginTop: 12, position: "relative", height: 76 }}>
          {bands.map((b, i) => (
            <div
              key={`b${i}`}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: `${b.top}%`,
                height: `${b.h}%`,
                background: b.bg,
                opacity: 0.08,
                borderRadius: 3,
              }}
            />
          ))}
          {divLines.map((d, i) => (
            <div
              key={`d${i}`}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: `${d.top}%`,
                borderTop: `1px dashed ${d.c}`,
                opacity: 0.85,
              }}
            >
              <span
                style={{
                  position: "absolute",
                  left: 0,
                  top: -14,
                  fontSize: 9,
                  fontWeight: 800,
                  letterSpacing: ".03em",
                  textTransform: "uppercase",
                  color: d.c,
                  background: "var(--card)",
                  paddingRight: 4,
                }}
              >
                {d.label}
              </span>
            </div>
          ))}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}
          >
            <defs>
              <linearGradient id="lp-spark-grad" x1="0" y1="0" x2="0" y2="1">
                {stops.map((s, i) => (
                  <stop key={i} offset={s.off} stopColor={s.c} />
                ))}
              </linearGradient>
            </defs>
            <path
              d={path}
              fill="none"
              stroke="url(#lp-spark-grad)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
            />
          </svg>
          <div
            style={{
              position: "absolute",
              left: `calc(100% - 4px)`,
              top: `calc(${Y(abs[n - 1]).toFixed(2)}% - 4px)`,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: lastColor,
              border: "2px solid var(--card)",
            }}
          />
          {hits.map((h, i) => (
            <div
              key={`h${i}`}
              {...textTipProps(h.tip)}
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `calc(${h.x.toFixed(2)}% - 1%)`,
                width: "2%",
                cursor: "crosshair",
              }}
            />
          ))}
        </div>
        <div
          style={{
            marginTop: 8,
            display: "flex",
            justifyContent: "space-between",
            fontSize: 10.5,
            fontWeight: 700,
            color: "var(--faint2)",
          }}
        >
          <span>{n}</span>
          <span>{Math.round(n / 2)}</span>
          <span style={{ color: "var(--faint)" }}>{L.sparkLast}</span>
        </div>
      </>
    );
  } else {
    body = (
      <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.55, color: "var(--mut)" }}>
        {games === null ? "…" : L.sparkEmpty}
      </div>
    );
  }

  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <div style={cardTitle}>{L.sparkTitle}</div>
        {n >= 2 && (
          <div
            style={{
              fontSize: 11.5,
              fontWeight: 800,
              color: net >= 0 ? "var(--win)" : "var(--loss)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {net >= 0 ? "+" : "−"}
            {Math.abs(net)} LP
          </div>
        )}
      </div>
      {body}
    </div>
  );
}

// --- 2. Recent activity heatmap ---

const WR_COLORS = ["#B0604F", "#8B8578", "#4E7A62", "#4F8A83"]; // kötü → iyi
const CNT_ALPHA = ["66", "99", "CC", "FF"]; // 1 / 2-3 / 4-6 / 7+

function ActivityCard({
  days,
  L,
  lang,
}: {
  days: ActivityDay[] | null;
  L: Strings;
  lang: "en" | "tr";
}) {
  const byDate = new Map((days ?? []).map((d) => [d.date, d]));
  const DAY = 86400000;
  const today = new Date();
  const utcToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const firstDay = utcToday - 119 * DAY;
  const lead = new Date(firstDay).getUTCDay(); // sütun 1 Pazar'dan başlasın
  const colCount = Math.ceil((lead + 120) / 7);

  let total = 0;
  let totalSec = 0;
  const cells: { bg: string; tip: string }[] = [];
  const monthLabels: string[] = [];
  let prevMonth = -1;
  for (let col = 0; col < colCount; col++) {
    const cd = new Date(firstDay + (col * 7 - lead) * DAY);
    const mo = cd.getUTCMonth();
    if (mo !== prevMonth && col < colCount - 1) {
      monthLabels.push(
        cd.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US", {
          month: "short",
          timeZone: "UTC",
        }),
      );
      prevMonth = mo;
    } else monthLabels.push("");
  }
  for (let idx = 0; idx < colCount * 7; idx++) {
    const dayOffset = idx - lead;
    if (dayOffset < 0 || dayOffset > 119) {
      cells.push({ bg: "transparent", tip: "" });
      continue;
    }
    const dt = new Date(firstDay + dayOffset * DAY);
    const key = dt.toISOString().slice(0, 10);
    const dateStr = dt.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const d = byDate.get(key);
    if (!d || d.games === 0) {
      cells.push({ bg: "var(--t05)", tip: `${dateStr}\n${L.actNone}` });
      continue;
    }
    total += d.games;
    totalSec += d.durationSec;
    const wr = d.wins / d.games;
    const wrC = WR_COLORS[wr < 0.4 ? 0 : wr < 0.55 ? 1 : wr < 0.75 ? 2 : 3];
    const lvl = d.games <= 1 ? 0 : d.games <= 3 ? 1 : d.games <= 6 ? 2 : 3;
    const mins = Math.round(d.durationSec / 60);
    cells.push({
      bg: wrC + CNT_ALPHA[lvl],
      tip:
        `${dateStr}\n` +
        `${L.actTime}${Math.floor(mins / 60)}${lang === "tr" ? "s " : "h "}${mins % 60}${lang === "tr" ? "dk" : "m"}\n` +
        `${L.actRecord}${d.wins} — ${d.games - d.wins}\n` +
        `${L.actWr}${lang === "tr" ? "%" : ""}${Math.round(wr * 100)}${lang === "tr" ? "" : "%"}`,
    });
  }

  const weekdays =
    lang === "tr"
      ? ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"]
      : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div style={card}>
      <div style={cardTitle}>{L.actTitle}</div>
      <div style={{ marginTop: 13, display: "flex", gap: 5 }}>
        <div
          style={{
            display: "grid",
            gridTemplateRows: "repeat(7,1fr)",
            gap: 3,
            paddingTop: 15,
          }}
        >
          {weekdays.map((wd) => (
            <div
              key={wd}
              style={{
                fontSize: 8,
                fontWeight: 700,
                color: "var(--faint2)",
                display: "flex",
                alignItems: "center",
                lineHeight: 1,
              }}
            >
              {wd}
            </div>
          ))}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${colCount},1fr)`,
              gap: 3,
              marginBottom: 4,
            }}
          >
            {monthLabels.map((am, i) => (
              <div
                key={i}
                style={{
                  fontSize: 8.5,
                  fontWeight: 800,
                  color: "var(--faint2)",
                  height: 11,
                  whiteSpace: "nowrap",
                  overflow: "visible",
                }}
              >
                {am}
              </div>
            ))}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateRows: "repeat(7,1fr)",
              gridAutoFlow: "column",
              gridAutoColumns: "1fr",
              gap: 3,
            }}
          >
            {cells.map((c, i) =>
              c.tip ? (
                <div
                  key={i}
                  {...textTipProps(c.tip)}
                  className="act-cell"
                  style={{
                    aspectRatio: "1",
                    borderRadius: 3,
                    background: c.bg,
                    cursor: "default",
                  }}
                />
              ) : (
                <div key={i} style={{ aspectRatio: "1", background: "transparent" }} />
              ),
            )}
          </div>
        </div>
      </div>
      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)" }}>
            {total} {L.actGames} · {Math.round(totalSec / 3600)} {L.actHours}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
            <span style={{ fontSize: 10, color: "var(--faint2)" }}>{L.actBad}</span>
            {WR_COLORS.map((c) => (
              <div key={c} style={{ width: 9, height: 9, borderRadius: 2.5, background: c }} />
            ))}
            <span style={{ fontSize: 10, color: "var(--faint2)" }}>{L.actGood}</span>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 3,
          }}
        >
          <span style={{ fontSize: 10, color: "var(--faint2)" }}>{L.actOne}</span>
          {["#8B857855", "#8B857888", "#8B8578BB", "#8B8578"].map((c) => (
            <div key={c} style={{ width: 9, height: 9, borderRadius: 2.5, background: c }} />
          ))}
          <span style={{ fontSize: 10, color: "var(--faint2)" }}>{L.actSeven}</span>
        </div>
      </div>
    </div>
  );
}
