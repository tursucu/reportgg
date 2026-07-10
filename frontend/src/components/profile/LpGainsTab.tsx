"use client";

/**
 * LP Gains tab — ported from the design handoff (report.gg.dc.html: lpVals +
 * "LP Gains" screen). Real data: the player's ranked-solo matches whose LP
 * effect was attributed (subject.lp). 7/14/30-day range pills, 4 stat cards,
 * the main tier-banded LP chart (win dots in tier color, loss dots rust,
 * promotion dots gold-ringed), a net-LP-by-day bar chart and a data-driven
 * insights card.
 */

import { useEffect, useMemo, useState } from "react";
import { op, type LpChange, type PlayerResult } from "@/lib/graphql";
import { absDivLabel, rankAbs, TIER_COLORS, tierLabel } from "@/lib/ddragon";
import { textTipProps } from "@/lib/tooltip";
import type { Strings } from "@/lib/i18n";

interface LpGame {
  ts: number; // gameEndTs ms
  champion: string;
  win: boolean;
  lp: LpChange;
  abs: number;
}

const card: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--t08)",
  borderRadius: 16,
};
const secTitle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: ".05em",
  textTransform: "uppercase",
  color: "var(--faint)",
};

export default function LpGainsTab({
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
  const [games, setGames] = useState<LpGame[] | null>(null);
  const [range, setRange] = useState<7 | 14 | 30>(14);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await op<{ player: PlayerResult }>("lpGains", {
          g: name,
          t: tag,
          r: platform,
        });
        if (!alive) return;
        const items = data.player.player?.matches?.items ?? [];
        setGames(
          items
            .filter((m) => m.subject?.lp)
            .map((m) => {
              const lp = m.subject!.lp!;
              return {
                ts: m.gameEndTs,
                champion: m.subject!.championName,
                win: m.subject!.win,
                lp,
                abs: rankAbs(lp.afterTier, lp.afterRank, lp.afterLp),
              };
            })
            .reverse(), // eskiden yeniye
        );
      } catch {
        if (alive) setGames([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [name, tag, platform]);

  const locale = lang === "tr" ? "tr-TR" : "en-US";
  const dayLabel = (ts: number) =>
    new Date(ts).toLocaleDateString(locale, { day: "numeric", month: "short" });

  const view = useMemo(() => {
    if (!games) return null;
    const cutoff = Date.now() - range * 86400000;
    const series = games.filter((g) => g.ts >= cutoff);
    if (series.length < 2) return { series };

    const startAbs = rankAbs(
      series[0].lp.beforeTier,
      series[0].lp.beforeRank,
      series[0].lp.beforeLp,
    );
    const vals = series.map((g) => g.abs).concat([startAbs]);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    lo = Math.floor((lo - 12) / 25) * 25;
    hi = Math.ceil((hi + 12) / 25) * 25;
    const Y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
    const X = (i: number) => (series.length === 1 ? 50 : (i / (series.length - 1)) * 100);

    let path = "";
    series.forEach((g, i) => {
      path += `${i ? " L " : "M "}${X(i).toFixed(2)} ${Y(g.abs).toFixed(2)}`;
    });

    const winTxt = L.lpWinDot;
    const lossTxt = L.lpLossDot;
    const dots = series.map((g, i) => {
      const promo = g.lp.promoted;
      const d = { color: TIER_COLORS[g.lp.afterTier] ?? "#4F8A83" };
      const change = g.lp.promoted
        ? `${L.promoted}!`
        : g.lp.demoted
          ? L.demoted
          : g.lp.diff != null
            ? `${g.lp.diff > 0 ? "+" : ""}${g.lp.diff} LP`
            : "—";
      return {
        x: X(i),
        y: Y(g.abs),
        bg: g.win ? d.color : "var(--loss)",
        ring: promo ? "2.5px solid #9A7A4F" : "2px solid var(--card)",
        tip:
          `${dayLabel(g.ts)} · ${g.champion} · ${g.win ? winTxt : lossTxt} ${change}\n` +
          `→ ${tierLabel(g.lp.afterTier, g.lp.afterRank)} ${g.lp.afterLp} LP` +
          (promo ? ` · ${L.lpPromo.toUpperCase()}!` : ""),
      };
    });

    // division bands + gradient (tier renkleri)
    const dLo = Math.floor(lo / 100);
    const dHi = Math.floor((hi - 1) / 100);
    const bands: { top: string; h: string; bg: string; name: string }[] = [];
    const stops: { off: string; c: string }[] = [];
    for (let dv = dHi; dv >= dLo; dv--) {
      const d = absDivLabel(dv * 100);
      const yTop = Y(Math.min(hi, (dv + 1) * 100));
      const yBot = Y(Math.max(lo, dv * 100));
      bands.push({
        top: yTop.toFixed(2),
        h: (yBot - yTop).toFixed(2),
        bg: d.color,
        name: d.label,
      });
      stops.push({ off: ((yTop + yBot) / 2 / 100).toFixed(3), c: d.color });
    }

    const grid: { top: string; color: string; label: string; labelC: string }[] = [];
    for (let v = lo; v <= hi; v += 25) {
      const isDiv = v % 100 === 0;
      if (!isDiv && hi - lo > 150) continue;
      grid.push({
        top: Y(v).toFixed(2),
        color: isDiv ? "rgba(154,122,79,.4)" : "var(--t08)",
        label: isDiv
          ? v >= 2800
            ? `${absDivLabel(v).label} LP` // apex: "M 500 LP"
            : `${absDivLabel(v).label} 0 LP`
          : `${v % 100} LP`,
        labelC: isDiv ? "#9A7A4F" : "var(--faint2)",
      });
    }

    const wins = series.filter((g) => g.win).length;
    const losses = series.length - wins;
    const net = series[series.length - 1].abs - startAbs;
    const winDiffs = series.filter((g) => g.win && g.lp.diff != null).map((g) => g.lp.diff!);
    const lossDiffs = series.filter((g) => !g.win && g.lp.diff != null).map((g) => g.lp.diff!);
    const avgW = winDiffs.length
      ? Math.round(winDiffs.reduce((a, b) => a + b, 0) / winDiffs.length)
      : 0;
    const avgL = lossDiffs.length
      ? Math.round(lossDiffs.reduce((a, b) => a + b, 0) / lossDiffs.length)
      : 0;

    // net LP by day
    const byDay = new Map<string, number>();
    series.forEach((g) => {
      const key = new Date(g.ts).toISOString().slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + (g.lp.diff ?? 0));
    });
    const maxAbs = Math.max(12, ...[...byDay.values()].map((v) => Math.abs(v)));
    const bars: { top: string; h: string; bg: string; tip: string }[] = [];
    for (let d = range - 1; d >= 0; d--) {
      const ts = Date.now() - d * 86400000;
      const key = new Date(ts).toISOString().slice(0, 10);
      const v = byDay.get(key) ?? 0;
      const hPct = (Math.abs(v) / maxAbs) * 48;
      bars.push({
        top: v >= 0 ? (50 - hPct).toFixed(1) : "50",
        h: Math.max(v === 0 ? 1 : 4, hPct).toFixed(1),
        bg: v > 0 ? "var(--win)" : v < 0 ? "var(--loss)" : "var(--t12)",
        tip: `${dayLabel(ts)} · ${v > 0 ? "+" : ""}${v} LP`,
      });
    }

    const cur = series[series.length - 1];
    const promoCount = series.filter((g) => g.lp.promoted).length;
    const dayNets = [...byDay.entries()].sort((a, b) => b[1] - a[1]);
    const bestDay = dayNets[0];
    const worstDay = dayNets[dayNets.length - 1];
    const insights: string[] = [];
    if (avgW && avgL) {
      insights.push(
        lang === "tr"
          ? `Kazandığında ortalama +${avgW} LP alıyorsun, kaybettiğinde ${avgL} — makas ${avgW + avgL >= 0 ? "pozitif" : "negatif"}.`
          : `You gain +${avgW} LP on wins vs ${avgL} on losses — a ${avgW + avgL >= 0 ? "positive" : "negative"} spread.`,
      );
    }
    if (bestDay && worstDay && bestDay[0] !== worstDay[0]) {
      insights.push(
        lang === "tr"
          ? `En iyi günün ${dayLabel(Date.parse(bestDay[0]))} (+${bestDay[1]} LP), en kötüsü ${dayLabel(Date.parse(worstDay[0]))} (${worstDay[1]} LP).`
          : `Your best day was ${dayLabel(Date.parse(bestDay[0]))} (+${bestDay[1]} LP); the worst ${dayLabel(Date.parse(worstDay[0]))} (${worstDay[1]} LP).`,
      );
    }
    if (promoCount > 0) {
      insights.push(
        lang === "tr"
          ? `Bu aralıkta ${promoCount} terfi aldın — mevcut kademe: ${tierLabel(cur.lp.afterTier, cur.lp.afterRank)}.`
          : `${promoCount} promotion${promoCount > 1 ? "s" : ""} in this range — now ${tierLabel(cur.lp.afterTier, cur.lp.afterRank)}.`,
      );
    } else {
      const need = 100 - cur.lp.afterLp;
      if (need > 0 && avgW > 0) {
        insights.push(
          lang === "tr"
            ? `Bir sonraki kademeye ${need} LP var — bu tempoda ~${Math.ceil(need / avgW)} net galibiyet yeter.`
            : `${need} LP to the next division — about ${Math.ceil(need / avgW)} net wins at your current pace.`,
        );
      }
    }

    return {
      series,
      path,
      dots,
      bands,
      stops,
      grid,
      bars,
      stats: [
        {
          label: L.lpCurrent,
          value: `${tierLabel(cur.lp.afterTier, cur.lp.afterRank)} · ${cur.lp.afterLp}`,
          sub: "LP",
          c: "var(--ink)",
        },
        {
          label: L.lpNet,
          value: `${net > 0 ? "+" : ""}${net}`,
          sub: "LP",
          c: net >= 0 ? "var(--win)" : "var(--loss)",
        },
        {
          label: L.lpRecord,
          value: `${wins}W ${losses}L`,
          sub: `${Math.round((wins / series.length) * 100)}%`,
          c: "var(--ink)",
        },
        {
          label: L.lpAvg,
          value: `+${avgW} / ${avgL}`,
          sub: "LP",
          c: "var(--ink)",
        },
      ],
      xStart: dayLabel(series[0].ts),
      xMid: dayLabel(series[Math.floor(series.length / 2)].ts),
      insights,
      barGap: range > 14 ? 2 : 5,
    };
  }, [games, range, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const ranges: [7 | 14 | 30, string][] = [
    [7, L.lpD7],
    [14, L.lpD14],
    [30, L.lpD30],
  ];

  return (
    <div style={{ marginTop: 20 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBottom: 16,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 6 }}>
          {ranges.map(([d, label]) => (
            <div
              key={d}
              onClick={() => setRange(d)}
              style={{
                padding: "6px 14px",
                borderRadius: 9,
                fontSize: 12.5,
                fontWeight: 800,
                cursor: "pointer",
                background: range === d ? "var(--ink)" : "var(--card)",
                color: range === d ? "var(--bg)" : "var(--faint)",
                border: `1px solid ${range === d ? "var(--ink)" : "var(--t12)"}`,
              }}
            >
              {label}
            </div>
          ))}
        </div>
        <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--faint)" }}>
          {L.lpHint}
        </span>
      </div>

      {!view ? (
        <div style={{ ...card, padding: 32, textAlign: "center", color: "var(--mut)" }}>…</div>
      ) : !("path" in view) || !view.path ? (
        <div
          style={{
            ...card,
            border: "1px dashed var(--t18)",
            padding: "48px 32px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 24 }}>📈</div>
          <div
            style={{
              marginTop: 12,
              fontSize: 14,
              lineHeight: 1.6,
              color: "var(--mut)",
              maxWidth: 420,
              margin: "12px auto 0",
            }}
          >
            {L.lpEmpty}
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))",
              gap: 12,
            }}
          >
            {view.stats!.map((s2, i) => (
              <div key={i} style={{ ...card, padding: "15px 18px" }}>
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    letterSpacing: ".05em",
                    textTransform: "uppercase",
                    color: "var(--faint)",
                  }}
                >
                  {s2.label}
                </div>
                <div
                  style={{ marginTop: 7, display: "flex", alignItems: "baseline", gap: 7 }}
                >
                  <span
                    style={{
                      fontFamily: "var(--font-lora), serif",
                      fontSize: 23,
                      fontWeight: 600,
                      color: s2.c,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {s2.value}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)" }}>
                    {s2.sub}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Ana grafik */}
          <div style={{ ...card, marginTop: 14, padding: 22 }}>
            <div
              style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}
            >
              <div style={secTitle}>{L.lpChartTitle}</div>
              <div
                style={{
                  display: "flex",
                  gap: 14,
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "var(--faint)",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span
                    style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--win)" }}
                  />
                  {L.lpWinDot}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span
                    style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--loss)" }}
                  />
                  {L.lpLossDot}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      border: "2px solid #9A7A4F",
                      boxSizing: "border-box",
                    }}
                  />
                  {L.lpPromo}
                </span>
              </div>
            </div>
            <div style={{ marginTop: 18, position: "relative", height: 300 }}>
              {view.bands!.map((b, i) => (
                <div key={`b${i}`}>
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: `${b.top}%`,
                      height: `${b.h}%`,
                      background: b.bg,
                      opacity: 0.07,
                      borderRadius: 4,
                    }}
                  />
                  <span
                    style={{
                      position: "absolute",
                      left: 6,
                      top: `calc(${b.top}% + 5px)`,
                      fontSize: 10,
                      fontWeight: 800,
                      letterSpacing: ".04em",
                      textTransform: "uppercase",
                      color: b.bg,
                      opacity: 0.75,
                    }}
                  >
                    {b.name}
                  </span>
                </div>
              ))}
              {view.grid!.map((g, i) => (
                <div
                  key={`g${i}`}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: `${g.top}%`,
                    borderTop: `1px dashed ${g.color}`,
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      right: 0,
                      top: -17,
                      fontSize: 10.5,
                      fontWeight: 800,
                      color: g.labelC,
                      background: "var(--card)",
                      padding: "0 4px",
                    }}
                  >
                    {g.label}
                  </span>
                </div>
              ))}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  overflow: "visible",
                }}
              >
                <defs>
                  <linearGradient id="lp-main-grad" x1="0" y1="0" x2="0" y2="1">
                    {view.stops!.map((s2, i) => (
                      <stop key={i} offset={s2.off} stopColor={s2.c} />
                    ))}
                  </linearGradient>
                </defs>
                <path
                  d={view.path}
                  fill="none"
                  stroke="url(#lp-main-grad)"
                  strokeWidth={2.5}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </svg>
              {view.dots!.map((d, i) => (
                <div
                  key={`d${i}`}
                  {...textTipProps(d.tip)}
                  className="lp-dot"
                  style={{
                    position: "absolute",
                    left: `calc(${d.x.toFixed(2)}% - 6px)`,
                    top: `calc(${d.y.toFixed(2)}% - 6px)`,
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    background: d.bg,
                    border: d.ring,
                    cursor: "default",
                    boxSizing: "border-box",
                  }}
                />
              ))}
            </div>
            <div
              style={{
                marginTop: 10,
                display: "flex",
                justifyContent: "space-between",
                fontSize: 11,
                fontWeight: 700,
                color: "var(--faint2)",
              }}
            >
              <span>{view.xStart}</span>
              <span>{view.xMid}</span>
              <span>{L.lpToday}</span>
            </div>
          </div>

          {/* Net LP / gün + insights */}
          <div
            style={{
              marginTop: 14,
              display: "grid",
              gridTemplateColumns: "1.35fr 1fr",
              gap: 14,
              alignItems: "start",
            }}
          >
            <div style={{ ...card, padding: "20px 22px" }}>
              <div style={secTitle}>{L.lpDailyTitle}</div>
              <div
                style={{
                  marginTop: 16,
                  display: "flex",
                  alignItems: "flex-end",
                  gap: view.barGap,
                  height: 130,
                  paddingBottom: 1,
                  borderBottom: "1px solid var(--t08)",
                  position: "relative",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: "50%",
                    borderTop: "1px dashed var(--t12)",
                  }}
                />
                {view.bars!.map((b, i) => (
                  <div
                    key={i}
                    {...textTipProps(b.tip)}
                    style={{ flex: 1, position: "relative", height: "100%", cursor: "default" }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        left: "15%",
                        right: "15%",
                        top: `${b.top}%`,
                        height: `${b.h}%`,
                        borderRadius: 4,
                        background: b.bg,
                      }}
                    />
                  </div>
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
                <span>{view.xStart}</span>
                <span>{L.lpToday}</span>
              </div>
            </div>
            {view.insights!.length > 0 && (
              <div
                style={{
                  background: "var(--coach-bg, #F6E9E2)",
                  border: "1px solid rgba(188,90,60,.22)",
                  borderRadius: 16,
                  padding: "20px 22px",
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
                  ✦ {L.lpCoachTitle}
                </div>
                <div
                  style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}
                >
                  {view.insights!.map((t, i) => (
                    <div key={i} style={{ fontSize: 13, lineHeight: 1.6, color: "var(--sub)" }}>
                      {t}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
