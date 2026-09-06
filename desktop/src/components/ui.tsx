/** Paylaşılan küçük parçalar — Riftline kart/rozet dili. */
import type { CSSProperties, ReactNode } from "react";
import { championIcon, itemIcon, itemName, perkIcon, perkName, profileIcon, rankEmblem, shardIcon, spellIcon, spellName } from "../lib/dd";
import { TIER_COLORS, dec, pct, tierLabel, wrColor } from "../lib/format";

export function Card({
  children,
  style,
  pad = 16,
}: {
  children: ReactNode;
  style?: CSSProperties;
  pad?: number;
}) {
  return (
    <div className="card" style={{ padding: pad, ...style }}>
      {children}
    </div>
  );
}

export function SectionLabel({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="section-label" style={{ marginBottom: 10, ...style }}>
      {children}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="rowline" style={{ gap: 9, color: "var(--mut)" }}>
      <span className="spin" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function Loading({ label = "Yükleniyor…" }: { label?: string }) {
  return (
    <div className="empty">
      <Spinner label={label} />
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="empty">
      <div style={{ fontWeight: 700, color: "var(--sub)", marginBottom: 5 }}>{title}</div>
      {hint && <div style={{ fontSize: 13 }}>{hint}</div>}
    </div>
  );
}

export function ErrorNote({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="alert err" style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <span style={{ flex: 1 }}>{error}</span>
      {retry && (
        <button className="btn sm" onClick={retry}>
          Tekrar dene
        </button>
      )}
    </div>
  );
}

/** Bozuk/eksik varlıkta ikonu tamamen gizler — kırık resim simgesi çıkmasın. */
function hideOnError(e: { currentTarget: HTMLImageElement }) {
  e.currentTarget.style.visibility = "hidden";
}

export function ChampIcon({ id, size = 32, title }: { id: string; size?: number; title?: string }) {
  return (
    <img
      className="icon-sq"
      src={championIcon(id)}
      alt={id}
      title={title ?? id}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: Math.max(6, size / 3.4) }}
      onError={hideOnError}
    />
  );
}

export function ItemIcon({ id, size = 26 }: { id: number; size?: number }) {
  if (!id) {
    return (
      <span
        style={{ width: size, height: size, borderRadius: 7, background: "var(--t04)", display: "inline-block" }}
      />
    );
  }
  return (
    <img
      className="icon-sq"
      src={itemIcon(id)}
      alt={String(id)}
      title={itemName(id)}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: 7 }}
      onError={hideOnError}
    />
  );
}

export function PerkIcon({ id, size = 26 }: { id: number; size?: number }) {
  const src = perkIcon(id);
  if (!src) return null;
  return (
    <img
      src={src}
      alt={String(id)}
      title={perkName(id)}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: "50%" }}
      onError={hideOnError}
    />
  );
}

export function ShardIcon({ id, size = 20 }: { id: number; size?: number }) {
  const src = shardIcon(id);
  if (!src) return null;
  return (
    <img
      src={src}
      alt={String(id)}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: "50%", background: "var(--t06)" }}
      onError={hideOnError}
    />
  );
}

export function SpellIcon({ id, size = 24 }: { id: number; size?: number }) {
  const src = spellIcon(id);
  if (!src) return null;
  return (
    <img
      className="icon-sq"
      src={src}
      alt={String(id)}
      title={spellName(id)}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: 6 }}
      onError={hideOnError}
    />
  );
}

export function ProfileIcon({ id, size = 44 }: { id: number; size?: number }) {
  return (
    <img
      className="icon-rd"
      src={profileIcon(id)}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: "50%" }}
      onError={hideOnError}
    />
  );
}

export function RankEmblem({ tier, size = 44 }: { tier: string; size?: number }) {
  return (
    <img
      src={rankEmblem(tier)}
      alt={tier}
      width={size}
      height={size}
      style={{ width: size, height: size, objectFit: "contain" }}
      onError={hideOnError}
    />
  );
}

export function TierPill({ tier, rank }: { tier: string; rank?: string | null }) {
  return (
    <span
      className="pill"
      style={{ background: `${TIER_COLORS[tier] ?? "var(--faint)"}22`, color: TIER_COLORS[tier] ?? "var(--sub)" }}
    >
      {tierLabel(tier, rank)}
    </span>
  );
}

export function WinRate({ value, games }: { value: number; games?: number }) {
  return (
    <span className="num" style={{ color: wrColor(value), fontWeight: 700 }}>
      {pct(value)}
      {games !== undefined && (
        <span style={{ color: "var(--faint)", fontWeight: 500, marginLeft: 5, fontSize: 12 }}>
          {games}
        </span>
      )}
    </span>
  );
}

export function WrBar({ value }: { value: number }) {
  return (
    <div className="wr-bar" title={pct(value)}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: wrColor(value) }} />
    </div>
  );
}

export function Kda({ k, d, a }: { k: number; d: number; a: number }) {
  const ratio = d === 0 ? k + a : (k + a) / d;
  return (
    <span className="num">
      <b style={{ color: ratio >= 4 ? "var(--win)" : ratio < 2 ? "var(--loss)" : "var(--ink)" }}>
        {dec(ratio)}
      </b>
      <span style={{ color: "var(--faint)", marginLeft: 6, fontSize: 12 }}>
        {dec(k, 1)}/{dec(d, 1)}/{dec(a, 1)}
      </span>
    </span>
  );
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
}) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", padding: "5px 0" }}>
      <span
        onClick={() => onChange(!on)}
        style={{
          width: 34,
          height: 20,
          borderRadius: 999,
          background: on ? "var(--accent)" : "var(--t14)",
          position: "relative",
          transition: "background .15s",
          flex: "none",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: on ? 16 : 2,
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: "#fbf9f4",
            transition: "left .15s",
          }}
        />
      </span>
      <span style={{ fontWeight: 500 }}>{label}</span>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button
          key={o.value}
          className={o.value === value ? "on" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
