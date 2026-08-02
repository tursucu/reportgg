"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { usePrefs } from "@/lib/prefs";
import { REGIONS, regionByPlatform } from "@/lib/regions";
import { riotIdToSlug } from "@/lib/riotid";
import { useSmartSearch } from "@/lib/useSmartSearch";
import { SuggestionList, goToPlayer } from "@/components/SmartSearch";
import {
  addRecent,
  getFavorites,
  getRecents,
  isFavorite,
  regionStore,
  removeFavorite,
  removeRecent,
  toggleFavorite,
  type SearchEntry,
} from "@/lib/history";

export default function Home() {
  const { L, lang } = usePrefs();
  const router = useRouter();

  // Bölge seçimi nav kutusuyla ORTAK ve kalıcı (lib/history regionStore) —
  // burada TR seçip nav'da yine EUW'de aramak kullanıcıyı şaşırtıyordu.
  const platform = useSyncExternalStore(
    regionStore.subscribe,
    regionStore.get,
    regionStore.getServer,
  );
  const setPlatform = regionStore.set;
  const [regionOpen, setRegionOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [focused, setFocused] = useState(false);
  const [tab, setTab] = useState<"recent" | "fav">("recent");
  const [entries, setEntries] = useState<SearchEntry[]>([]);
  const [, forceUpdate] = useState(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = (t: "recent" | "fav") =>
    setEntries(t === "recent" ? getRecents() : getFavorites());

  useEffect(() => {
    refresh(tab);
  }, [tab, focused]);

  const region = regionByPlatform(platform)!;

  const go = (e: SearchEntry) => {
    addRecent(e);
    router.push(`/lol/${e.platform}/${riotIdToSlug({ name: e.name, tag: e.tag })}`);
  };

  // Anlık öneriler (şampiyon + sunucudan sihirdar) — kutu boşken geçmiş/
  // favoriler paneli, yazarken sonuç paneli açılır.
  const { champs, players, busy, parsed } = useSmartSearch(search, lang);
  // Seçili satır sorguya bağlı: yeni harfte kendiliğinden ilk satıra döner
  // (efektle sıfırlamak zincirleme render doğurur).
  const [act, setAct] = useState({ q: "", i: 0 });
  const active = act.q === search ? act.i : 0;
  const setActive = (i: number) => setAct({ q: search, i });

  const rows = useMemo(() => {
    const list: (() => void)[] = [];
    champs.forEach((c) => list.push(() => router.push(`/lol/champions/${c.id}`)));
    players.forEach((p) => list.push(() => goToPlayer(router, p)));
    if (parsed) list.push(() => go({ name: parsed.name, tag: parsed.tag, platform }));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [champs, players, parsed?.name, parsed?.tag, platform]);

  const submit = () => rows[active]?.();

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (rows.length === 0) return;
      e.preventDefault();
      setActive((active + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
      return;
    }
    if (e.key === "Enter") submit();
  };

  const showIdle = focused && !search.trim();
  const showHits = focused && search.trim().length > 0;

  const features = [
    { glyph: "◆", tint: "#BC5A3C", title: L.f1t, body: L.f1b },
    { glyph: "▲", tint: "#4E7A62", title: L.f2t, body: L.f2b },
    { glyph: "✎", tint: "#8A6B8F", title: L.f3t, body: L.f3b },
  ];

  return (
    <main
      style={{
        maxWidth: 760,
        margin: "0 auto",
        padding: "96px 24px 80px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
      }}
    >
      <h1
        style={{
          fontFamily: "var(--font-lora), serif",
          fontSize: 46,
          fontWeight: 600,
          letterSpacing: "-.02em",
          textAlign: "center",
          lineHeight: 1.15,
          margin: 0,
        }}
      >
        {L.heroTitle}
      </h1>
      <div
        style={{
          marginTop: 14,
          fontSize: 16.5,
          color: "var(--mut)",
          textAlign: "center",
          maxWidth: 460,
          lineHeight: 1.55,
        }}
      >
        {L.heroSub}
      </div>

      {/* Search box */}
      <div style={{ marginTop: 38, width: "100%", maxWidth: 640, position: "relative" }}>
        <div
          style={{
            display: "flex",
            alignItems: "stretch",
            background: "var(--card)",
            border: "1px solid var(--t13)",
            borderRadius: 16,
            boxShadow: "0 2px 10px var(--t05)",
            overflow: "visible",
          }}
        >
          {/* Region selector */}
          <div style={{ position: "relative" }}>
            <div
              onClick={() => setRegionOpen(!regionOpen)}
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 2,
                padding: "11px 18px",
                cursor: "pointer",
                borderRight: "1px solid var(--t08)",
                minWidth: 118,
                borderRadius: "16px 0 0 16px",
              }}
            >
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: ".05em",
                  textTransform: "uppercase",
                  color: "var(--faint)",
                }}
              >
                {L.hsRegion}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                  {region.code}
                </span>
                <span
                  style={{
                    fontSize: 8,
                    color: "var(--faint)",
                    transform: `rotate(${regionOpen ? 180 : 0}deg)`,
                    transition: "transform .15s",
                  }}
                >
                  ▼
                </span>
              </div>
            </div>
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
                    width: 190,
                    background: "var(--card)",
                    border: "1px solid var(--t12)",
                    borderRadius: 14,
                    boxShadow: "0 10px 30px rgba(0,0,0,.16)",
                    padding: 6,
                    zIndex: 90,
                  }}
                >
                  {REGIONS.map((rg) => {
                    const sel = rg.slug === platform;
                    return (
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
                          padding: "8px 11px",
                          borderRadius: 9,
                          cursor: "pointer",
                          fontSize: 13,
                          fontWeight: sel ? 800 : 600,
                          color: sel ? "var(--ink)" : "var(--sub)",
                        }}
                      >
                        <span
                          style={{
                            width: 30,
                            height: 19,
                            borderRadius: 5,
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
                        <span style={{ flex: 1 }}>{rg.label}</span>
                        <span style={{ fontSize: 11 }}>{sel ? "✓" : ""}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Input */}
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 2,
              padding: "11px 18px",
            }}
          >
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: ".05em",
                textTransform: "uppercase",
                color: "var(--faint)",
              }}
            >
              {L.searchBtn}
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={onKey}
              onFocus={() => {
                clearTimeout(blurTimer.current);
                setFocused(true);
              }}
              onBlur={() => {
                blurTimer.current = setTimeout(() => setFocused(false), 150);
              }}
              placeholder={L.searchPhBig}
              style={{
                border: "none",
                background: "transparent",
                fontFamily: "var(--font-karla), sans-serif",
                fontSize: 15,
                outline: "none",
                color: "var(--ink)",
                padding: 0,
                width: "100%",
              }}
            />
          </div>

          {/* Search button */}
          <div
            onClick={submit}
            className="hover-accent-dark"
            style={{
              margin: 8,
              padding: "0 24px",
              borderRadius: 11,
              background: "#BC5A3C",
              color: "#FBF9F4",
              fontWeight: 700,
              fontSize: 14.5,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
            }}
          >
            {L.searchBtn}
          </div>
        </div>

        {/* Live suggestions (champions + summoners) */}
        {showHits && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% + 8px)",
              left: 0,
              right: 0,
              background: "var(--card)",
              border: "1px solid var(--t12)",
              borderRadius: 16,
              boxShadow: "0 12px 34px rgba(0,0,0,.16)",
              zIndex: 85,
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
              onGoPlayer={(p) => goToPlayer(router, p)}
            />
          </div>
        )}

        {/* Recent / Favorites panel */}
        {showIdle && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% + 8px)",
              left: 0,
              right: 0,
              background: "var(--card)",
              border: "1px solid var(--t12)",
              borderRadius: 16,
              boxShadow: "0 12px 34px rgba(0,0,0,.16)",
              zIndex: 85,
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", borderBottom: "1px solid var(--t08)" }}>
              {(["recent", "fav"] as const).map((t) => (
                <div
                  key={t}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setTab(t);
                  }}
                  style={{
                    flex: 1,
                    textAlign: "center",
                    padding: 12,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    color: tab === t ? "var(--ink)" : "var(--faint)",
                    borderBottom: `2px solid ${tab === t ? "#BC5A3C" : "transparent"}`,
                    marginBottom: -1,
                  }}
                >
                  {t === "recent" ? L.hsRecentTab : L.hsFavTab}
                </div>
              ))}
            </div>
            <div
              style={{
                padding: "8px 10px",
                display: "flex",
                flexDirection: "column",
                gap: 2,
                maxHeight: 320,
                overflowY: "auto",
              }}
            >
              {entries.map((hi) => {
                const rg = regionByPlatform(hi.platform);
                const fav = isFavorite(hi);
                return (
                  <div
                    key={`${hi.platform}:${hi.name}#${hi.tag}`}
                    className="hover-t04"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11,
                      padding: "8px 10px",
                      borderRadius: 10,
                    }}
                  >
                    <span
                      style={{
                        minWidth: 38,
                        height: 20,
                        padding: "0 5px",
                        borderRadius: 6,
                        background: rg?.color ?? "#5C7A9E",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 9,
                        fontWeight: 800,
                        color: "#FBF9F4",
                      }}
                    >
                      {rg?.code ?? hi.platform.toUpperCase()}
                    </span>
                    <div
                      onMouseDown={() => go(hi)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "baseline",
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {hi.name}
                      </span>
                      <span style={{ fontSize: 12.5, color: "var(--faint)", fontWeight: 600 }}>
                        #{hi.tag}
                      </span>
                    </div>
                    <div
                      onMouseDown={(e) => {
                        e.preventDefault();
                        toggleFavorite(hi);
                        refresh(tab);
                        forceUpdate((n) => n + 1);
                      }}
                      title={fav ? L.hsUnfav : L.hsFav}
                      style={{
                        fontSize: 15,
                        cursor: "pointer",
                        color: fav ? "#E8B34B" : "var(--faint2)",
                        padding: "2px 4px",
                      }}
                    >
                      {fav ? "★" : "☆"}
                    </div>
                    <div
                      onMouseDown={(e) => {
                        e.preventDefault();
                        if (tab === "recent") removeRecent(hi);
                        else removeFavorite(hi);
                        refresh(tab);
                      }}
                      className="hover-loss"
                      style={{
                        fontSize: 12,
                        cursor: "pointer",
                        color: "var(--faint2)",
                        padding: "2px 4px",
                      }}
                    >
                      ✕
                    </div>
                  </div>
                );
              })}
              {entries.length === 0 && (
                <div
                  style={{
                    padding: 26,
                    textAlign: "center",
                    fontSize: 13,
                    color: "var(--faint)",
                  }}
                >
                  {tab === "recent" ? L.hsNoRecents : L.hsNoFavs}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Feature cards */}
      <div
        style={{
          marginTop: 72,
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 16,
          width: "100%",
        }}
      >
        {features.map((f) => (
          <div
            key={f.title}
            style={{
              background: "var(--card)",
              border: "1px solid var(--t08)",
              borderRadius: 16,
              padding: "22px 20px",
            }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: f.tint,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 16,
                color: "#FBF9F4",
                fontFamily: "var(--font-lora), serif",
                fontWeight: 700,
              }}
            >
              {f.glyph}
            </div>
            <div style={{ marginTop: 14, fontWeight: 700, fontSize: 15 }}>{f.title}</div>
            <div
              style={{
                marginTop: 6,
                fontSize: 13.5,
                lineHeight: 1.55,
                color: "var(--mut)",
              }}
            >
              {f.body}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
