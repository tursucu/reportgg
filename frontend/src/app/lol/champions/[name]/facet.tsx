import type { Metadata } from "next";
import { permanentRedirect, redirect } from "next/navigation";
import ChampionDetailClient from "./ChampionDetailClient";
import { canonicalChampion } from "./slug";
import { fetchDetail, LANE_ROLE, type LaneParam } from "./detail";
import { championDisplayName, championIcon } from "@/lib/ddragon";
import { SITE_URL } from "@/lib/site";
import { hreflangAlternates } from "@/lib/locales";
import { seoFor } from "@/lib/seoStrings";
import { requestLang } from "@/lib/i18nServer";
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

export function facetMetadata(def: FacetDef) {
  return async function generateMetadata({
    params,
  }: {
    params: Promise<{ name: string }>;
  }): Promise<Metadata> {
    const { name } = await params;
    const champId = decodeURIComponent(name);
    const display = championDisplayName(champId);
    const data = await fetchDetail(champId, null);
    const detail = data?.championDetail;
    const primary = detail?.roles?.[0];
    const patch = detail?.patch ?? "";
    const games = detail?.roles?.reduce((s, r) => s + r.games, 0) ?? 0;
    const wr = primary ? primary.winrate.toFixed(1) : "";

    // Head dili istek diline göre (op.gg deseni); canonical dilsiz kalır.
    const S = seoFor(await requestLang());
    const vars = { name: display, patch, games: games.toLocaleString("en-US"), wr };
    const title = tpl(S[`${def.slug}_t`], vars);
    const description = tpl(S[`${def.slug}_d`], vars);
    const path = `/lol/champions/${champId}/${def.slug}`;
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
    if (!canonical) redirect("/lol/champions");
    if (canonical !== champId)
      permanentRedirect(`/lol/champions/${canonical}/${def.slug}`);
    const laneId = (lane && lane in LANE_ROLE ? lane : "all") as LaneParam;
    const initial = await fetchDetail(champId, LANE_ROLE[laneId] ?? null);
    const display = championDisplayName(champId);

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
        />
      </>
    );
  };
}
