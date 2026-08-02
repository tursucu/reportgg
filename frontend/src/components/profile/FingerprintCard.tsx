"use client";

import { useEffect, useState } from "react";
import { op } from "@/lib/graphql";
import type { Strings } from "@/lib/i18n";
import { localePath } from "@/lib/locales";
import { hideTips, showTextTip } from "@/lib/tooltip";

// Parmak İzi + LP Reçetesi kartı (Overview sidebar). Radar SVG (+ kesikli
// tier-ortalaması benchmark katmanı) + arketip + kanıtlı reçete satırları +
// benchmark'a dayalı odak önerisi. Veri yoksa kart hiç görünmez (dürüst
// sessizlik); benchmark örneklemi yetersizse yalnız o katman gizlenir.

interface Axis { key: string; value: number }
interface RecipeRow { kind: string; wrA: number; wrB: number; nA: number; nB: number; extra: string }
interface Bench { tier: string; role: string; games: number; axes: Axis[] }
interface FP { games: number; archetype: string; axes: Axis[]; recipes: RecipeRow[]; benchmark: Bench | null }

const ORDER = ["aggression", "tempo", "objective", "discipline", "economy", "vision"];

function Radar({ axes, bench, benchLabel, L }: { axes: Axis[]; bench: Bench | null; benchLabel: string; L: Strings }) {
  const cx = 110, cy = 96, R = 70;
  const byKey = new Map(axes.map((a) => [a.key, a.value]));
  const pt = (i: number, r: number) => {
    const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
  };
  const poly = ORDER.map((k, i) => pt(i, (R * (byKey.get(k) ?? 0)) / 100).join(",")).join(" ");
  const benchByKey = new Map((bench?.axes ?? []).map((a) => [a.key, a.value]));
  const benchPoly = bench
    ? ORDER.map((k, i) => pt(i, (R * (benchByKey.get(k) ?? 0)) / 100).join(",")).join(" ")
    : null;
  const grid = [0.33, 0.66, 1].map((f) => ORDER.map((_, i) => pt(i, R * f).join(",")).join(" "));
  return (
    <svg viewBox="0 0 220 200" style={{ width: "100%", maxWidth: 260, margin: "0 auto", display: "block" }}>
      {grid.map((g, i) => (
        <polygon key={i} points={g} fill="none" stroke="var(--t10)" strokeWidth="1" />
      ))}
      {ORDER.map((_, i) => {
        const [x, y] = pt(i, R);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--t08)" strokeWidth="1" />;
      })}
      {benchPoly && (
        <polygon points={benchPoly} fill="none" stroke="var(--faint)"
          strokeWidth="1.5" strokeDasharray="4 3" opacity={0.85} />
      )}
      <polygon points={poly} fill="rgba(188,90,60,.25)" stroke="#BC5A3C" strokeWidth="2" />
      {ORDER.map((k, i) => {
        const [x, y] = pt(i, R + 16);
        const v = byKey.get(k) ?? 0;
        const bv = benchByKey.get(k);
        const [vx, vy] = pt(i, (R * v) / 100);
        const label = L[("ax_" + k) as keyof Strings] as string;
        const tipText = bv != null ? `${label}: ${v}/100 · ${benchLabel} ${bv}` : `${label}: ${v}/100`;
        const tip = {
          onMouseEnter: (e: React.MouseEvent<SVGElement>) =>
            showTextTip(e.currentTarget as unknown as HTMLElement, tipText),
          onMouseLeave: hideTips,
        };
        return (
          <g key={k}>
            <circle cx={vx} cy={vy} r={3} fill="#BC5A3C" />
            {/* görünmez geniş hedef: eksen ucu + köşe hover'ı tooltip verir */}
            <circle cx={vx} cy={vy} r={11} fill="transparent" style={{ cursor: "default" }} {...tip} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="middle" {...tip}
              style={{ fontSize: 9.5, fontWeight: 700, fill: "var(--faint)", cursor: "default" }}>
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function tplRecipe(r: RecipeRow, L: Strings): string {
  const t = (k: string) => L[k as keyof Strings] as string;
  switch (r.kind) {
    case "gameLength":
      return (r.extra === "short" ? t("rcShort") : t("rcLong"))
        .replace("{a}", String(r.wrA)).replace("{b}", String(r.wrB))
        .replace("{na}", String(r.nA)).replace("{nb}", String(r.nB));
    case "laningImpact":
      return t("rcLaning").replace("{a}", String(r.wrA)).replace("{b}", String(r.wrB))
        .replace("{na}", String(r.nA)).replace("{nb}", String(r.nB));
    case "sessionTilt":
      return t("rcTilt").replace("{a}", String(r.wrA)).replace("{b}", String(r.wrB));
    case "poolFocus":
      return t("rcPool").replace("{c}", r.extra).replace("{a}", String(r.wrA)).replace("{b}", String(r.wrB));
    default:
      return "";
  }
}

// prettyTier: "CHALLENGER" → "Challenger" (lejant/tooltip etiketi).
function prettyTier(t: string): string {
  return t.charAt(0) + t.slice(1).toLowerCase();
}

// focusAxis: benchmark'ın en belirgin (≥8 puan) altında kalan eksen — odak
// önerisi yalnız kanıt varken gösterilir (benchmark yoksa satır yok).
function focusAxis(axes: Axis[], bench: Bench): { key: string; d: number } | null {
  const byKey = new Map(bench.axes.map((a) => [a.key, a.value]));
  let best: { key: string; d: number } | null = null;
  for (const a of axes) {
    const bv = byKey.get(a.key);
    if (bv == null) continue;
    const d = bv - a.value;
    if (d >= 8 && (!best || d > best.d)) best = { key: a.key, d };
  }
  return best;
}

export default function FingerprintCard({
  name, tag, platform, L, lang,
}: { name: string; tag: string; platform: string; L: Strings; lang: string }) {
  const [fp, setFp] = useState<FP | null>(null);
  useEffect(() => {
    let alive = true;
    op<{ player: { player: { fingerprint: FP | null } | null } }>("playerFingerprint", {
      g: name, t: tag, r: platform,
    })
      .then((d) => { if (alive) setFp(d.player.player?.fingerprint ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [name, tag, platform]);

  if (!fp || (fp.games === 0 && fp.recipes.length === 0)) return null;

  const bench = fp.games > 0 ? fp.benchmark : null;
  const benchLabel = bench
    ? bench.tier === "ALL"
      ? (L.fpBenchAll as string)
      : (L.fpBenchAvg as string).replace("{tier}", prettyTier(bench.tier))
    : "";
  const focus = bench ? focusAxis(fp.axes, bench) : null;

  return (
    <div style={{ background: "var(--card)", border: "1px solid var(--t08)", borderRadius: 16, padding: 18 }}>
      <div className="section-label" style={{ color: "var(--faint)" }}>{L.fpTitle}</div>
      {fp.games > 0 && (
        <>
          <Radar axes={fp.axes} bench={bench} benchLabel={benchLabel} L={L} />
          <div style={{ textAlign: "center", marginTop: 4 }}>
            <span style={{ fontSize: 13.5, fontWeight: 800, color: "#BC5A3C" }}>
              {(L[fp.archetype as keyof Strings] as string) ?? ""}
            </span>
            <span style={{ fontSize: 11, color: "var(--faint)", marginLeft: 6 }}>
              {fp.games} {L.games}
            </span>
          </div>
          {bench && (
            <div
              style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 6, fontSize: 10.5, color: "var(--faint)", cursor: "default" }}
              onMouseEnter={(e) => showTextTip(e.currentTarget,
                (L.fpBenchTip as string).replace("{n}", bench.games.toLocaleString()))}
              onMouseLeave={hideTips}
            >
              <span>
                <span style={{ display: "inline-block", width: 14, height: 0, borderTop: "2px solid #BC5A3C", verticalAlign: "middle", marginRight: 5 }} />
                {L.fpBenchYou}
              </span>
              <span>
                <span style={{ display: "inline-block", width: 14, height: 0, borderTop: "2px dashed var(--faint)", verticalAlign: "middle", marginRight: 5 }} />
                {benchLabel}
              </span>
            </div>
          )}
        </>
      )}
      {(focus || fp.recipes.length > 0) && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {focus && (
            <div style={{ fontSize: 12, lineHeight: 1.55, color: "var(--mut)", fontWeight: 600 }}>
              ✦ {(L.fpFocus as string)
                .replace("{ax}", L[("ax_" + focus.key) as keyof Strings] as string)
                .replace("{d}", String(focus.d))}
            </div>
          )}
          {fp.recipes.map((r) => (
            <div key={r.kind} style={{ fontSize: 12, lineHeight: 1.55, color: "var(--mut)" }}>
              ✦ {tplRecipe(r, L)}
            </div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 10, textAlign: "right" }}>
        <a href={localePath(lang, "/lol/dna")}
          style={{ fontSize: 11, color: "var(--faint)", textDecoration: "underline", textUnderlineOffset: 3 }}>
          {L.fpHow}
        </a>
      </div>
    </div>
  );
}
