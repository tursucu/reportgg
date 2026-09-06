"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { usePrefs } from "@/lib/prefs";
import { LOCALES } from "@/lib/locales";
import SmartSearch from "@/components/SmartSearch";
import NavAuth from "@/components/NavAuth";
import type { AuthUser } from "@/lib/authApi";
import type { NavAuthStrings } from "@/lib/authStrings";

// Oturum SUNUCUDAN gelir (layout → getSession): header'ın sunucu-öncelikli
// deseni korunur, "Giriş yap" ↔ kullanıcı menüsü geçişinde flash olmaz.
export default function Nav({
  authS,
  user,
  siteUrl,
}: {
  authS: NavAuthStrings;
  user: AuthUser | null;
  siteUrl: string;
}) {
  const { L, theme, toggleTheme, setLang, lang } = usePrefs();
  const pathname = usePathname();
  const [langOpen, setLangOpen] = useState(false);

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
          // 26 → 18: hesap köşesi eklenince satır Türkçe menüde taşıyordu
          // ("Tier Listesi" iki satıra kırılıyordu). Kap sabit 1120px, yani
          // sorun ekran genişliğiyle değil bütçeyle ilgili.
          gap: 18,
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

        {/* nav-pages: dar ekranda yatay kaydırılır (globals.css) —
            sağdaki araç kümesi hep görünür kalsın diye. */}
        <div className="nav-pages" style={{ display: "flex", gap: 2 }}>
          {pages.map((p) => {
            const active = pathname.startsWith(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                className="navlink"
                style={{
                  padding: "7px 11px",
                  borderRadius: 9,
                  // Etiket ASLA iki satıra kırılmasın (tr: "Tier Listesi").
                  whiteSpace: "nowrap",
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
          className="nav-tools"
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
          }}
        >
          {/* Nav araması artık SmartSearch: şampiyon önerilerinin YANINDA
              sunucudan gelen sihirdar önerileri de var (aynı mantık 404
              sayfası ve ana sayfa hero'suyla paylaşılır). */}
          {!isHome && (
            <span className="nav-search">
              <SmartSearch variant="nav" />
            </span>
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
          {/* Hesap köşesi EN SAĞDA: oturum yoksa Giriş yap (+ Kayıt ol),
              varsa kullanıcı menüsü. Dar ekranda etiketler CSS ile daralır
              (globals.css → .nav-auth-label / .nav-signup). */}
          <NavAuth S={authS} user={user} siteUrl={siteUrl} showSignUp={isHome} />
        </div>
      </div>
    </div>
  );
}
