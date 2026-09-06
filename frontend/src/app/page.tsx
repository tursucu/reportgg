import type { Metadata } from "next";
import { OG_BRAND } from "@/lib/site";
import Link from "next/link";
import HomeSearch from "@/components/home/HomeSearch";
import { allPosts } from "@/lib/blog/source";
import { championIcon, laneLabel, nameColor, tierLabel, LANE_PATHS } from "@/lib/ddragon";
import { requestLang, resolveStrings, seoAlternates } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";
import { localePath } from "@/lib/locales";
import { regionByPlatform } from "@/lib/regions";
import { riotIdToSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";
import { seoFor } from "@/lib/seoStrings";
import { fillSeo, seoFacts } from "@/lib/seoFacts";
import { hreflangAlternates } from "@/lib/locales";
import {
  championTotals,
  isMainRole,
  scoreOf,
  type ChampionStat,
  type ChampionStatsPage,
} from "@/lib/champstats";

// Ana sayfa 2026-08-02'de SUNUCU bileşenine çevrildi.
//
// Neden: sayfa hero + arama kutusu + üç tanıtım kartından ibaretti. Arama
// kutusu istemci tarafında çizildiğinden HTML'de neredeyse hiç içerik yoktu —
// AdSense incelemesi bunu "düşük değerli içerik" olarak reddetti ve haklıydı:
// bir ziyaretçinin de, bir denetçinin de ilk gördüğü sayfa siteyi anlatmıyordu.
//
// Şimdi ana sayfa gerçek veriyle geliyor (yamanın meta'sı, koridor seçimleri,
// ladder'ın tepesi, blog) + siteye özgü, elle yazılmış yöntem metni ve SSS.
// Hepsi SSR: sayfa kaynağında okunabilir, indekslenebilir ve iç link ağı kurar.
// Tek istemci parçası arama kutusu (components/home/HomeSearch.tsx).

export const revalidate = 300;

// Ana sayfanın head'i İSTEK DİLİNDE (op.gg deseni: lokalize head, dilsiz
// canonical). Öncesi sabit İngilizceydi — Türkçe aramada Google snippet'i
// çeviri teklifiyle gösteriyordu. Başlık da marka duyurusu yerine aranan
// terimleri hedefliyor: "lol stats", "builds", "tier list", "riot id".
export async function generateMetadata(): Promise<Metadata> {
  const lang = await requestLang();
  const S = seoFor(lang);
  // Canlı yama + işlenen maç sayısı başlığa/açıklamaya girer: tazelik ve
  // örneklem, arama sonucunda tıklamayı belirleyen iki sinyal.
  const facts = await seoFacts(lang);
  const title = fillSeo(S.home_t ?? "report.gg — League of Legends Stats", facts);
  const description = fillSeo(S.home_d ?? "", facts);
  return {
    title,
    description,
    alternates: await seoAlternates("/"),
    openGraph: { title, description, url: "/", type: "website", siteName: "report.gg", images: [OG_BRAND] },
    twitter: { card: "summary_large_image", title, description },
  };
}

const ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

interface BoardRow {
  position: number;
  puuid: string;
  gameName: string | null;
  tagLine: string | null;
  tier: string;
  division: string;
  leaguePoints: number;
}

async function loadHome() {
  // Üç kaynak paralel; biri düşerse o bölüm çizilmez, sayfa ayakta kalır.
  const [stats, board, posts] = await Promise.all([
    serverOp<{ championStats: ChampionStatsPage }>(
      "championStatsPage",
      { tier: "ALL", patch: null, region: "GLOBAL" },
      300,
    ).catch(() => null),
    serverOp<{ leaderboard: BoardRow[] }>("leaderboardTop", { r: "euw1", n: 5 }, 300).catch(
      () => null,
    ),
    allPosts().catch(() => []),
  ]);
  return {
    page: stats?.championStats ?? null,
    board: (board?.leaderboard ?? []).filter((r) => r.gameName),
    posts: posts.slice(0, 3),
  };
}

/** Ana rol satırları (rol payı %5 altı elenir) skora göre sıralı. */
function ranked(items: ChampionStat[]): ChampionStat[] {
  const totals = championTotals(items);
  return items
    .filter((r) => isMainRole(r, totals) && r.games >= 200)
    .sort((a, b) => scoreOf(b) - scoreOf(a));
}

export default async function Home() {
  const lang = await requestLang();
  const L = resolveStrings(lang);
  const { page, board, posts } = await loadHome();

  const rows = page ? ranked(page.items) : [];
  const top = rows.slice(0, 6);
  const perLane = ROLES.map((role) => ({
    role,
    pick: rows.find((r) => r.role === role) ?? null,
  })).filter((x) => x.pick);

  const faq = [
    [L.hpQ1, L.hpA1],
    [L.hpQ2, L.hpA2],
    [L.hpQ3, L.hpA3],
    [L.hpQ4, L.hpA4],
    [L.hpQ5, L.hpA5],
    [L.hpQ6, L.hpA6],
  ] as const;

  // FAQPage: soru-cevaplar arama sonucunda açılabilir hale gelir; aynı zamanda
  // sayfanın gerçek editoryal içerik taşıdığının makine-okunur kanıtı.
  const faqJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([q, a]) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  });

  const methods = [
    { glyph: "◆", tint: "#BC5A3C", t: L.hpM1t, b: L.hpM1b },
    { glyph: "▲", tint: "#4E7A62", t: L.hpM2t, b: L.hpM2b },
    { glyph: "✦", tint: "#8A6B8F", t: L.hpM3t, b: L.hpM3b },
    { glyph: "✎", tint: "#9A7A4F", t: L.hpM4t, b: L.hpM4b },
  ];

  const section: React.CSSProperties = { width: "100%", marginTop: 74 };
  const h2: React.CSSProperties = {
    fontFamily: "var(--font-lora), serif",
    fontSize: 25,
    fontWeight: 600,
    letterSpacing: "-.015em",
    margin: 0,
  };
  const sub: React.CSSProperties = {
    marginTop: 7,
    fontSize: 14,
    lineHeight: 1.6,
    color: "var(--mut)",
    maxWidth: 620,
  };
  const card: React.CSSProperties = {
    background: "var(--card)",
    border: "1px solid var(--t08)",
    borderRadius: 16,
  };
  const more: React.CSSProperties = {
    fontSize: 13,
    fontWeight: 700,
    color: "#BC5A3C",
    textDecoration: "none",
    whiteSpace: "nowrap",
  };

  return (
    <main
      style={{
        maxWidth: 980,
        margin: "0 auto",
        padding: "88px 24px 90px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
      }}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqJsonLd }} />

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

      <HomeSearch />

      {/* --- Bu yamada öne çıkanlar (gerçek agregat) --- */}
      {top.length > 0 && page && (
        <section style={section}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap" }}>
            <h2 style={h2}>{L.hpMetaTitle}</h2>
            <Link href={localePath(lang, "/lol/tiers")} style={{ ...more, marginLeft: "auto" }}>
              {L.hpMore} →
            </Link>
          </div>
          <p style={sub}>
            {tpl(L.hpMetaSub, {
              patch: page.patch,
              games: page.totalMatches.toLocaleString(lang === "tr" ? "tr-TR" : "en-US"),
            })}
          </p>

          <div
            style={{
              marginTop: 18,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: 12,
            }}
          >
            {top.map((r, i) => (
              <Link
                key={`${r.champion}|${r.role}`}
                href={localePath(lang, `/lol/champions/${r.champion}`)}
                style={{
                  ...card,
                  display: "flex",
                  alignItems: "center",
                  gap: 13,
                  padding: "13px 15px",
                  textDecoration: "none",
                  color: "inherit",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    color: "var(--faint2)",
                    width: 16,
                    flex: "none",
                  }}
                >
                  {i + 1}
                </span>
                <span
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    flex: "none",
                    background: `${nameColor(r.champion)} url('${championIcon(r.champion)}') center/cover`,
                  }}
                />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 700, fontSize: 14.5 }}>
                    {r.champion}
                  </span>
                  <span style={{ display: "block", fontSize: 11.5, color: "var(--faint)", marginTop: 1 }}>
                    {laneLabel(r.role, lang)} · {r.games.toLocaleString("en-US")} {L.games}
                  </span>
                </span>
                <span style={{ textAlign: "right", flex: "none" }}>
                  <span
                    style={{
                      display: "block",
                      fontSize: 15,
                      fontWeight: 800,
                      color: r.winrate >= 50 ? "var(--win)" : "var(--loss)",
                    }}
                  >
                    {r.winrate.toFixed(1)}%
                  </span>
                  <span style={{ display: "block", fontSize: 11, color: "var(--faint)" }}>
                    {r.pickrate.toFixed(1)}% pick
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* --- Koridor koridor en iyi seçim --- */}
      {perLane.length > 0 && (
        <section style={section}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap" }}>
            <h2 style={h2}>{L.hpLaneTitle}</h2>
            <Link href={localePath(lang, "/lol/champions")} style={{ ...more, marginLeft: "auto" }}>
              {L.hpMore} →
            </Link>
          </div>
          <p style={sub}>{L.hpLaneSub}</p>
          <div
            style={{
              marginTop: 18,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(168px, 1fr))",
              gap: 12,
            }}
          >
            {perLane.map(({ role, pick }) => (
              <Link
                key={role}
                href={localePath(lang, `/lol/champions/${pick!.champion}?lane=${role.toLowerCase()}`)}
                style={{ ...card, padding: "15px 15px 13px", textDecoration: "none", color: "inherit" }}
              >
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    fontSize: 10.5,
                    fontWeight: 800,
                    letterSpacing: ".05em",
                    textTransform: "uppercase",
                    color: "var(--faint)",
                  }}
                >
                  {LANE_PATHS[role] && (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                      <path d={LANE_PATHS[role][0]} />
                      {LANE_PATHS[role][1] && <path d={LANE_PATHS[role][1]} opacity=".4" />}
                    </svg>
                  )}
                  {laneLabel(role, lang)}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 11 }}>
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      flex: "none",
                      background: `${nameColor(pick!.champion)} url('${championIcon(pick!.champion)}') center/cover`,
                    }}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span
                      style={{
                        display: "block",
                        fontWeight: 700,
                        fontSize: 13.5,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {pick!.champion}
                    </span>
                    <span
                      style={{
                        display: "block",
                        fontSize: 11.5,
                        fontWeight: 700,
                        color: pick!.winrate >= 50 ? "var(--win)" : "var(--loss)",
                      }}
                    >
                      {pick!.winrate.toFixed(1)}%
                    </span>
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* --- Ladder'ın tepesi --- */}
      {board.length > 0 && (
        <section style={section}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap" }}>
            <h2 style={h2}>{L.hpBoardTitle}</h2>
            <Link href={localePath(lang, "/lol/leaderboard")} style={{ ...more, marginLeft: "auto" }}>
              {L.hpMore} →
            </Link>
          </div>
          <p style={sub}>{L.hpBoardSub}</p>
          <div style={{ ...card, marginTop: 18, overflow: "hidden" }}>
            {board.map((r) => {
              const rg = regionByPlatform("euw1");
              return (
                <Link
                  key={r.puuid}
                  href={localePath(
                    lang,
                    `/lol/euw/${riotIdToSlug({ name: r.gameName!, tag: r.tagLine! })}`,
                  )}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "11px 16px",
                    borderTop: r.position === 1 ? "none" : "1px solid var(--t05)",
                    textDecoration: "none",
                    color: "inherit",
                  }}
                >
                  <span
                    style={{
                      width: 20,
                      fontSize: 12.5,
                      fontWeight: 800,
                      color: r.position <= 3 ? "#BC5A3C" : "var(--faint2)",
                      flex: "none",
                    }}
                  >
                    {r.position}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700 }}>
                    {r.gameName}
                    <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{r.tagLine}</span>
                  </span>
                  <span style={{ fontSize: 12, color: "var(--mut)", flex: "none" }}>
                    {tierLabel(r.tier, r.division)}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 800, flex: "none", width: 62, textAlign: "right" }}>
                    {r.leaguePoints.toLocaleString("en-US")} LP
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
                      flex: "none",
                    }}
                  >
                    {rg?.code}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* --- Yöntem: sitenin kendi yazdığı metin --- */}
      <section style={section}>
        <h2 style={h2}>{L.hpHowTitle}</h2>
        <p style={sub}>{L.hpHowSub}</p>
        <div
          style={{
            marginTop: 18,
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 14,
          }}
        >
          {methods.map((m) => (
            <div key={m.t} style={{ ...card, padding: "20px 20px 22px" }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: m.tint,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 15,
                  color: "#FBF9F4",
                  fontFamily: "var(--font-lora), serif",
                  fontWeight: 700,
                }}
              >
                {m.glyph}
              </div>
              <h3 style={{ margin: "13px 0 0", fontSize: 15.5, fontWeight: 700 }}>{m.t}</h3>
              <p style={{ margin: "7px 0 0", fontSize: 13.5, lineHeight: 1.68, color: "var(--mut)" }}>
                {m.b}
              </p>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 14, fontSize: 13.5 }}>
          <Link href={localePath(lang, "/lol/dna")} style={more}>
            {L.fpHow} →
          </Link>
        </div>
      </section>

      {/* --- Blog --- */}
      {posts.length > 0 && (
        <section style={section}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap" }}>
            <h2 style={h2}>{L.hpBlogTitle}</h2>
            <Link href={localePath(lang, "/blog")} style={{ ...more, marginLeft: "auto" }}>
              {L.hpMore} →
            </Link>
          </div>
          <p style={sub}>{L.hpBlogSub}</p>
          <div
            style={{
              marginTop: 18,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: 14,
            }}
          >
            {posts.map((p) => (
              <Link
                key={p.slug}
                href={localePath(lang, `/blog/${p.slug}`)}
                style={{ ...card, overflow: "hidden", textDecoration: "none", color: "inherit" }}
              >
                {p.cover && (
                  <span
                    style={{
                      display: "block",
                      height: 108,
                      background: `var(--t06) url('${p.cover}') center/cover`,
                    }}
                  />
                )}
                <span style={{ display: "block", padding: "14px 16px 17px" }}>
                  <span style={{ display: "block", fontSize: 10.5, fontWeight: 800, color: "var(--faint)" }}>
                    {p.date}
                    {p.minutes ? ` · ${p.minutes} min` : ""}
                  </span>
                  <h3 style={{ margin: "6px 0 0", fontSize: 15, fontWeight: 700, lineHeight: 1.35 }}>
                    {p.title}
                  </h3>
                  <span
                    style={{
                      display: "block",
                      marginTop: 6,
                      fontSize: 13,
                      lineHeight: 1.6,
                      color: "var(--mut)",
                    }}
                  >
                    {p.description}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* --- SSS --- */}
      <section style={section}>
        <h2 style={h2}>{L.hpFaqTitle}</h2>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          {faq.map(([q, a]) => (
            <div key={q} style={{ ...card, padding: "16px 18px 18px" }}>
              <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700 }}>{q}</h3>
              <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.7, color: "var(--mut)" }}>
                {a}
              </p>
            </div>
          ))}
        </div>
        <p style={{ marginTop: 16, fontSize: 12.5, lineHeight: 1.7 }}>
          <Link href={localePath(lang, "/about")} style={{ color: "var(--faint)", fontWeight: 600 }}>
            {L.hpAbout} →
          </Link>
        </p>
      </section>
    </main>
  );
}
