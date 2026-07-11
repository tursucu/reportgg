import { SITE_URL } from "@/lib/site";
import { DD_PATCH } from "@/lib/ddragon";

// Sitemap XML üreticileri (op.gg mimarisi): /sitemap.xml bir sitemapindex,
// kategoriler /sitemap/<dosya>.xml route handler'larından servis edilir.
// Next'in app/sitemap.ts konvansiyonu gerçek index üretemediği için elle.

export interface UrlEntry {
  loc: string;
  lastmod?: string; // ISO 8601
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly";
  priority?: number;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;").replace(/"/g, "&quot;");

export function urlset(entries: UrlEntry[]): string {
  const body = entries
    .map((e) => {
      let x = `<url><loc>${esc(e.loc)}</loc>`;
      if (e.lastmod) x += `<lastmod>${e.lastmod}</lastmod>`;
      if (e.changefreq) x += `<changefreq>${e.changefreq}</changefreq>`;
      if (e.priority !== undefined) x += `<priority>${e.priority}</priority>`;
      return x + "</url>";
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`;
}

export function sitemapindex(locs: { loc: string; lastmod?: string }[]): string {
  const body = locs
    .map((s) => `<sitemap><loc>${esc(s.loc)}</loc>${s.lastmod ? `<lastmod>${s.lastmod}</lastmod>` : ""}</sitemap>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>`;
}

export function xmlResponse(xml: string): Response {
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

/** Tüm şampiyon id'leri (DDragon; 24 saat cache — backend'den bağımsız). */
export async function championIds(): Promise<string[]> {
  try {
    const res = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${DD_PATCH}/data/en_US/champion.json`,
      { next: { revalidate: 86400 } },
    );
    const json = (await res.json()) as { data: Record<string, unknown> };
    return Object.keys(json.data);
  } catch {
    return [];
  }
}

/** Şampiyon facet sitemap'i: her şampiyon için tek facet URL'i. */
export function championFacetUrlset(ids: string[], facet: string, priority: number): string {
  const now = new Date().toISOString();
  return urlset(
    ids.map((id) => ({
      loc: `${SITE_URL}/lol/champions/${id}${facet}`,
      lastmod: now,
      changefreq: "daily",
      priority,
    })),
  );
}
