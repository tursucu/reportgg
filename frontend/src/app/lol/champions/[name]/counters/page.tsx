import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = { slug: "counters", tab: "counters", view: "builds", breadcrumb: "Counters" };

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
