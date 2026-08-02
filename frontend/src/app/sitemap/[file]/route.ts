import { SITE_URL } from "@/lib/site";
import { REGIONS } from "@/lib/regions";
import { serverOp } from "@/lib/serverGql";
import { allPosts } from "@/lib/blog/source";
import {
  championFacetUrlset,
  championIds,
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

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;

  // Şampiyon leaderboard'ları: /lol/leaderboard/champions/{id}. Facet
  // fabrikasıyla üretilemez (farklı yol öneki), kendi urlset'i var.
  if (file === "champions-leaderboards.xml") {
    const ids = await championIds();
    return xmlResponse(
      urlset(
        ids.map((id) => ({
          loc: `${SITE_URL}/lol/leaderboard/champions/${id}`,
          changefreq: "daily" as const,
          priority: 0.6,
        })),
      ),
    );
  }

  const facet = FACETS[file];
  if (facet) {
    const ids = await championIds();
    return xmlResponse(championFacetUrlset(ids, facet.suffix, facet.priority));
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
        { loc: `${SITE_URL}`, changefreq: "daily", priority: 1 },
        { loc: `${SITE_URL}/lol/champions`, changefreq: "hourly", priority: 0.9 },
        { loc: `${SITE_URL}/lol/tiers`, changefreq: "daily", priority: 0.8 },
        { loc: `${SITE_URL}/lol/leaderboard`, changefreq: "hourly", priority: 0.6 },
        { loc: `${SITE_URL}/lol/dna`, changefreq: "monthly", priority: 0.6 },
        { loc: `${SITE_URL}/blog`, changefreq: "weekly", priority: 0.8 },
        // Panelden yazılan yazılar da envantere girer (statikle birleşik liste).
        ...(await allPosts()).map((p) => ({
          loc: `${SITE_URL}/blog/${p.slug}`,
          lastmod: `${p.updated ?? p.date}T00:00:00Z`,
          changefreq: "monthly" as const,
          priority: 0.7,
        })),
        { loc: `${SITE_URL}/about`, changefreq: "monthly", priority: 0.4 },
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
