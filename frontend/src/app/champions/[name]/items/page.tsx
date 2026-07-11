import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = { slug: "items", tab: "build", view: "builds", breadcrumb: "Items" };

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
