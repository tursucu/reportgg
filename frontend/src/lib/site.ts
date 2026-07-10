/** Kanonik site adresi — sitemap/robots/canonical/OG mutlak URL'leri buradan.
 * Prod'da NEXT_PUBLIC_SITE_URL=https://report.gg (dev'de de default bu:
 * sitemap'ler localhost URL'i yayınlamasın). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://report.gg").replace(/\/+$/, "");
