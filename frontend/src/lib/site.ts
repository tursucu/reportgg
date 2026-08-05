/** Kanonik site adresi — sitemap/robots/canonical/OG mutlak URL'leri buradan.
 * Prod'da NEXT_PUBLIC_SITE_URL=https://report.gg (dev'de de default bu:
 * sitemap'ler localhost URL'i yayınlamasın). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://report.gg").replace(/\/+$/, "");

/**
 * Paylaşım kartları (1200×630).
 *
 * ⚠️ Neden elle yazılıyor: metadata **shallow** merge edilir — bir sayfa kendi
 * `openGraph` bloğunu yazdığı anda layout'unki (ve oraya iliştirilen
 * file-based görsel) komple düşer. Ölçüldü: /lol/tiers, /counters, /vs ve
 * koridor sayfalarında og:image HİÇ basılmıyordu, yalnız openGraph yazmayan
 * sayfalarda (örn. /about) görünüyordu. Next dokümanının önerdiği çözüm de
 * bu: ortak alanı değişkene çıkar ve her openGraph'a yay.
 *
 * URL'lerde hash sorgusu yok (Next kendi ürettiğinde cache-buster ekler);
 * yolun kendisi PNG'yi servis eder — doğrulandı.
 */
export const OG_BRAND = {
  url: `${SITE_URL}/opengraph-image`,
  width: 1200,
  height: 630,
  alt: "report.gg — League of Legends stats, builds and tier list",
} as const;

/** Şampiyon segmentinin kendi kartı (splash + yama/WR/örneklem). */
export const ogChampion = (champId: string, display: string) => ({
  url: `${SITE_URL}/lol/champions/${champId}/opengraph-image`,
  width: 1200,
  height: 630,
  alt: `${display} build, runes and counters on report.gg`,
});
