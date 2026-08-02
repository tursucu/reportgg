import type { Metadata } from "next";
import { permanentRedirect, redirect } from "next/navigation";
import ChampionDetailClient from "./ChampionDetailClient";
import { canonicalChampion } from "./slug";
import { fetchDetail, LANE_ROLE } from "./detail";
import { championDisplayName, championIcon } from "@/lib/ddragon";
import { SITE_URL } from "@/lib/site";
import { hreflangAlternates } from "@/lib/locales";
import { seoFor } from "@/lib/seoStrings";
import { requestLang } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const champId = decodeURIComponent(name);

  // Olmayan şampiyon ("Zzzzzz"): sayfa /lol/champions'a yönlendirir ama Next 16
  // metadata'yı STREAM ettiğinden yanıt 200 başlar — head zaten gitmiştir.
  // O yüzden burada noindex + nötr başlık veriyoruz: aksi halde uydurma her URL
  // "Zzzzzz Build, Runes & Counters" başlığıyla indekslenebilir bir yumuşak-404
  // olurdu (championIds listesi cache'li, ek istek yok).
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
  const games = detail?.roles?.reduce((s, r) => s + r.games, 0) ?? 0;

  // Head dili istek diline göre (op.gg deseni: lokalize head, dilsiz canonical).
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
    alternates: {
      canonical: `/lol/champions/${champId}`,
      languages: hreflangAlternates(`/lol/champions/${champId}`),
    },
    openGraph: {
      title,
      description,
      url: `/lol/champions/${champId}`,
      images: [{ url: championIcon(champId), width: 120, height: 120, alt: display }],
    },
    twitter: { card: "summary", title, description, images: [championIcon(champId)] },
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
  // hiç eşleşmeyen ad ("thrshhh") şampiyon listesine döner (geçici redirect —
  // yazım hatası URL'ini kalıcı sahiplenmeyelim).
  const canonical = await canonicalChampion(name);
  if (!canonical) redirect("/lol/champions");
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
