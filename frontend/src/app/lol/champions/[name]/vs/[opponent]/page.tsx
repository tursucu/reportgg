import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { canonicalChampion } from "../../slug";
import VsClient from "./VsClient";
import { fetchDetail } from "../../detail";
import { championDisplayName } from "@/lib/ddragon";
import { SITE_URL, ogChampion } from "@/lib/site";
import { seoFor } from "@/lib/seoStrings";
import { requestLang, seoAlternates } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";
import type { MatchupStat } from "@/lib/champstats";

// "X vs Y" matchup sayfası ("ahri vs lux" tarzı aramalar — op.gg paritesi).
// Veri ana şampiyon sayfasıyla aynı championDetail fetch'ini paylaşır (cache).
//
// ÖRNEKLEM EŞİKLERİ (2026-08-19, AdSense "şablon sayfa" reddine cevap):
//   maç < MIN_VS_GAMES        → sayfa YOK, gerçek 404 (HTTP durumu da 404;
//                               bu ağaçta loading.tsx kaldırıldı, bkz.
//                               components/RouteSpinner.tsx)
//   MIN_VS_GAMES ≤ maç < 50   → sayfa var, ama noindex (iç linklerden
//                               gezilebilir, arama sonuçlarına girmez)
//   maç ≥ 50                  → indekslenir; sitemap envanteri de bu eşiği
//                               kullanır (matchupPairs, min 50)
// Önceki hal: rows.length > 0 yeterliydi — 1 maçlık "Ahri vs Rammus" sayfası
// açılıyor, veri hiç yokken de HTTP 200 + gövdede 404 UI dönüyordu.

/** Sayfanın var olması için gereken en az maç (iki şampiyonun tüm rolleri). */
export const MIN_VS_GAMES = 20;
/** Bu eşiğin altındaki sayfa açılır ama indekslenmez (sitemap eşiğiyle aynı). */
export const MIN_VS_INDEX_GAMES = 50;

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
  // Eski patch'e düşüş YALNIZ güncel patch'te şampiyonun hiç eşleşme verisi
  // yokken (patch başı, örneklem ince) — matchupPairs/sitemap'in mantığıyla
  // aynı. Rakip-özel boşlukta da düşmek, her bot isteğinde iki soğuk
  // eski-patch championDetail agregasyonu tetikliyordu (2026-09-06 canlı:
  // veri olmayan vs sayfası 60 sn+, Mongo yükünün bir parçası).
  const noSampleYet = (data?.championDetail?.matchups ?? []).length === 0;
  if (rows.length === 0 && noSampleYet && data?.patches?.length) {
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
  const games = rows.reduce((n, r) => n + r.games, 0);
  return { champId, oppId, data, rows, games };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string; opponent: string }>;
}): Promise<Metadata> {
  const { name, opponent } = await params;
  const [cn, co] = await Promise.all([canonicalChampion(name), canonicalChampion(opponent)]);
  if (!cn || !co) return { title: "404 · report.gg", robots: { index: false, follow: true } };
  const { champId, oppId, data, rows, games } = await loadVs(name, opponent);
  if (!data?.championDetail || games < MIN_VS_GAMES) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const patch = data?.championDetail?.patch ?? "";
  const total = games;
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
    alternates: await seoAlternates(path),
    openGraph: {
      title,
      description,
      url: path,
      images: [ogChampion(champId, vars.name)],
    },
    twitter: { card: "summary_large_image", title, description },
    // İnce örneklemli eşleşme gezilebilir ama indekslenmez.
    robots: total >= MIN_VS_INDEX_GAMES ? undefined : { index: false, follow: true },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string; opponent: string }>;
}) {
  const { name, opponent } = await params;
  // Farklı büyük/küçük yazımlar kanonik çifte 308; bilinmeyen ad artık
  // GERÇEK 404 (önce şampiyon listesine yönlendiriliyordu — Google bunu
  // soft-404 sayar).
  const [cName, cOpp] = await Promise.all([canonicalChampion(name), canonicalChampion(opponent)]);
  if (!cName || !cOpp) notFound();
  if (cName !== decodeURIComponent(name) || cOpp !== decodeURIComponent(opponent))
    permanentRedirect(`/lol/champions/${cName}/vs/${cOpp}`);
  const { champId, oppId, data, rows, games } = await loadVs(name, opponent);
  if (!data?.championDetail || games < MIN_VS_GAMES) notFound();

  const detail = data.championDetail;
  const stats = data.championStats?.items ?? [];
  const byGames = (a: { games: number }, b: { games: number }) => b.games - a.games;
  const champStat = stats.filter((s) => s.champion === champId).sort(byGames)[0] ?? null;
  const oppStat = stats.filter((s) => s.champion === oppId).sort(byGames)[0] ?? null;
  // İç link ağı yalnız GERÇEKTEN var olan sayfalara: eşiğin altındaki
  // rakipler pill olarak çizilirse 404'e link vermiş oluruz.
  const otherGames = new Map<string, number>();
  for (const m of detail.matchups as MatchupStat[]) {
    otherGames.set(m.opponent, (otherGames.get(m.opponent) ?? 0) + m.games);
  }
  const otherMatchups = detail.matchups
    .filter((m: MatchupStat) => m.opponent !== oppId)
    .filter((m: MatchupStat) => (otherGames.get(m.opponent) ?? 0) >= MIN_VS_GAMES)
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
