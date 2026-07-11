import { facetMetadata, facetPage, type FacetDef } from "../facet";

const def: FacetDef = { slug: "skills", tab: "build", view: "builds", breadcrumb: "Skills" };

export const generateMetadata = facetMetadata(def);
export default facetPage(def);
