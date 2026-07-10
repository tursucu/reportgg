"use client";

/** Shared controls for the champions / tiers pages: lane icons+tabs, dropdowns. */

import { LANES, laneLabel, type LaneId } from "@/lib/champstats";
import type { Strings } from "@/lib/i18n";

export function LaneIcon({
  lane,
  size = 15,
}: {
  lane: LaneId;
  size?: number;
}) {
  const def = LANES.find((l) => l.id === lane) ?? LANES[0];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor">
      <path d={def.p1} />
      {def.p2 && <path d={def.p2} opacity=".35" />}
    </svg>
  );
}

export function LaneTabs({
  current,
  onPick,
  L,
  available,
}: {
  current: LaneId;
  onPick: (id: LaneId) => void;
  L: Strings;
  /** Gösterilecek lane'ler (op.gg deseni: örneklemi düşük roller segmentte
   * gizlenir; URL'den seçilmişse yine görünür). Boş = hepsi. */
  available?: LaneId[];
}) {
  const lanes = available
    ? LANES.filter((l) => l.id === "all" || l.id === current || available.includes(l.id))
    : LANES;
  return (
    <div
      style={{
        display: "flex",
        gap: 4,
        padding: 4,
        borderRadius: 12,
        background: "var(--t04)",
        border: "1px solid var(--t08)",
      }}
    >
      {lanes.map((l) => {
        const active = current === l.id;
        return (
          <div
            key={l.id}
            onClick={() => onPick(l.id)}
            title={laneLabel(l.id, L)}
            style={{
              width: 34,
              height: 30,
              borderRadius: 9,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              background: active ? "var(--ink)" : "var(--card)",
              color: active ? "var(--bg)" : "var(--faint)",
              border: `1px solid ${active ? "var(--ink)" : "var(--t12)"}`,
            }}
          >
            <LaneIcon lane={l.id} size={14} />
          </div>
        );
      })}
    </div>
  );
}

export interface DropItem {
  value: string;
  label: string;
}

export function Dropdown({
  label,
  items,
  current,
  open,
  onToggle,
  onPick,
  small = false,
}: {
  label: string;
  items: DropItem[];
  current: string;
  open: boolean;
  onToggle: () => void;
  onPick: (value: string) => void;
  small?: boolean;
}) {
  return (
    <div style={{ position: "relative", zIndex: 70 }}>
      <div
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: small ? 8 : 9,
          padding: small ? "7px 12px" : "9px 14px",
          borderRadius: small ? 10 : 11,
          background: "var(--card)",
          border: "1px solid var(--t12)",
          cursor: "pointer",
          fontSize: small ? 12.5 : 13,
          fontWeight: 700,
          color: "var(--sub)",
          minWidth: small ? 104 : 118,
          justifyContent: "space-between",
        }}
      >
        <span>{label}</span>
        <span
          style={{
            fontSize: small ? 8 : 9,
            color: "var(--faint)",
            transform: `rotate(${open ? 180 : 0}deg)`,
            transition: "transform .15s",
          }}
        >
          ▼
        </span>
      </div>
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            [small ? "right" : "left"]: 0,
            minWidth: "100%",
            background: "var(--card)",
            border: "1px solid var(--t12)",
            borderRadius: 12,
            boxShadow: "0 8px 24px rgba(0,0,0,.14)",
            padding: 5,
            zIndex: 80,
          }}
        >
          {items.map((it) => {
            const active = it.value === current;
            return (
              <div
                key={it.value}
                className="hover-t06"
                onClick={(e) => {
                  e.stopPropagation();
                  onPick(it.value);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "8px 11px",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: active ? 800 : 600,
                  color: active ? "var(--accent-text)" : "var(--sub)",
                  whiteSpace: "nowrap",
                }}
              >
                <span>{it.label}</span>
                <span style={{ fontSize: 11 }}>{active ? "✓" : ""}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Fixed overlay that closes any open dropdown on outside click. */
export function DropCloser({
  show,
  onClose,
}: {
  show: boolean;
  onClose: () => void;
}) {
  if (!show) return null;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60 }} />
  );
}
