import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import ChampionDetailClient from "../../ChampionDetailClient";
import { canonicalChampion } from "../../slug";
import { fetchDetail, LANE_ROLE, type LaneParam } from "../../detail";
import { championDisplayName, championIcon, laneLabel } from "@/lib/ddragon";
import { SITE_URL } from "@/lib/site";
import { hreflangAlternates } from "@/lib/locales";
import { seoFor } from "@/lib/seoStrings";
import { requestLang } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";

// Koridor sayfaları: /lol/champions/Garen/build/top
//
// Neden ayrı URL: "garen top build", "ahri mid runes" gibi aramalar kendi
// intent'ini taşıyor ve rakip (op.gg) bunları AYRI sayfayla karşılıyor
// (/build/{position}, sitemap'te 865 URL). Bizde koridor yalnız `?lane=`
// sorgu parametresiydi — üstelik robots.txt Googlebot'a `/*?*` yolunu
// kapattığı için bu yüzey arama motoruna tamamen GÖRÜNMEZDİ.
//
// Örneklem eşiği: rol payı düşük koridorlar için sayfa açılmaz (notFound).
// 3 maçlık "Thresh top" sayfası ince içeriktir; sitemap de yalnız gerçek
// koridorları listeler (lib/sitemapXml).

export const LANES = ["top", "jungle", "mid", "adc", "support"] as const;

/** Bu koridorda anlamlı örneklem var mı (rol payı ≥%5 ve ≥200 maç). */
function laneRow(
  roles: { role: string; games: number; winrate: number }[] | undefined,
  lane: string,
) {
  const role = LANE_ROLE[lane];
  if (!role || !roles?.length) return null;
  const total = roles.reduce((n, r) => n + r.games, 0);
  const row = roles.find((r) => r.role === role);
  if (!row || total === 0) return null;
  return row.games / total >= 0.05 && row.games >= 200 ? row : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string; lane: string }>;
}): Promise<Metadata> {
  const { name, lane } = await params;
  const champId = decodeURIComponent(name);
  if (!LANES.includes(lane as (typeof LANES)[number]) || !(await canonicalChampion(name))) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const lang = await requestLang();
  const data = await fetchDetail(champId, LANE_ROLE[lane] ?? null);
  const detail = data?.championDetail;
  const row = laneRow(detail?.roles, lane);
  const display = championDisplayName(champId);
  const laneName = laneLabel(LANE_ROLE[lane] ?? "", lang);

  const S = seoFor(lang);
  const vars = {
    name: display,
    lane: laneName,
    patch: detail?.patch ?? "",
    games: (row?.games ?? 0).toLocaleString("en-US"),
    wr: row ? row.winrate.toFixed(1) : "",
  };
  // Yama/örneklem yoksa şablonda boşluk kalır ("LoL  | report.gg"): sarkan
  // parçalar toplanır, head'de asla yarım cümle görünmez.
  const tidy = (v: string) =>
    v
      .replace(/—\s*LoL\s*(?=\|)/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.])/g, "$1")
      .trim();
  const title = tidy(tpl(S.lane_t ?? "", vars));
  const description = tidy(tpl(S.lane_d ?? "", vars));
  const path = `/lol/champions/${champId}/build/${lane}`;
  return {
    title,
    description,
    alternates: { canonical: path, languages: hreflangAlternates(path) },
    openGraph: {
      title,
      description,
      url: path,
      images: [{ url: championIcon(champId), width: 120, height: 120, alt: display }],
    },
    twitter: { card: "summary", title, description, images: [championIcon(champId)] },
    // Örneklemi yetersiz koridor indekslenmez (ince sayfa üretmeyelim).
    robots: row ? undefined : { index: false, follow: true },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string; lane: string }>;
}) {
  const { name, lane } = await params;
  if (!LANES.includes(lane as (typeof LANES)[number])) notFound();

  const champId = decodeURIComponent(name);
  const canonical = await canonicalChampion(name);
  if (!canonical) redirect("/lol/champions");
  if (canonical !== champId) permanentRedirect(`/lol/champions/${canonical}/build/${lane}`);

  const initial = await fetchDetail(champId, LANE_ROLE[lane] ?? null);
  const display = championDisplayName(champId);
  const lang = await requestLang();
  const laneName = laneLabel(LANE_ROLE[lane] ?? "", lang);

  const breadcrumbJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
      {
        "@type": "ListItem",
        position: 2,
        name: display,
        item: `${SITE_URL}/lol/champions/${champId}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: laneName,
        item: `${SITE_URL}/lol/champions/${champId}/build/${lane}`,
      },
    ],
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <ChampionDetailClient
        key={`${name}/build/${lane}`}
        name={name}
        initial={initial}
        initialLane={lane as LaneParam}
        facetPath={`/build/${lane}`}
      />
    </>
  );
}
