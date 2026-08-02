"use client";

// "Sihirdar bulunamadı" ekranı — eskiden ölü uçtu (yalnız bir boş durum kartı).
//
// Buraya düşen isteklerin çoğu YANLIŞ TAG: kullanıcı Assaj#EUWs yazıyor, doğru
// hesap Assaj#EUW ve o hesap zaten VERİTABANIMIZDA. Aranan adı searchPlayers'a
// verip "bunu mu demek istedin" listesini gösteriyoruz; altında tam arama
// kutusu var (404 sayfasıyla aynı bileşen).
//
// Riot'a ek istek YOK: liste kendi oyuncu tablomuzdan gelir.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { op } from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { tpl } from "@/lib/i18n";
import { regionByPlatform } from "@/lib/regions";
import { profileIcon, TIER_COLORS, tierLabel } from "@/lib/ddragon";
import SmartSearch, { goToPlayer } from "@/components/SmartSearch";
import type { PlayerHit } from "@/lib/useSmartSearch";

export default function SummonerNotFound({ name }: { name?: string }) {
  const { L } = usePrefs();
  const router = useRouter();
  const [alts, setAlts] = useState<PlayerHit[]>([]);

  useEffect(() => {
    const term = (name ?? "").trim();
    if (term.length < 2) return;
    let alive = true;
    const find = (q: string) =>
      op<{ searchPlayers: PlayerHit[] }>("searchPlayers", { q, r: null, n: 5 }).then(
        (d) => d.searchPlayers ?? [],
      );

    // Önce tam ad (yanlış TAG hatası: Assaj#EUWs → Assaj#EUW). Boş dönerse
    // adın SONUNDAN iki harf kısaltılıp tekrar denenir — adın kendisinde harf
    // hatası olan durumu ("Hide on bushh") yakalar. Arama önek tabanlı
    // olduğundan bu tek ek sorguyla kurtarılabilecek hataların çoğu kapanır.
    find(term)
      .then((rows) => {
        if (!alive) return;
        if (rows.length > 0 || term.length < 5) {
          setAlts(rows);
          return;
        }
        return find(term.slice(0, term.length - 2)).then((fb) => {
          if (alive) setAlts(fb);
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [name]);

  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "72px 24px 90px",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 34 }}>🔍</div>
      <h1 className="serif" style={{ margin: "12px 0 0", fontSize: 30, fontWeight: 600, letterSpacing: "-.02em" }}>
        {L.notFoundTitle}
      </h1>
      <p style={{ margin: "12px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--mut)", maxWidth: 440 }}>
        {L.notFoundBody}
      </p>

      {alts.length > 0 && (
        <div
          style={{
            marginTop: 28,
            width: "100%",
            background: "var(--card)",
            border: "1px solid var(--t10)",
            borderRadius: 16,
            padding: "6px 6px 8px",
            textAlign: "left",
          }}
        >
          <div
            style={{
              padding: "10px 12px 6px",
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: ".06em",
              textTransform: "uppercase",
              color: "var(--faint)",
            }}
          >
            {L.didYouMean}
          </div>
          {alts.map((p) => {
            const rg = regionByPlatform(p.region);
            const tint = p.tier ? TIER_COLORS[p.tier] ?? "var(--faint)" : "var(--faint)";
            return (
              <button
                key={p.puuid}
                type="button"
                onClick={() => goToPlayer(router, p)}
                title={tpl(L.hsOpenProfile, { name: p.gameName })}
                className="hover-t04"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 11,
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  textAlign: "left",
                  color: "inherit",
                }}
              >
                <span
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: "50%",
                    flex: "none",
                    background: `var(--t08) url('${profileIcon(p.profileIconId)}') center/cover`,
                  }}
                />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      display: "block",
                      fontSize: 14.5,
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
                    minWidth: 40,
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
        </div>
      )}

      <div style={{ marginTop: 26, width: "100%" }}>
        <SmartSearch />
      </div>
    </main>
  );
}
