import { SITE_URL } from "@/lib/site";
import { REGIONS } from "@/lib/regions";
import { serverOp } from "@/lib/serverGql";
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
    const now = new Date().toISOString();
    return xmlResponse(
      urlset(
        (data?.matchupPairs ?? []).map((p) => ({
          loc: `${SITE_URL}/lol/champions/${p.champion}/vs/${p.opponent}`,
          lastmod: now,
          changefreq: "daily" as const,
          priority: 0.7,
        })),
      ),
    );
  }

  if (file === "common.xml") {
    const now = new Date().toISOString();
    return xmlResponse(
      urlset([
        { loc: `${SITE_URL}`, lastmod: now, changefreq: "daily", priority: 1 },
        { loc: `${SITE_URL}/lol/champions`, lastmod: now, changefreq: "hourly", priority: 0.9 },
        { loc: `${SITE_URL}/lol/tiers`, lastmod: now, changefreq: "daily", priority: 0.8 },
        { loc: `${SITE_URL}/lol/leaderboard`, lastmod: now, changefreq: "hourly", priority: 0.6 },
        { loc: `${SITE_URL}/privacy`, lastmod: now, changefreq: "monthly", priority: 0.2 },
        { loc: `${SITE_URL}/terms`, lastmod: now, changefreq: "monthly", priority: 0.2 },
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
