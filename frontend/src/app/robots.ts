import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * robots.txt (op.gg deseni):
 * - Googlebot/Bingbot query-string URL'lerini taramaz (?lane= vb. kopya
 *   içerik üretir; kanonik SEO yüzeyi facet alt sayfalarıdır:
 *   /champions/ahri/counters gibi). op.gg aynı sebeple "Disallow: /*?*".
 * - Herkese açık; /admin + /api + /member (hesap yüzeyi) hiç indekslenmez.
 * - Mediapartners-Google (AdSense) açıkça serbest: reklam eşleştirmesi
 *   sayfa içeriğini okuyabilmeli.
 * - Sitemap: index /sitemap.xml (kategoriler /sitemap/ altında).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "Googlebot",
        allow: "/",
        disallow: ["/admin", "/api/", "/member", "/*?*"],
      },
      {
        userAgent: "Bingbot",
        allow: "/",
        disallow: ["/admin", "/api/", "/member", "/*?*"],
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/", "/member"],
      },
      {
        userAgent: "Mediapartners-Google",
        allow: "/",
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
