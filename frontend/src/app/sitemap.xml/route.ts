import { SITE_URL } from "@/lib/site";
import { sitemapindex, xmlResponse } from "@/lib/sitemapXml";

// Ana sitemap index'i (op.gg deseni). Kategori dosyaları /sitemap/ altında.
export const revalidate = 3600;

export async function GET() {
  const files = [
    "champions.xml",
    "champions-lanes.xml",
    "champions-counters.xml",
    "champions-vs.xml",
    "classic.xml",
    "champions-items.xml",
    "champions-runes.xml",
    "champions-skills.xml",
    "champions-leaderboards.xml",
    "common.xml",
    "summoners.xml",
  ];
  return xmlResponse(
    sitemapindex(files.map((f) => ({ loc: `${SITE_URL}/sitemap/${f}` }))),
  );
}
