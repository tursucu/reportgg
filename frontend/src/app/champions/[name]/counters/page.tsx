import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = {
  slug: "counters",
  tab: "counters",
  view: "builds",
  breadcrumb: "Counters",
  title: (d, p) =>
    p ? `${d} Counterlar — En İyi ${d} Counter Pickler — LoL ${p} | report.gg` : `${d} Counterlar | report.gg`,
  description: (d, games) =>
    `${d} counterları: ${d}'e karşı en güçlü ve en zayıf şampiyonlar, koridor eşleşme istatistikleri ve counter-pick önerileri. ${games.toLocaleString("tr-TR")} maç analizinden.`,
};

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
