"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { usePrefs } from "@/lib/prefs";
import { parseRiotId } from "@/lib/riotid";

export default function Nav() {
  const { L, theme, toggleTheme, toggleLang, lang } = usePrefs();
  const pathname = usePathname();
  const router = useRouter();
  const [search, setSearch] = useState("");

  const pages = [
    { href: "/champions", label: L.navChampions },
    { href: "/tiers", label: L.navTiers },
    { href: "/leaderboard", label: L.navBoard },
  ];

  const isHome = pathname === "/";

  // The admin console (/admin) ships its own sidebar shell — no public nav.
  if (pathname.startsWith("/admin")) return null;

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const parsed = parseRiotId(search);
    if (parsed) {
      router.push(
        `/summoners/euw1/${encodeURIComponent(`${parsed.name}-${parsed.tag}`)}`,
      );
      setSearch("");
    }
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
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={onSearchKey}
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
          <button
            onClick={toggleLang}
            className="navbtn"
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
            {lang === "en" ? "EN" : "TR"}
          </button>
        </div>
      </div>
    </div>
  );
}
