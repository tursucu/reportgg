import { SITE_URL } from "@/lib/site";
import { REGIONS } from "@/lib/regions";
import { serverOp } from "@/lib/serverGql";
import { allPosts } from "@/lib/blog/source";
import {
  aggregateLastmod,
  championFacetUrlset,
  championIdsWithData,
  sitemapindex,
  urlset,
  xmlResponse,
} from "@/lib/sitemapXml";

// Kategori sitemap'leri (op.gg deseni):
//   champions.xml            → /champions/{id}         (build — para sayfaları)
//   champions-counters.xml   → /champions/{id}/counters
//   champions-items.xml      → /champions/{id}/items
//   champions-runes.xml      → /champions/{id}/runes
//   champions-skills.xml     → /champions/{id}/skills
//   common.xml               → statik sayfalar
//   champions-leaderboards.xml → /lol/leaderboard/champions/{id}
//   summoners.xml            → bölge dosyalarının alt-index'i
export const revalidate = 3600;

const FACETS: Record<string, { suffix: string; priority: number }> = {
  "champions.xml": { suffix: "", priority: 1 },
  "champions-counters.xml": { suffix: "/counters", priority: 0.9 },
  "champions-items.xml": { suffix: "/items", priority: 0.8 },
  "champions-runes.xml": { suffix: "/runes", priority: 0.8 },
  "champions-skills.xml": { suffix: "/skills", priority: 0.8 },
};

// Agregat rol adı → URL koridor eki (LANE_ROLE'ün tersi).
const LANE_OF: Record<string, string> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "adc",
  UTILITY: "support",
};

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;

  // Şampiyon leaderboard'ları: /lol/leaderboard/champions/{id}. Facet
  // fabrikasıyla üretilemez (farklı yol öneki), kendi urlset'i var.
  if (file === "champions-leaderboards.xml") {
    const [ids, lastmod] = await Promise.all([championIdsWithData(), aggregateLastmod()]);
    return xmlResponse(
      urlset(
        ids.map((id) => ({
          loc: `${SITE_URL}/lol/leaderboard/champions/${id}`,
          path: `/lol/leaderboard/champions/${id}`,
          lastmod,
          changefreq: "daily" as const,
          priority: 0.6,
        })),
      ),
    );
  }

  // Koridor build sayfaları: /lol/champions/{id}/build/{lane}. Rakip (op.gg)
  // burada 865 URL taşıyor. Bizde envanter GERÇEK veriden süzülür — yalnız
  // rol payı ≥%5 ve ≥200 maçlık koridorlar listelenir, "Thresh top" gibi ince
  // sayfalar sitemap'e hiç girmez (sayfası da noindex döner).
  if (file === "champions-lanes.xml") {
    const [data, lastmod] = await Promise.all([
      serverOp<{ championStats: { items: { champion: string; role: string; games: number }[] } }>(
        "championStatsPage",
        { tier: "ALL", patch: null, region: "GLOBAL" },
        300,
      ),
      aggregateLastmod(),
    ]);
    const rows = data?.championStats?.items ?? [];
    const totals = new Map<string, number>();
    for (const r of rows) totals.set(r.champion, (totals.get(r.champion) ?? 0) + r.games);
    const entries = rows
      .filter((r) => {
        const total = totals.get(r.champion) ?? 0;
        return LANE_OF[r.role] && r.games >= 200 && total > 0 && r.games / total >= 0.05;
      })
      .map((r) => ({
        loc: `${SITE_URL}/lol/champions/${r.champion}/build/${LANE_OF[r.role]}`,
        path: `/lol/champions/${r.champion}/build/${LANE_OF[r.role]}`,
        lastmod,
        changefreq: "daily" as const,
        priority: 0.9,
      }));
    return xmlResponse(urlset(entries));
  }

  const facet = FACETS[file];
  if (facet) {
    // Envanter yalnız veri BİRİKMİŞ şampiyonlar (bkz. championIdsWithData).
    const [ids, lastmod] = await Promise.all([championIdsWithData(), aggregateLastmod()]);
    return xmlResponse(championFacetUrlset(ids, facet.suffix, facet.priority, lastmod));
  }

  // "X vs Y" matchup sayfaları: yalnız yeterli örneklemli çiftler (ince/doorway
  // sayfa üretmemek için envanter backend'in gördüğü gerçek eşleşmelerden gelir).
  if (file === "champions-vs.xml") {
    const data = await serverOp<{
      matchupPairs: { champion: string; opponent: string }[];
    }>("matchupPairs", { min: 50, per: 20 });
    return xmlResponse(
      urlset(
        (data?.matchupPairs ?? []).map((p) => ({
          loc: `${SITE_URL}/lol/champions/${p.champion}/vs/${p.opponent}`,
          path: `/lol/champions/${p.champion}/vs/${p.opponent}`,
          changefreq: "daily" as const,
          priority: 0.7,
        })),
      ),
    );
  }

  // LoL Classic hub + 60 rehber (mod çıkışı 2026-07-29 — taze SEO yüzeyi).
  if (file === "classic.xml") {
    const { CLASSIC_CHAMPS, slugOf } = await import("@/lib/classic/guides");
    return xmlResponse(
      urlset([
        { loc: `${SITE_URL}/lol/classic`, changefreq: "daily" as const, priority: 0.9 },
        ...CLASSIC_CHAMPS.map((c) => ({
          loc: `${SITE_URL}/lol/classic/${slugOf(c)}`,
          changefreq: "weekly" as const,
          priority: 0.7,
        })),
      ]),
    );
  }

  if (file === "common.xml") {
    return xmlResponse(
      urlset([
        { loc: `${SITE_URL}`, path: "/", changefreq: "daily", priority: 1 },
        { loc: `${SITE_URL}/lol/champions`, path: "/lol/champions", changefreq: "hourly", priority: 0.9 },
        { loc: `${SITE_URL}/lol/tiers`, path: "/lol/tiers", changefreq: "daily", priority: 0.8 },
        { loc: `${SITE_URL}/lol/leaderboard`, path: "/lol/leaderboard", changefreq: "hourly", priority: 0.6 },
        { loc: `${SITE_URL}/lol/dna`, path: "/lol/dna", changefreq: "monthly", priority: 0.6 },
        { loc: `${SITE_URL}/blog`, changefreq: "weekly", priority: 0.8 },
        // Panelden yazılan yazılar da envantere girer (statikle birleşik liste).
        ...(await allPosts()).map((p) => ({
          loc: `${SITE_URL}/blog/${p.slug}`,
          lastmod: `${p.updated ?? p.date}T00:00:00Z`,
          changefreq: "monthly" as const,
          priority: 0.7,
        })),
        { loc: `${SITE_URL}/about`, changefreq: "monthly", priority: 0.4 },
        { loc: `${SITE_URL}/contact`, changefreq: "monthly", priority: 0.4 },
        { loc: `${SITE_URL}/privacy`, changefreq: "monthly", priority: 0.2 },
        { loc: `${SITE_URL}/cookies`, changefreq: "monthly", priority: 0.2 },
        { loc: `${SITE_URL}/terms`, changefreq: "monthly", priority: 0.2 },
      ]),
    );
  }

  if (file === "summoners.xml") {
    return xmlResponse(
      sitemapindex(
        REGIONS.map((r) => ({ loc: `${SITE_URL}/sitemap/summoners/${r.slug}.xml` })),
      ),
    );
  }

  return new Response("Not found", { status: 404 });
}
