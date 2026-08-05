import type { Metadata } from "next";
import Link from "next/link";
import SmartSearch from "@/components/SmartSearch";
import { championDisplayName, championIcon, nameColor, profileIcon, tierLabel } from "@/lib/ddragon";
import { requestLang, resolveStrings } from "@/lib/i18nServer";
import { localePath } from "@/lib/locales";
import { regionByPlatform } from "@/lib/regions";
import { riotIdToSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";
import { championIds } from "@/lib/sitemapXml";

// Arama sonuçları sayfası.
//
// Neden var: Google'ın "sitelinks searchbox"ı (arama sonucunda markanın altında
// çıkan arama kutusu) bir sonuç URL'i şablonu ister — WebSite JSON-LD'deki
// SearchAction bu sayfaya işaret eder. Yan faydası gerçek: paylaşılabilir
// arama linki ve JavaScript kapalıyken de çalışan bir arama yüzeyi.
//
// noindex: arama sonucu sayfaları indekslenmemeli (Google'ın kendi rehberi);
// searchbox için indekslenmesi gerekmiyor, erişilebilir olması yeterli.

export const metadata: Metadata = {
  title: "Search | report.gg",
  robots: { index: false, follow: true },
};

interface Hit {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  profileIconId: number;
  summonerLevel: number;
  tier: string | null;
  division: string | null;
  leaguePoints: number | null;
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = (q ?? "").trim();
  const lang = await requestLang();
  const L = resolveStrings(lang);
  const tr = lang === "tr";

  const [players, ids] = await Promise.all([
    query.length >= 2
      ? serverOp<{ searchPlayers: Hit[] }>("searchPlayers", {
          q: query.split("#")[0],
          r: null,
          n: 10,
        }).catch(() => null)
      : Promise.resolve(null),
    championIds().catch(() => [] as string[]),
  ]);

  const term = query.toLowerCase();
  const champs = term
    ? ids
        .map((id) => ({ id, name: championDisplayName(id) }))
        .filter(
          (c) => c.id.toLowerCase().includes(term) || c.name.toLowerCase().includes(term),
        )
        .sort((a, b) => {
          const as = a.id.toLowerCase().startsWith(term) ? 0 : 1;
          const bs = b.id.toLowerCase().startsWith(term) ? 0 : 1;
          return as - bs || a.name.localeCompare(b.name);
        })
        .slice(0, 8)
    : [];

  const hits = players?.searchPlayers ?? [];

  const head: React.CSSProperties = {
    margin: "0 0 10px",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: ".06em",
    textTransform: "uppercase",
    color: "var(--faint)",
  };
  const card: React.CSSProperties = {
    background: "var(--card)",
    border: "1px solid var(--t08)",
    borderRadius: 14,
  };

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px 90px", width: "100%" }}>
      <h1 className="serif" style={{ fontSize: 28, margin: 0, letterSpacing: "-.015em" }}>
        {query ? `${tr ? "Arama" : "Search"}: ${query}` : tr ? "Arama" : "Search"}
      </h1>

      <div style={{ marginTop: 20 }}>
        <SmartSearch />
      </div>

      {query.length > 0 && champs.length === 0 && hits.length === 0 && (
        <p style={{ marginTop: 30, fontSize: 14, color: "var(--mut)" }}>{L.hsNoResults}</p>
      )}

      {champs.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 style={head}>{L.hsChampsHead}</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {champs.map((c) => (
              <Link
                key={c.id}
                href={localePath(lang, `/lol/champions/${c.id}`)}
                style={{
                  ...card,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 13px 9px 9px",
                  textDecoration: "none",
                  color: "inherit",
                }}
              >
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    background: `${nameColor(c.id)} url('${championIcon(c.id)}') center/cover`,
                  }}
                />
                <span style={{ fontSize: 14, fontWeight: 700 }}>{c.name}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {hits.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 style={head}>{L.hsSummsHead}</h2>
          <div style={{ ...card, overflow: "hidden" }}>
            {hits.map((p, i) => {
              const rg = regionByPlatform(p.region);
              return (
                <Link
                  key={p.puuid}
                  href={localePath(
                    lang,
                    `/lol/${rg?.slug ?? p.region.toLowerCase()}/${riotIdToSlug({
                      name: p.gameName,
                      tag: p.tagLine,
                    })}`,
                  )}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "11px 14px",
                    borderTop: i === 0 ? "none" : "1px solid var(--t05)",
                    textDecoration: "none",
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
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700 }}>
                    {p.gameName}
                    <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{p.tagLine}</span>
                  </span>
                  <span style={{ fontSize: 12, color: "var(--mut)" }}>
                    {p.tier ? tierLabel(p.tier, p.division ?? undefined) : `Lv ${p.summonerLevel}`}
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
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
