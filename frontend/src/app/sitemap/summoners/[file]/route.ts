import { SITE_URL } from "@/lib/site";
import { REGIONS } from "@/lib/regions";
import { riotIdToSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";
import { urlset, xmlResponse } from "@/lib/sitemapXml";

// Bölge başına top-500 çözülmüş-isimli profil (op.gg: sitemap/summoners/tr.xml
// deseni). İsim çözülmemişler (maskeli puuid) hiç girmez; liste crawler'ın
// fetch_account akışıyla zamanla dolar. Backend kapalıysa boş urlset döner.
export const revalidate = 3600;

interface BoardRow {
  gameName: string | null;
  tagLine: string | null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const platform = file.replace(/\.xml$/, "");
  if (!file.endsWith(".xml") || !REGIONS.some((r) => r.platform === platform)) {
    return new Response("Not found", { status: 404 });
  }

  const data = await serverOp<{ leaderboard: BoardRow[] }>("leaderboardTop", {
    r: platform,
    n: 500,
  });
  const now = new Date().toISOString();
  const entries = (data?.leaderboard ?? [])
    .filter((row) => row.gameName && row.tagLine)
    .map((row) => ({
      loc: `${SITE_URL}/summoners/${platform}/${riotIdToSlug({ name: row.gameName!, tag: row.tagLine! })}`,
      lastmod: now,
      changefreq: "daily" as const,
      priority: 0.4,
    }));
  return xmlResponse(urlset(entries));
}
