"use client";

/**
 * Riftline tooltip engine — fixed-position, body-level tooltips that escape
 * overflow:hidden ancestors (ported from the prototype's componentDidMount).
 *
 * 1. Text tooltip: black rounded box + 45°-rotated arrow, opens above the
 *    target; flips below when there is no room under the 62px sticky nav.
 * 2. Item tooltip: rich LoL-style card fed by Data Dragon item.json,
 *    cached per locale.
 * Both hide on scroll.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { assetBase, ddPatch, itemIcon } from "./ddragon";
import { localeDef } from "./locales";

// --- module-level dispatcher so any component can trigger tooltips ---

type TipState =
  | { kind: "text"; target: DOMRect; text: string }
  | { kind: "item"; target: DOMRect; itemId: number; locale: string }
  | null;

let setTipState: ((s: TipState) => void) | null = null;

export function showTextTip(el: HTMLElement, text: string) {
  setTipState?.({ kind: "text", target: el.getBoundingClientRect(), text });
}

export function showItemTip(el: HTMLElement, itemId: number, lang: string) {
  setTipState?.({
    kind: "item",
    target: el.getBoundingClientRect(),
    itemId,
    locale: localeDef(lang).dd,
  });
}

export function hideTips() {
  setTipState?.(null);
}

// --- item.json cache (one fetch per locale) ---

interface ItemData {
  name: string;
  description: string;
  plaintext?: string;
  gold: { total: number; base: number };
}

const itemCache = new Map<string, Promise<Record<string, ItemData>>>();

/** Tooltip dışı okumalar (situational item detayı) aynı cache'i kullanır. */
export function getItemData(
  itemId: number,
  lang: string,
): Promise<ItemData | null> {
  return loadItems(localeDef(lang).dd)
    .then((d) => d[String(itemId)] ?? null)
    .catch(() => null);
}

function loadItems(locale: string): Promise<Record<string, ItemData>> {
  let p = itemCache.get(locale);
  if (!p) {
    p = fetch(
      // Kendi aynamızdan (app/dd): Cloudflare edge'de önbelleklenir, ~1MB'lık
      // item.json her ziyaretçi için Riot CDN'ine gitmez.
      `${assetBase()}/${ddPatch()}/data/${locale}/item.json`,
    )
      .then((r) => r.json())
      .then((j) => j.data as Record<string, ItemData>);
    itemCache.set(locale, p);
  }
  return p;
}

// --- the layer component (mounted once in layout) ---

const NAV_SAFE = 70; // sticky header 62px + margin

export default function TooltipLayer() {
  const [tip, setTip] = useState<TipState>(null);
  const [item, setItem] = useState<ItemData | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    below: boolean;
    arrowLeft: number;
  } | null>(null);

  useEffect(() => {
    setTipState = setTip;
    return () => {
      setTipState = null;
    };
  }, []);

  // Fetch item data when an item tip opens.
  useEffect(() => {
    if (tip?.kind !== "item") {
      setItem(null);
      return;
    }
    let alive = true;
    loadItems(tip.locale).then((data) => {
      if (alive) setItem(data[String(tip.itemId)] ?? null);
    });
    return () => {
      alive = false;
    };
  }, [tip]);

  // Hide on scroll (capture phase catches inner scrollers too).
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [tip]);

  // Position after render, once dimensions are known.
  useLayoutEffect(() => {
    if (!tip || !boxRef.current) {
      setPos(null);
      return;
    }
    const box = boxRef.current.getBoundingClientRect();
    const t = tip.target;
    const targetCx = t.left + t.width / 2;

    const below = t.top - box.height - 12 < NAV_SAFE;
    const top = below ? t.bottom + 10 : t.top - box.height - 10;
    let left = targetCx - box.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - box.width - 8));
    const arrowLeft = Math.max(
      10,
      Math.min(targetCx - left - 5.5, box.width - 21),
    );
    setPos({ left, top, below, arrowLeft });
  }, [tip, item]);

  if (!tip) return null;

  const style: React.CSSProperties = {
    position: "fixed",
    left: pos?.left ?? -9999,
    top: pos?.top ?? -9999,
    zIndex: 400,
    pointerEvents: "none",
    visibility: pos ? "visible" : "hidden",
  };

  if (tip.kind === "text") {
    return (
      <div
        ref={boxRef}
        style={{
          ...style,
          background: "#211E18",
          color: "#FBF9F4",
          padding: "6px 10px",
          borderRadius: 8,
          fontSize: 11.5,
          fontWeight: 700,
          fontFamily: "var(--font-karla), sans-serif",
          // çok satırlı tooltip'ler (sparkline/heatmap/rank) \n ile gelir
          whiteSpace: tip.text.includes("\n") ? "pre-line" : "nowrap",
          lineHeight: 1.5,
          textAlign: tip.text.includes("\n") ? "left" : "center",
          boxShadow: "0 8px 22px rgba(0,0,0,.28)",
        }}
      >
        {tip.text}
        <div
          style={{
            position: "absolute",
            width: 9,
            height: 9,
            background: "#211E18",
            transform: "rotate(45deg)",
            left: pos?.arrowLeft ?? 9,
            ...(pos?.below ? { top: -4 } : { bottom: -4 }),
          }}
        />
      </div>
    );
  }

  // Item tooltip
  return (
    <div
      ref={boxRef}
      id="rl-item-tip"
      style={{
        ...style,
        width: 272,
        background: "#17140E",
        border: "1px solid rgba(232,179,75,.28)",
        borderRadius: 10,
        padding: "13px 15px",
        boxShadow: "0 14px 34px rgba(0,0,0,.45)",
        fontFamily: "var(--font-karla), sans-serif",
        color: "#E6E1D6",
        fontSize: 12,
        lineHeight: 1.55,
      }}
    >
      {item ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 7,
                flex: "none",
                background: `url('${itemIcon(tip.itemId)}') center/cover`,
              }}
            />
            <div style={{ color: "#E8B34B", fontWeight: 800, fontSize: 13.5 }}>
              {item.name}
            </div>
          </div>
          <div
            className="rl-it-desc"
            style={{ marginTop: 9 }}
            dangerouslySetInnerHTML={{ __html: item.description }}
          />
          <div style={{ marginTop: 10, color: "#E8B34B", fontWeight: 800 }}>
            Cost: {item.gold.total}
            {item.gold.base !== item.gold.total ? ` (${item.gold.base})` : ""}
          </div>
        </>
      ) : (
        <div style={{ color: "#8B8578" }}>…</div>
      )}
      <div
        style={{
          position: "absolute",
          width: 11,
          height: 11,
          background: "#17140E",
          transform: "rotate(45deg)",
          left: pos?.arrowLeft ?? 9,
          ...(pos?.below
            ? {
                top: -6,
                borderLeft: "1px solid rgba(232,179,75,.28)",
                borderTop: "1px solid rgba(232,179,75,.28)",
              }
            : {
                bottom: -6,
                borderRight: "1px solid rgba(232,179,75,.28)",
                borderBottom: "1px solid rgba(232,179,75,.28)",
              }),
        }}
      />
    </div>
  );
}

// --- convenience prop builders ---

export function textTipProps(text: string) {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) =>
      showTextTip(e.currentTarget, text),
    onMouseLeave: hideTips,
  };
}

export function itemTipProps(itemId: number, lang: string) {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) =>
      showItemTip(e.currentTarget, itemId, lang),
    onMouseLeave: hideTips,
  };
}
