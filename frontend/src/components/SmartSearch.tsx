"use client";

// Anlık arama kutusu. Veri mantığı lib/useSmartSearch.ts'te (üç yüzey paylaşır);
// burası sunum + klavye gezinmesi.
//
// İki varyant:
//  - "hero": 404 sayfası ve büyük yüzeyler — bölge seçici + Ara düğmesi.
//  - "nav" : üst çubuk — yalnız dar bir input, öneriler sağa hizalı açılır.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePrefs } from "@/lib/prefs";
import { tpl } from "@/lib/i18n";
import { addRecent, regionStore } from "@/lib/history";
import { riotIdToSlug, type RiotId } from "@/lib/riotid";
import { REGIONS, regionByPlatform } from "@/lib/regions";
import { useSmartSearch, type ChampHit, type PlayerHit } from "@/lib/useSmartSearch";
import {
  championIcon,
  nameColor,
  profileIcon,
  TIER_COLORS,
  tierLabel,
} from "@/lib/ddragon";

/** Bir arama sonucu satırına gitmek: geçmişe yaz, profile/şampiyona götür. */
export function goToPlayer(
  router: ReturnType<typeof useRouter>,
  p: { gameName: string; tagLine: string; region: string },
) {
  const slug = regionByPlatform(p.region)?.slug ?? p.region.toLowerCase();
  addRecent({ name: p.gameName, tag: p.tagLine, platform: slug });
  router.push(`/lol/${slug}/${riotIdToSlug({ name: p.gameName, tag: p.tagLine })}`);
}

const headStyle: React.CSSProperties = {
  padding: "9px 12px 5px",
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: ".06em",
  textTransform: "uppercase",
  color: "var(--faint)",
};

const rowStyle = (on: boolean): React.CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: 10,
  width: "100%",
  padding: "8px 10px",
  borderRadius: 10,
  border: "none",
  background: on ? "var(--t07)" : "transparent",
  cursor: "pointer",
  textAlign: "left",
  color: "inherit",
  textDecoration: "none",
});

/**
 * Öneri listesi — SmartSearch ve ana sayfa hero'su aynı listeyi çizer.
 * `active` tek düz liste üzerinde ilerler: şampiyonlar → sihirdarlar →
 * (varsa) "Ad#Tag profilini aç" satırı.
 */
export function SuggestionList({
  champs,
  players,
  parsed,
  platform,
  busy,
  active,
  setActive,
  onGoPlayer,
}: {
  champs: ChampHit[];
  players: PlayerHit[];
  parsed: RiotId | null;
  platform: string;
  busy: boolean;
  active: number;
  setActive: (i: number) => void;
  onGoPlayer: (p: { gameName: string; tagLine: string; region: string }) => void;
}) {
  const { L } = usePrefs();
  const region = regionByPlatform(platform);
  let idx = -1;

  const empty = champs.length === 0 && players.length === 0 && !parsed;

  return (
    <>
      {champs.length > 0 && <div style={headStyle}>{L.hsChampsHead}</div>}
      {champs.map((c) => {
        idx++;
        const i = idx;
        return (
          <Link
            key={c.id}
            href={`/lol/champions/${c.id}`}
            onMouseEnter={() => setActive(i)}
            style={rowStyle(i === active)}
          >
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                flex: "none",
                background: `${nameColor(c.id)} url('${championIcon(c.id)}') center/cover`,
              }}
            />
            <span style={{ fontSize: 14, fontWeight: 700 }}>{c.name}</span>
          </Link>
        );
      })}

      {players.length > 0 && <div style={headStyle}>{L.hsSummsHead}</div>}
      {players.map((p) => {
        idx++;
        const i = idx;
        const rg = regionByPlatform(p.region);
        const tint = p.tier ? TIER_COLORS[p.tier] ?? "var(--faint)" : "var(--faint)";
        return (
          <button
            key={p.puuid}
            type="button"
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()} // blur'dan önce tıklama kaybolmasın
            onClick={() => onGoPlayer(p)}
            title={tpl(L.hsOpenProfile, { name: p.gameName })}
            style={rowStyle(i === active)}
          >
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                flex: "none",
                background: `var(--t08) url('${profileIcon(p.profileIconId)}') center/cover`,
              }}
            />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: "block",
                  fontSize: 14,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {p.gameName}
                <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{p.tagLine}</span>
              </span>
              <span style={{ display: "block", fontSize: 11.5, color: tint, fontWeight: 700 }}>
                {p.tier
                  ? `${tierLabel(p.tier, p.division ?? undefined)} · ${p.leaguePoints ?? 0} LP`
                  : p.summonerLevel > 0
                    ? `Lv ${p.summonerLevel}`
                    : "—"}
              </span>
            </span>
            <span
              style={{
                minWidth: 38,
                padding: "2px 6px",
                borderRadius: 6,
                background: rg?.color ?? "#5C7A9E",
                fontSize: 9,
                fontWeight: 800,
                color: "#FBF9F4",
                textAlign: "center",
              }}
            >
              {rg?.code ?? p.region.toUpperCase()}
            </span>
          </button>
        );
      })}

      {/* Bilmediğimiz oyuncu: Ad#Tag verilmişse profil sayfasına gidilir,
          kimlik orada Riot'tan çözülür (soğuk profil akışı). */}
      {parsed &&
        (() => {
          idx++;
          const i = idx;
          return (
            <button
              type="button"
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onGoPlayer({ gameName: parsed.name, tagLine: parsed.tag, region: platform })}
              style={{ ...rowStyle(i === active), marginTop: 4, borderTop: "1px solid var(--t06)" }}
            >
              <span style={{ fontSize: 13.5, color: "var(--sub)" }}>
                {tpl(L.hsOpenProfile, { name: `${parsed.name}#${parsed.tag}` })}
                {region && <span style={{ color: "var(--faint)" }}> · {region.code}</span>}
              </span>
            </button>
          );
        })()}

      {empty && (
        <div style={{ padding: "24px 14px", textAlign: "center", fontSize: 13, color: "var(--faint)" }}>
          {busy ? L.hsSearching : L.hsNoResults}
        </div>
      )}
    </>
  );
}

export default function SmartSearch({
  variant = "hero",
  autoFocus = false,
  placeholder,
}: {
  variant?: "hero" | "nav";
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const { L, lang } = usePrefs();
  const router = useRouter();
  const nav = variant === "nav";

  const [q, setQ] = useState("");
  // Bölge tüm arama yüzeyleriyle ORTAK ve kalıcı (localStorage) — nav'ın
  // "hep EUW" davranışı buydu.
  const platform = useSyncExternalStore(
    regionStore.subscribe,
    regionStore.get,
    regionStore.getServer,
  );
  const setPlatform = regionStore.set;
  const [regionOpen, setRegionOpen] = useState(false);
  // Seçili satır sorguya BAĞLI tutulur (efektle sıfırlamak yerine türetilir):
  // yeni harfte seçim kendiliğinden ilk satıra döner.
  const [act, setAct] = useState({ q: "", i: 0 });
  const active = act.q === q ? act.i : 0;
  const setActive = (i: number) => setAct({ q, i });
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const { champs, players, busy, parsed } = useSmartSearch(q, lang, nav ? 3 : 4, nav ? 5 : 6);
  const region = regionByPlatform(platform)!;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const goPlayer = (p: { gameName: string; tagLine: string; region: string }) => {
    setQ("");
    goToPlayer(router, p);
  };

  const rows = useMemo(() => {
    const list: (() => void)[] = [];
    champs.forEach((c) =>
      list.push(() => {
        setQ("");
        router.push(`/lol/champions/${c.id}`);
      }),
    );
    players.forEach((p) => list.push(() => goPlayer(p)));
    if (parsed) {
      list.push(() => goPlayer({ gameName: parsed.name, tagLine: parsed.tag, region: platform }));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [champs, players, parsed?.name, parsed?.tag, platform]);

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setQ("");
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (rows.length === 0) return;
      e.preventDefault();
      setActive((active + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
      return;
    }
    if (e.key === "Enter") rows[active]?.();
  };

  const open = focused && q.trim().length > 0;

  return (
    <div style={{ width: "100%", position: "relative" }}>
      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          background: "var(--card)",
          border: `1px solid ${nav ? "var(--t12)" : "var(--t13)"}`,
          borderRadius: nav ? 10 : 16,
          boxShadow: nav ? "none" : "0 2px 10px var(--t05)",
        }}
      >
        {/* Bölge seçici her iki varyantta da var (nav'da dar): kullanıcı
            bildirimi — "nav kısmında regionlar eksik, seçim yok". */}
        {
          <div style={{ position: "relative" }}>
            <button
              type="button"
              onClick={() => setRegionOpen((v) => !v)}
              aria-label={L.hsRegion}
              style={{
                height: "100%",
                display: "flex",
                alignItems: "center",
                gap: nav ? 5 : 7,
                padding: nav ? "0 9px" : "0 16px",
                border: "none",
                borderRight: "1px solid var(--t08)",
                background: "transparent",
                borderRadius: nav ? "10px 0 0 10px" : "16px 0 0 16px",
                cursor: "pointer",
                fontFamily: "var(--font-karla), sans-serif",
                fontSize: nav ? 11.5 : 13.5,
                fontWeight: nav ? 800 : 700,
                letterSpacing: nav ? ".02em" : undefined,
                color: "var(--ink)",
                whiteSpace: "nowrap",
              }}
            >
              {region.code}
              <span style={{ fontSize: 7.5, color: "var(--faint)" }}>▼</span>
            </button>
            {regionOpen && (
              <>
                <div
                  onClick={() => setRegionOpen(false)}
                  style={{ position: "fixed", inset: 0, zIndex: 89 }}
                />
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 8px)",
                    left: 0,
                    width: 200,
                    maxHeight: 300,
                    overflowY: "auto",
                    background: "var(--card)",
                    border: "1px solid var(--t12)",
                    borderRadius: 14,
                    boxShadow: "0 10px 30px rgba(0,0,0,.16)",
                    padding: 6,
                    zIndex: 90,
                    textAlign: "left",
                  }}
                >
                  {REGIONS.map((rg) => (
                    <div
                      key={rg.slug}
                      onClick={() => {
                        setPlatform(rg.slug);
                        setRegionOpen(false);
                      }}
                      className="hover-t06"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "7px 10px",
                        borderRadius: 9,
                        cursor: "pointer",
                        fontSize: 13,
                        fontWeight: rg.slug === platform ? 800 : 600,
                        color: rg.slug === platform ? "var(--ink)" : "var(--sub)",
                      }}
                    >
                      <span
                        style={{
                          width: 30,
                          height: 19,
                          borderRadius: 5,
                          flex: "none",
                          background: rg.color,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 8.5,
                          fontWeight: 800,
                          color: "#FBF9F4",
                        }}
                      >
                        {rg.code}
                      </span>
                      <span>{rg.label}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        }

        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          onFocus={() => {
            clearTimeout(blurTimer.current);
            setFocused(true);
          }}
          onBlur={() => {
            blurTimer.current = setTimeout(() => setFocused(false), 150);
          }}
          placeholder={placeholder ?? (nav ? L.searchPh : L.searchPhBig)}
          aria-label={L.searchBtn}
          style={{
            flex: 1,
            minWidth: 0,
            // Bölge düğmesi soldan yer aldığı için nav girişi biraz daraldı;
            // kutu toplamı yaklaşık aynı kalıyor.
            width: nav ? 186 : undefined,
            border: "none",
            background: "transparent",
            padding: nav ? "8px 12px" : "14px 16px",
            fontFamily: "var(--font-karla), sans-serif",
            fontSize: nav ? 13.5 : 15,
            outline: "none",
            color: "var(--ink)",
          }}
        />

        {!nav && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => rows[active]?.()}
            className="hover-accent-dark"
            style={{
              margin: 8,
              padding: "0 22px",
              borderRadius: 11,
              border: "none",
              background: "#BC5A3C",
              color: "#FBF9F4",
              fontFamily: "var(--font-karla), sans-serif",
              fontWeight: 700,
              fontSize: 14.5,
              cursor: "pointer",
            }}
          >
            {L.searchBtn}
          </button>
        )}
      </div>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            left: nav ? "auto" : 0,
            right: 0,
            width: nav ? 320 : "auto",
            zIndex: 85,
            background: "var(--card)",
            border: "1px solid var(--t12)",
            borderRadius: 16,
            boxShadow: "0 12px 34px rgba(0,0,0,.16)",
            padding: "2px 6px 8px",
            maxHeight: 430,
            overflowY: "auto",
            textAlign: "left",
          }}
        >
          <SuggestionList
            champs={champs}
            players={players}
            parsed={parsed}
            platform={platform}
            busy={busy}
            active={active}
            setActive={setActive}
            onGoPlayer={goPlayer}
          />
        </div>
      )}
    </div>
  );
}
