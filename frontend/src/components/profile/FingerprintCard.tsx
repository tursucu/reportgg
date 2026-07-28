"use client";

import { useEffect, useState } from "react";
import { op } from "@/lib/graphql";
import type { Strings } from "@/lib/i18n";
import { hideTips, showTextTip } from "@/lib/tooltip";

// Parmak İzi + LP Reçetesi kartı (Overview sidebar). Radar SVG + arketip +
// kanıtlı reçete satırları. Veri yoksa kart hiç görünmez (dürüst sessizlik).

interface Axis { key: string; value: number }
interface RecipeRow { kind: string; wrA: number; wrB: number; nA: number; nB: number; extra: string }
interface FP { games: number; archetype: string; axes: Axis[]; recipes: RecipeRow[] }

const ORDER = ["aggression", "tempo", "objective", "discipline", "economy", "vision"];

function Radar({ axes, L }: { axes: Axis[]; L: Strings }) {
  const cx = 110, cy = 96, R = 70;
  const byKey = new Map(axes.map((a) => [a.key, a.value]));
  const pt = (i: number, r: number) => {
    const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
  };
  const poly = ORDER.map((k, i) => pt(i, (R * (byKey.get(k) ?? 0)) / 100).join(",")).join(" ");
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
      <polygon points={poly} fill="rgba(188,90,60,.25)" stroke="#BC5A3C" strokeWidth="2" />
      {ORDER.map((k, i) => {
        const [x, y] = pt(i, R + 16);
        const v = byKey.get(k) ?? 0;
        const [vx, vy] = pt(i, (R * v) / 100);
        const label = L[("ax_" + k) as keyof Strings] as string;
        const tip = {
          onMouseEnter: (e: React.MouseEvent<SVGElement>) =>
            showTextTip(e.currentTarget as unknown as HTMLElement, `${label}: ${v}/100`),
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

export default function FingerprintCard({
  name, tag, platform, L,
}: { name: string; tag: string; platform: string; L: Strings }) {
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

  return (
    <div style={{ background: "var(--card)", border: "1px solid var(--t08)", borderRadius: 16, padding: 18 }}>
      <div className="section-label" style={{ color: "var(--faint)" }}>{L.fpTitle}</div>
      {fp.games > 0 && (
        <>
          <Radar axes={fp.axes} L={L} />
          <div style={{ textAlign: "center", marginTop: 4 }}>
            <span style={{ fontSize: 13.5, fontWeight: 800, color: "#BC5A3C" }}>
              {(L[fp.archetype as keyof Strings] as string) ?? ""}
            </span>
            <span style={{ fontSize: 11, color: "var(--faint)", marginLeft: 6 }}>
              {fp.games} {L.games}
            </span>
          </div>
        </>
      )}
      {fp.recipes.length > 0 && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {fp.recipes.map((r) => (
            <div key={r.kind} style={{ fontSize: 12, lineHeight: 1.55, color: "var(--mut)" }}>
              ✦ {tplRecipe(r, L)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
