import { SITE_URL } from "@/lib/site";
import { isRealChampionId } from "@/lib/ddragon";
import { resolveDdPatch } from "@/lib/ddVersion";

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
    const patch = await resolveDdPatch();
    const res = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`,
      { next: { revalidate: 86400 } },
    );
    const json = (await res.json()) as { data: Record<string, unknown> };
    // Mod/etkinlik varyantları (Jade_Ahri gibi) envantere girmemeli: 16.15.1'de
    // 233 girdinin 60'ı bunlardan — sitemap'e 60 sahte şampiyon URL'i eklerdi.
    return Object.keys(json.data).filter(isRealChampionId);
  } catch {
    return [];
  }
}

/** Şampiyon facet sitemap'i: her şampiyon için tek facet URL'i. */
// lastmod BİLEREK yok (2026-07-20): her istekte "şimdi değişti" damgası
// basıyorduk — Google tutarsız lastmod'u tespit edince sitemap sinyaline
// güveni düşürür ("tarandı ama dizine eklenmedi" sorununu besler). Gerçek
// değişim zamanını URL başına bilmiyorsak yazmamak spec'in önerisi.
export function championFacetUrlset(ids: string[], facet: string, priority: number): string {
  return urlset(
    ids.map((id) => ({
      loc: `${SITE_URL}/lol/champions/${id}${facet}`,
      changefreq: "daily",
      priority,
    })),
  );
}
