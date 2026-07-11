import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = {
  slug: "runes",
  tab: "build",
  view: "runes",
  breadcrumb: "Runes",
  title: (d, p) =>
    p ? `${d} Rünleri — En İyi Rün Dizilimleri — LoL ${p} | report.gg` : `${d} Rünleri | report.gg`,
  description: (d, games, wr) =>
    `${d} için en çok kazandıran rün sayfaları: anahtar taşı seçenekleri, tam rün ağacı, stat shard'ları ve rün başına kazanma oranları.${wr ? ` %${wr} WR ile öne çıkan dizilim.` : ""} ${games.toLocaleString("tr-TR")} maç analizinden.`,
};

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
