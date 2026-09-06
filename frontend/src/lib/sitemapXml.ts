import { cache } from "react";
import { SITE_URL } from "@/lib/site";
import { serverOp } from "@/lib/serverGql";
import { isRealChampionId } from "@/lib/ddragon";
import { resolveDdPatch } from "@/lib/ddVersion";
import { LOCALES, localePath } from "@/lib/locales";

// Sitemap XML üreticileri (op.gg mimarisi): /sitemap.xml bir sitemapindex,
// kategoriler /sitemap/<dosya>.xml route handler'larından servis edilir.
// Next'in app/sitemap.ts konvansiyonu gerçek index üretemediği için elle.

export interface UrlEntry {
  loc: string;
  lastmod?: string; // ISO 8601
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly";
  priority?: number;
  /** Verilirse 14 dilin hreflang alternatifleri eklenir (site köküne göre yol).
   *  Yalnız GERÇEKTEN lokalize olan yüzeylerde kullanılır — sabit İngilizce
   *  sayfalarda (yasal metinler, blog) alternatif yazmak yanlış sinyaldir. */
  path?: string;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;").replace(/"/g, "&quot;");

/**
 * Girdiye 14 dilin `xhtml:link` alternatiflerini ekler (op.gg deseni).
 *
 * Neden: sitemap'lerde SADECE İngilizce URL'ler vardı — 13 locale hiçbir
 * envanterde geçmiyordu (2026-08-05 denetim bulgusu R5). HTML'deki hreflang
 * seti tek başına da çalışır ama sitemap annotasyonu keşfi hızlandırır ve
 * iki sinyalin tutarlı olduğunu gösterir.
 *
 * `path` site köküne göre olmalı ("/lol/champions/Ahri").
 */
function alternates(path: string): string {
  const link = (hreflang: string, href: string) =>
    `<xhtml:link rel="alternate" hreflang="${hreflang}" href="${esc(SITE_URL + href)}"/>`;
  return (
    link("x-default", path === "/" ? "" : path) +
    LOCALES.map((l) => link(l.htmlLang, localePath(l.code, path).replace(/^\/$/, ""))).join("")
  );
}

export function urlset(entries: UrlEntry[]): string {
  const body = entries
    .map((e) => {
      let x = `<url><loc>${esc(e.loc)}</loc>`;
      if (e.lastmod) x += `<lastmod>${e.lastmod}</lastmod>`;
      if (e.changefreq) x += `<changefreq>${e.changefreq}</changefreq>`;
      if (e.priority !== undefined) x += `<priority>${e.priority}</priority>`;
      if (e.path) x += alternates(e.path);
      return x + "</url>";
    })
    .join("\n");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ` +
    `xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>`
  );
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

/**
 * Sitemap'e girecek şampiyonlar: DDragon envanteri ∩ AGREGATTA MAÇI OLANLAR.
 *
 * Neden (2026-08-19, AdSense reddine cevap): sitemap'ler `championIds()`
 * listesini olduğu gibi basıyordu — yani henüz tek maçı bile işlenmemiş bir
 * şampiyonun build/counters/runes/items/skills + leaderboard sayfaları da
 * arama motoruna "işte 6 yeni sayfa" diye sunuluyordu. Denetçinin gördüğü
 * "şablon sayfa" yığınının bir kısmı doğrudan buradan geliyor. Veri gelince
 * şampiyon kendiliğinden envantere girer (kaynak championStats, 5dk cache).
 *
 * Backend cevap vermezse eski davranışa (tam liste) düşeriz: sitemap'i
 * boşaltmak, yayınlanmış envanteri bir anda silmek demek olurdu.
 */
export const championIdsWithData = cache(async (): Promise<string[]> => {
  const [ids, data] = await Promise.all([
    championIds(),
    serverOp<{ championStats: { items: { champion: string; games: number }[] } }>(
      "championStatsPage",
      { tier: "ALL", patch: null, region: "GLOBAL" },
      300,
    ).catch(() => null),
  ]);
  const rows = data?.championStats?.items ?? [];
  if (rows.length === 0) return ids;
  const played = new Set(rows.filter((r) => r.games > 0).map((r) => r.champion));
  const filtered = ids.filter((id) => played.has(id));
  return filtered.length > 0 ? filtered : ids;
});

/**
 * Agregasyonun GERÇEK son güncelleme günü (YYYY-MM-DD).
 *
 * 2026-07-20'de lastmod bilerek kaldırılmıştı: her istekte "şimdi değişti"
 * damgası basıyorduk ve Google tutarsız lastmod'u tespit edince sitemap
 * sinyaline güvenini düşürür. Şimdi geri geliyor ama UYDURMA DEĞİL —
 * champion_stats'ın `updatedAt` alanı, yani veri fiilen değiştiğinde değişen
 * bir damga. Güne yuvarlanır ki istek başına oynamasın.
 *
 * Rakip (op.gg) sitemap'lerinde günlük lastmod var ve bu sürekli recrawl'ı
 * besliyor; bizde de veri gerçekten günlük değiştiği için meşru.
 */
export const aggregateLastmod = cache(async (): Promise<string | undefined> => {
  const d = await serverOp<{ championStats: { updatedAt?: string | null } }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
    300,
  ).catch(() => null);
  const raw = d?.championStats?.updatedAt;
  if (!raw) return undefined;
  const t = new Date(raw);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString().slice(0, 10);
});

/** Şampiyon facet sitemap'i: her şampiyon için tek facet URL'i. */
export function championFacetUrlset(
  ids: string[],
  facet: string,
  priority: number,
  lastmod?: string,
): string {
  return urlset(
    ids.map((id) => ({
      loc: `${SITE_URL}/lol/champions/${id}${facet}`,
      path: `/lol/champions/${id}${facet}`,
      lastmod,
      changefreq: "daily",
      priority,
    })),
  );
}
