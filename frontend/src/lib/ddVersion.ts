import { DD_FALLBACK_PATCH } from "./ddragon";

/**
 * DDragon sürümünü versions.json'dan çözer (24 saat önbellek).
 *
 * Neden var: sürüm elle pinliydi ve iki kez bayatladı — Locke çıktığında pin
 * 16.13.1'de kalınca yeni şampiyonun sayfası da sitemap girdisi de HİÇ
 * oluşmadı; rakipler pre-release sayfayla sıralanırken bizim o şampiyonumuz
 * yoktu. Artık yeni yama DDragon'a düştüğü gün varlık URL'leri ve şampiyon
 * envanteri kendiliğinden güncellenir.
 *
 * Ağ hatası ya da beklenmedik biçimde emniyet ağına düşer (DD_FALLBACK_PATCH):
 * bayat sürüm, kırık sayfadan iyidir.
 */
const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";

export async function resolveDdPatch(): Promise<string> {
  try {
    const res = await fetch(VERSIONS_URL, { next: { revalidate: 86400 } });
    if (!res.ok) return DD_FALLBACK_PATCH;
    const list = (await res.json()) as unknown;
    if (!Array.isArray(list) || typeof list[0] !== "string") return DD_FALLBACK_PATCH;
    // Biçim doğrulaması: "16.15.1". Riot ara sıra "lolpatch_x.y" gibi
    // girdiler yayımladı — CDN yolunda kullanılamayan bir değer tüm ikonları
    // kırardı, o yüzden desene uymayanı almıyoruz.
    return /^\d+\.\d+\.\d+$/.test(list[0]) ? list[0] : DD_FALLBACK_PATCH;
  } catch {
    return DD_FALLBACK_PATCH;
  }
}
