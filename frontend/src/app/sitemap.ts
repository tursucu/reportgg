import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { DD_PATCH } from "@/lib/ddragon";
import { REGIONS } from "@/lib/regions";
import { riotIdToSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";

/**
 * Tek sitemap (op.gg gibi index'e bölmek 50k+ URL'de gerekir; biz ~2k'dayız —
 * generateSitemaps'e geçiş notu CLAUDE.md'de). İçerik üç katman:
 *  1. statik sayfalar (home/champions/tiers/leaderboard)
 *  2. TÜM şampiyon build sayfaları (DDragon champion.json — para sayfaları,
 *     priority 0.9: "ahri build" aramalarının hedefi)
 *  3. çözülmüş isimli top-50 profil / bölge (taze, isim değişince düşer)
 * Saatlik yenilenir (revalidate) — leaderboard isimleri crawler'la dolar.
 */
export const revalidate = 3600;

interface BoardRow {
  gameName: string | null;
  tagLine: string | null;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const out: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/champions`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/tiers`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/leaderboard`, lastModified: now, changeFrequency: "hourly", priority: 0.6 },
  ];

  // Şampiyon build sayfaları — tam liste DDragon'dan (backend'den bağımsız).
  try {
    const res = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${DD_PATCH}/data/en_US/champion.json`,
      { next: { revalidate: 86400 } },
    );
    const json = (await res.json()) as { data: Record<string, unknown> };
    for (const id of Object.keys(json.data)) {
      out.push({
        url: `${SITE_URL}/champions/${id}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.9,
      });
    }
  } catch {
    // DDragon erişilemedi: statik sayfalar yine yayınlanır.
  }

  // Bölge başına top-50 çözülmüş profil (backend kapalıysa sessizce atlanır).
  const boards = await Promise.all(
    REGIONS.map((r) =>
      serverOp<{ leaderboard: BoardRow[] }>("leaderboardTop", { r: r.platform, n: 50 }).then(
        (d) => ({ platform: r.platform, rows: d?.leaderboard ?? [] }),
      ),
    ),
  );
  for (const b of boards) {
    for (const row of b.rows) {
      if (!row.gameName || !row.tagLine) continue;
      out.push({
        url: `${SITE_URL}/summoners/${b.platform}/${riotIdToSlug({ name: row.gameName, tag: row.tagLine })}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.4,
      });
    }
  }

  return out;
}
