import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { canonicalChampion } from "../../slug";
import VsClient from "./VsClient";
import { fetchDetail } from "../../detail";
import { championDisplayName, championIcon } from "@/lib/ddragon";
import { SITE_URL } from "@/lib/site";
import { hreflangAlternates } from "@/lib/locales";
import { seoFor } from "@/lib/seoStrings";
import { requestLang } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";
import type { MatchupStat } from "@/lib/champstats";

// "X vs Y" matchup sayfası ("ahri vs lux" tarzı aramalar — op.gg paritesi).
// Veri ana şampiyon sayfasıyla aynı championDetail fetch'ini paylaşır (cache).
// Örneklem yoksa 404: ince/doorway sayfa üretmeyiz, sitemap envanteri de
// (matchupPairs, min 50 maç) yalnız gerçek eşleşmeleri listeler.

async function loadVs(name: string, opponent: string) {
  const champId = decodeURIComponent(name);
  const oppId = decodeURIComponent(opponent);
  // Patch başında güncel patch'in örneklemi ince olabilir; sitemap envanteri
  // (matchupPairs) aynı düşüş mantığını kullanır — 404 yerine bir önceki
  // patch'in verisiyle servis edilir (en fazla 2 patch geriye).
  let data = await fetchDetail(champId, null);
  let rows: MatchupStat[] = [];
  const pick = (d: typeof data) =>
    (d?.championDetail?.matchups ?? [])
      .filter((m: MatchupStat) => m.opponent === oppId)
      .sort((a: MatchupStat, b: MatchupStat) => b.games - a.games);
  rows = pick(data);
  if (rows.length === 0 && data?.patches?.length) {
    for (const p of data.patches.slice(1, 3)) {
      const older = await fetchDetail(champId, null, p);
      const r = pick(older);
      if (r.length > 0) {
        data = older;
        rows = r;
        break;
      }
    }
  }
  return { champId, oppId, data, rows };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string; opponent: string }>;
}): Promise<Metadata> {
  const { name, opponent } = await params;
  const { champId, oppId, data, rows } = await loadVs(name, opponent);
  // notFound() burada (metadata aşaması): loading boundary body'yi erken
  // stream'lemeden 404 status'un header'a yazılabilmesi için — aksi halde
  // veri olmayan çift 200 + soft-404 döner (SEO denetim bulgusu).
  if (!data?.championDetail || rows.length === 0) notFound();
  const patch = data?.championDetail?.patch ?? "";
  const total = rows.reduce((s, r) => s + r.games, 0);
  const wins = rows.reduce((s, r) => s + r.wins, 0);
  const wr = total > 0 ? ((wins / total) * 100).toFixed(1) : "";

  const S = seoFor(await requestLang());
  const vars = {
    name: championDisplayName(champId),
    opp: championDisplayName(oppId),
    patch,
    wr,
    games: total.toLocaleString("en-US"),
  };
  const title = tpl(S.vs_t, vars);
  const description = tpl(S.vs_d, vars);
  const path = `/lol/champions/${champId}/vs/${oppId}`;
  return {
    title,
    description,
    alternates: { canonical: path, languages: hreflangAlternates(path) },
    openGraph: {
      title,
      description,
      url: path,
      images: [{ url: championIcon(champId), width: 120, height: 120, alt: vars.name }],
    },
    twitter: { card: "summary", title, description, images: [championIcon(champId)] },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string; opponent: string }>;
}) {
  const { name, opponent } = await params;
  // Farklı büyük/küçük yazımlar kanonik çifte 308; bilinmeyen ad şampiyon
  // listesine (rakip bilinmiyorsa bilinen şampiyonun sayfasına) düşer.
  const [cName, cOpp] = await Promise.all([canonicalChampion(name), canonicalChampion(opponent)]);
  if (!cName) redirect("/lol/champions");
  if (!cOpp) redirect(`/lol/champions/${cName}`);
  if (cName !== decodeURIComponent(name) || cOpp !== decodeURIComponent(opponent))
    permanentRedirect(`/lol/champions/${cName}/vs/${cOpp}`);
  const { champId, oppId, data, rows } = await loadVs(name, opponent);
  if (!data?.championDetail || rows.length === 0) notFound();

  const detail = data.championDetail;
  const stats = data.championStats?.items ?? [];
  const byGames = (a: { games: number }, b: { games: number }) => b.games - a.games;
  const champStat = stats.filter((s) => s.champion === champId).sort(byGames)[0] ?? null;
  const oppStat = stats.filter((s) => s.champion === oppId).sort(byGames)[0] ?? null;
  const otherMatchups = detail.matchups
    .filter((m: MatchupStat) => m.opponent !== oppId)
    .sort(byGames)
    .slice(0, 12);

  const dName = championDisplayName(champId);
  const dOpp = championDisplayName(oppId);
  const breadcrumbJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
      { "@type": "ListItem", position: 2, name: dName, item: `${SITE_URL}/lol/champions/${champId}` },
      {
        "@type": "ListItem",
        position: 3,
        name: `${dName} vs ${dOpp}`,
        item: `${SITE_URL}/lol/champions/${champId}/vs/${oppId}`,
      },
    ],
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <VsClient
        name={champId}
        opponent={oppId}
        patch={detail.patch}
        rows={rows}
        champStat={champStat}
        oppStat={oppStat}
        otherMatchups={otherMatchups}
      />
    </>
  );
}
