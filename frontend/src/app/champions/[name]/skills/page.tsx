import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = {
  slug: "skills",
  tab: "build",
  view: "builds",
  breadcrumb: "Skills",
  title: (d, p) =>
    p ? `${d} Yetenek Sırası — Skill Order — LoL ${p} | report.gg` : `${d} Yetenek Sırası | report.gg`,
  description: (d, games) =>
    `${d} yetenek basma sırası: seviye seviye skill matrisi, max sırası (Q/W/E) ve kazanma oranlarıyla en iyi yetenek dizilimi. ${games.toLocaleString("tr-TR")} maç analizinden.`,
};

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
