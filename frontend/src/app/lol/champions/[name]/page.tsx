import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import ChampionDetailClient from "./ChampionDetailClient";
import { canonicalChampion } from "./slug";
import { detailGames, fetchDetail, LANE_ROLE, thinRobots } from "./detail";
import { championDisplayName } from "@/lib/ddragon";
import { SITE_URL, ogChampion } from "@/lib/site";
import { seoFor } from "@/lib/seoStrings";
import { requestLang, seoAlternates } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const champId = decodeURIComponent(name);

  // Olmayan şampiyon ("Zzzzzz") artık sayfada notFound() ile GERÇEK 404
  // döner (bu ağaçta loading.tsx yok — bkz. components/RouteSpinner.tsx).
  // Head yine de tutarlı olsun: metadata sayfa render'ıyla paralel koşar.
  if (!(await canonicalChampion(name))) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const display = championDisplayName(champId);

  // fetchDetail React cache()'li: sayfa render'ıyla aynı veriyi paylaşır —
  // title/description'a gerçek patch + WR + örneklem girer ("ahri build"
  // aramasında canlı sayılarla listelenmek CTR'ı ve tazelik sinyalini yükseltir).
  // Metadata rol-bağımsız (canonical hep temel şampiyon URL'i).
  const data = await fetchDetail(champId, null);
  const detail = data?.championDetail;
  const primary = detail?.roles?.[0];
  const patch = detail?.patch ?? "";
  const games = detailGames(data);

  // Head dili istek diline göre; canonical kendi locale URL'ine döner (seoAlternates).
  const S = seoFor(await requestLang());
  const vars = {
    name: display,
    patch,
    games: games.toLocaleString("en-US"),
    wr: primary ? primary.winrate.toFixed(1) : "",
  };
  const title = tpl(S.build_t, vars);
  const description = tpl(S.build_d, vars);

  return {
    title,
    description,
    keywords: [
      `${display} build`,
      `${display} rün`,
      `${display} runes`,
      `${display} counter`,
      `${display} skill order`,
      "lol build",
      `lol ${patch}`,
    ],
    alternates: await seoAlternates(`/lol/champions/${champId}`),
    openGraph: {
      title,
      description,
      url: `/lol/champions/${champId}`,
      images: [ogChampion(champId, display)],
    },
    twitter: { card: "summary_large_image", title, description },
    // Agregatta hiç maçı olmayan şampiyon: sayfa açılır ama indekslenmez.
    robots: thinRobots(games),
  };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ lane?: string }>;
}) {
  const { name } = await params;
  const { lane } = await searchParams;
  const champId = decodeURIComponent(name);
  // "locke" gibi farklı yazımlar kanonik id'ye 308 (elle yazılan URL'ler);
  // hiç eşleşmeyen ad ("thrshhh") GERÇEK 404 döner. Önceden /lol/champions'a
  // yönlendiriliyordu: Google bunu "soft 404" sayar (alakasız bir sayfaya
  // yönlendirme), üstelik loading.tsx yüzünden yönlendirme bile HTTP'ye
  // yazılamıyor, 200 + istemci navigasyonu olarak kalıyordu.
  const canonical = await canonicalChampion(name);
  if (!canonical) notFound();
  if (canonical !== champId) permanentRedirect(`/lol/champions/${canonical}`);
  const laneId = lane && lane in LANE_ROLE ? lane : "all";
  const initial = await fetchDetail(champId, LANE_ROLE[laneId] ?? null);
  const display = championDisplayName(champId);

  // BreadcrumbList: Google sonuçlarında "report.gg › Champions › Ahri" izi.
  const breadcrumbJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
      { "@type": "ListItem", position: 2, name: display, item: `${SITE_URL}/lol/champions/${champId}` },
    ],
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <ChampionDetailClient
        key={name}
        name={name}
        initial={initial}
        initialLane={laneId as "all" | "top" | "jungle" | "mid" | "adc" | "support"}
      />
    </>
  );
}
