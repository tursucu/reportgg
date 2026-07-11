import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = {
  slug: "items",
  tab: "build",
  view: "builds",
  breadcrumb: "Items",
  title: (d, p) =>
    p ? `${d} Eşyaları — İtem Build ve Alım Sırası — LoL ${p} | report.gg` : `${d} Eşyaları | report.gg`,
  description: (d, games) =>
    `${d} eşya rehberi: başlangıç eşyaları, çekirdek build sırası, durumsal itemler ve 4./5./6. eşya seçenekleri — gerçek alım zamanlamalarıyla. ${games.toLocaleString("tr-TR")} maç analizinden.`,
};

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
