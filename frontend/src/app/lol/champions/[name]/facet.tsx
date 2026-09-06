import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import ChampionDetailClient from "./ChampionDetailClient";
import { canonicalChampion } from "./slug";
import { detailGames, fetchDetail, LANE_ROLE, thinRobots, type LaneParam } from "./detail";
import { championDisplayName } from "@/lib/ddragon";
import { SITE_URL, ogChampion } from "@/lib/site";
import { seoFor } from "@/lib/seoStrings";
import { requestLang, resolveStrings, seoAlternates } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";

// Facet alt sayfaları (op.gg deseni: /champions/ahri/counters gibi her facet
// ayrı indekslenebilir URL): aynı ChampionDetailClient'ı ilgili sekme/görünüm
// önseçili açar, metadata facet'e özel yazılır. Veri ana sayfayla ortak.

export interface FacetDef {
  /** URL son eki ("counters") — canonical, breadcrumb ve SEO şablon anahtarı. */
  slug: "counters" | "runes" | "items" | "skills";
  tab: "build" | "counters";
  view: "builds" | "runes";
  breadcrumb: string;
}

/** Facet → H1 eki sözlük anahtarı (denetim R4: beş sayfada da H1 "Aatrox"tu). */
const H1_KEY: Record<FacetDef["slug"], "h1Counters" | "h1Runes" | "h1Items" | "h1Skills"> = {
  counters: "h1Counters",
  runes: "h1Runes",
  items: "h1Items",
  skills: "h1Skills",
};

export function facetMetadata(def: FacetDef) {
  return async function generateMetadata({
    params,
  }: {
    params: Promise<{ name: string }>;
  }): Promise<Metadata> {
    const { name } = await params;
    const champId = decodeURIComponent(name);
    // Bilinmeyen şampiyon: sayfa notFound() ile gerçek 404 döner, head de
    // ona göre (facet URL'leri uydurulmuş adlarla indekslenmesin).
    if (!(await canonicalChampion(name))) {
      return { title: "404 · report.gg", robots: { index: false, follow: true } };
    }
    const display = championDisplayName(champId);
    const data = await fetchDetail(champId, null);
    const detail = data?.championDetail;
    const primary = detail?.roles?.[0];
    const patch = detail?.patch ?? "";
    const games = detailGames(data);
    const wr = primary ? primary.winrate.toFixed(1) : "";

    // Head dili istek diline göre; canonical KENDİ locale URL'ine döner
    // (bkz. i18nServer.seoAlternates — dilsiz canonical 13 dili index dışı bırakıyordu).
    const S = seoFor(await requestLang());
    const vars = { name: display, patch, games: games.toLocaleString("en-US"), wr };
    const title = tpl(S[`${def.slug}_t`], vars);
    const description = tpl(S[`${def.slug}_d`], vars);
    const path = `/lol/champions/${champId}/${def.slug}`;
    return {
      title,
      description,
      alternates: await seoAlternates(path),
      openGraph: {
        title,
        description,
        url: path,
        images: [ogChampion(champId, display)],
      },
      twitter: { card: "summary_large_image", title, description },
      // Veri birikmemiş şampiyonun facet sayfası indekslenmez.
      robots: thinRobots(games),
    };
  };
}

export function facetPage(def: FacetDef) {
  return async function Page({
    params,
    searchParams,
  }: {
    params: Promise<{ name: string }>;
    searchParams: Promise<{ lane?: string }>;
  }) {
    const { name } = await params;
    const { lane } = await searchParams;
    const champId = decodeURIComponent(name);
    const canonical = await canonicalChampion(name);
    if (!canonical) notFound();
    if (canonical !== champId)
      permanentRedirect(`/lol/champions/${canonical}/${def.slug}`);
    const laneId = (lane && lane in LANE_ROLE ? lane : "all") as LaneParam;
    const initial = await fetchDetail(champId, LANE_ROLE[laneId] ?? null);
    const display = championDisplayName(champId);
    const L = resolveStrings(await requestLang());

    const breadcrumbJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
        { "@type": "ListItem", position: 2, name: display, item: `${SITE_URL}/lol/champions/${champId}` },
        {
          "@type": "ListItem",
          position: 3,
          name: def.breadcrumb,
          item: `${SITE_URL}/lol/champions/${champId}/${def.slug}`,
        },
      ],
    });

    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
        <ChampionDetailClient
          key={`${name}/${def.slug}`}
          name={name}
          initial={initial}
          initialLane={laneId}
          initialTab={def.tab}
          initialView={def.view}
          facetPath={`/${def.slug}`}
          headingSuffix={L[H1_KEY[def.slug]]}
        />
      </>
    );
  };
}
