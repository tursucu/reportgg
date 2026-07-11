import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = { slug: "runes", tab: "build", view: "runes", breadcrumb: "Runes" };

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
