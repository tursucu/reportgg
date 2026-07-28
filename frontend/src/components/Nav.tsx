"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePrefs } from "@/lib/prefs";
import { LOCALES } from "@/lib/locales";
import { parseRiotId } from "@/lib/riotid";
import { championDisplayName, championIcon, loadChampionMeta, nameColor } from "@/lib/ddragon";

export default function Nav() {
  const { L, theme, toggleTheme, setLang, lang } = usePrefs();
  const pathname = usePathname();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [langOpen, setLangOpen] = useState(false);

  // Şampiyon önerileri (2026-07-20 kullanıcı bulgusu: "locke" yazınca hiçbir
  // şey olmuyordu — kutu yalnız Ad#Tag arıyordu). Harf-duyarsız; hem id hem
  // lokalize ad eşleşir, startsWith önde gelir. DDragon champion.json
  // locale-cache'li, ilk tuşta bir kez iner.
  const [sugs, setSugs] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const q = search.trim().toLowerCase();
    if (!q || search.includes("#")) {
      setSugs([]);
      return;
    }
    let alive = true;
    loadChampionMeta(lang)
      .then((meta) => {
        if (!alive) return;
        const scored = Object.entries(meta)
          .map(([id, m]) => {
            const keys = [id.toLowerCase(), m.name.toLowerCase(), championDisplayName(id).toLowerCase()];
            const starts = keys.some((k) => k.startsWith(q));
            const has = starts || keys.some((k) => k.includes(q));
            return has ? { id, name: m.name, rank: starts ? 0 : 1 } : null;
          })
          .filter((x): x is { id: string; name: string; rank: number } => x !== null)
          .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
          .slice(0, 5);
        setSugs(scored);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [search, lang]);

  const goChampion = (id: string) => {
    router.push(`/lol/champions/${id}`);
    setSearch("");
  };

  const pages = [
    { href: "/lol/champions", label: L.navChampions },
    { href: "/lol/tiers", label: L.navTiers },
    { href: "/lol/leaderboard", label: L.navBoard },
    // Mod adı her dilde "Classic" (marka); NEW rozeti çıkış dönemi için.
    { href: "/lol/classic", label: "Classic", badge: "NEW" },
    { href: "/blog", label: "Blog" },
  ] as { href: string; label: string; badge?: string }[];

  const isHome = pathname === "/";

  // The admin console (/admin) ships its own sidebar shell — no public nav.
  if (pathname.startsWith("/admin") || pathname.startsWith("/member")) return null;

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setSugs([]);
      return;
    }
    if (e.key !== "Enter") return;
    const parsed = parseRiotId(search);
    if (parsed) {
      router.push(
        `/lol/euw/${encodeURIComponent(`${parsed.name}-${parsed.tag}`)}`,
      );
      setSearch("");
      return;
    }
    // Ad#Tag değilse ilk şampiyon önerisine git — "locke" Enter'da Locke açılır.
    if (sugs.length > 0) goChampion(sugs[0].id);
  };

  return (
    <div
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        background: "var(--nav)",
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid var(--t08)",
      }}
    >
      <div
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          gap: 26,
          padding: "13px 24px",
        }}
      >
        <Link
          href="/"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            cursor: "pointer",
            textDecoration: "none",
            color: "inherit",
          }}
        >
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 8,
              background: "#BC5A3C",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#FBF9F4",
              fontFamily: "var(--font-lora), serif",
              fontWeight: 700,
              fontSize: 15,
            }}
          >
            R
          </div>
          <span
            style={{
              fontFamily: "var(--font-lora), serif",
              fontWeight: 600,
              fontSize: 18,
              letterSpacing: "-.01em",
            }}
          >
            report.gg
          </span>
        </Link>

        <div style={{ display: "flex", gap: 4 }}>
          {pages.map((p) => {
            const active = pathname.startsWith(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                className="navlink"
                style={{
                  padding: "7px 13px",
                  borderRadius: 9,
                  cursor: "pointer",
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: "none",
                  background: active ? "var(--t07)" : "transparent",
                  color: active ? "var(--ink)" : "var(--sub)",
                }}
              >
                {p.label}
                {p.badge && (
                  <span
                    style={{
                      marginLeft: 6,
                      fontSize: 8.5,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      padding: "2px 5px",
                      borderRadius: 6,
                      background: "#BC5A3C",
                      color: "#FBF9F4",
                      verticalAlign: "middle",
                    }}
                  >
                    {p.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {!isHome && (
            <div style={{ position: "relative" }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={onSearchKey}
                onBlur={() => setTimeout(() => setSugs([]), 150)}
                placeholder={L.searchPh}
                style={{
                  width: 210,
                  padding: "8px 13px",
                  borderRadius: 10,
                  border: "1px solid var(--t12)",
                  background: "var(--card)",
                  fontFamily: "var(--font-karla), sans-serif",
                  fontSize: 13.5,
                  outline: "none",
                  color: "var(--ink)",
                }}
              />
              {sugs.length > 0 && (
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: 40,
                    zIndex: 60,
                    background: "var(--card)",
                    border: "1px solid var(--t10)",
                    borderRadius: 12,
                    boxShadow: "0 8px 24px rgba(0,0,0,.12)",
                    padding: 4,
                    overflow: "hidden",
                  }}
                >
                  {sugs.map((s, i) => (
                    <button
                      key={s.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        goChampion(s.id);
                      }}
                      style={{
                        display: "flex",
                        width: "100%",
                        alignItems: "center",
                        gap: 9,
                        padding: "6px 8px",
                        borderRadius: 8,
                        border: "none",
                        background: i === 0 ? "var(--t06)" : "transparent",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 7,
                          flex: "none",
                          background: `${nameColor(s.id)} url('${championIcon(s.id)}') center/cover`,
                        }}
                      />
                      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>
                        {s.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            onClick={toggleTheme}
            title={L.themeTip}
            className="navbtn"
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              background: "var(--t06)",
              border: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              fontSize: 14,
              color: "var(--sub)",
            }}
          >
            {theme === "light" ? "☾" : "☀"}
          </button>
          <div style={{ position: "relative" }}>
            <button
              onClick={() => setLangOpen((v) => !v)}
              className="navbtn"
              aria-haspopup="listbox"
              aria-expanded={langOpen}
              style={{
                height: 32,
                padding: "0 11px",
                borderRadius: 10,
                background: "var(--t06)",
                border: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 800,
                color: "var(--sub)",
                letterSpacing: ".04em",
                fontFamily: "var(--font-karla), sans-serif",
              }}
            >
              {lang.toUpperCase()}
            </button>
            {langOpen && (
              <div
                role="listbox"
                style={{
                  position: "absolute",
                  right: 0,
                  top: 38,
                  zIndex: 60,
                  minWidth: 150,
                  maxHeight: 320,
                  overflowY: "auto",
                  background: "var(--card)",
                  border: "1px solid var(--t10)",
                  borderRadius: 12,
                  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
                  padding: 4,
                }}
              >
                {LOCALES.map((loc) => (
                  <button
                    key={loc.code}
                    role="option"
                    aria-selected={loc.code === lang}
                    onClick={() => {
                      setLangOpen(false);
                      if (loc.code !== lang) setLang(loc.code);
                    }}
                    style={{
                      display: "flex",
                      width: "100%",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "7px 10px",
                      borderRadius: 8,
                      border: "none",
                      background: loc.code === lang ? "var(--t06)" : "transparent",
                      cursor: "pointer",
                      fontSize: 12.5,
                      color: "var(--ink)",
                      textAlign: "left",
                    }}
                  >
                    <span>{loc.label}</span>
                    <span style={{ fontSize: 10, fontWeight: 800, color: "var(--sub)", letterSpacing: ".04em" }}>
                      {loc.code.toUpperCase()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
