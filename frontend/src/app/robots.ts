import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * robots.txt (op.gg deseninden): tüm tarayıcılara açık — veri zenginliği
 * indekslensin; admin ve GraphQL proxy'si hariç. Mediapartners-Google
 * (AdSense tarayıcısı) açıkça serbest: reklam eşleştirmesi sayfa içeriğini
 * okuyabilmeli (AdSense başvurusu için ön koşul).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/"],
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
