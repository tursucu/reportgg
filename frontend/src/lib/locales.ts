// Desteklenen diller (op.gg deseni: path-prefix locale — /tr, /ko, /ja...;
// öneksiz = en / x-default). Sözlükler sunucuda çözülür (i18nServer.ts),
// client bundle'a yalnız aktif dil iner; dil değişimi locale-URL'e navigasyon.

export interface LocaleDef {
  /** URL öneki + cookie değeri ("en" öneksiz servis edilir). */
  code: string;
  /** <html lang> + hreflang değeri. */
  htmlLang: string;
  /** Dil menüsünde görünen ad (kendi dilinde). */
  label: string;
  /** DDragon veri locale'i (şampiyon/eşya adları). */
  dd: string;
}

export const LOCALES: LocaleDef[] = [
  { code: "en", htmlLang: "en", label: "English", dd: "en_US" },
  { code: "tr", htmlLang: "tr", label: "Türkçe", dd: "tr_TR" },
  { code: "ko", htmlLang: "ko", label: "한국어", dd: "ko_KR" },
  { code: "ja", htmlLang: "ja", label: "日本語", dd: "ja_JP" },
  { code: "de", htmlLang: "de", label: "Deutsch", dd: "de_DE" },
  { code: "fr", htmlLang: "fr", label: "Français", dd: "fr_FR" },
  { code: "es", htmlLang: "es", label: "Español", dd: "es_ES" },
  { code: "it", htmlLang: "it", label: "Italiano", dd: "it_IT" },
  { code: "pt", htmlLang: "pt-BR", label: "Português", dd: "pt_BR" },
  { code: "ru", htmlLang: "ru", label: "Русский", dd: "ru_RU" },
  { code: "pl", htmlLang: "pl", label: "Polski", dd: "pl_PL" },
  { code: "zh-tw", htmlLang: "zh-TW", label: "繁體中文", dd: "zh_TW" },
  { code: "vi", htmlLang: "vi", label: "Tiếng Việt", dd: "vi_VN" },
  { code: "th", htmlLang: "th", label: "ไทย", dd: "th_TH" },
];

/** İçerik sayfası hreflang kümesi: dilsiz x-default + 14 dil varyantı.
 * (Şimdiye dek yalnız ana sayfadaydı; SEO denetimi bulgusuyla 2026-07-17'de
 * şampiyon/facet/vs/index sayfalarına da açıldı — lokalize aramalarda
 * doğru dil varyantının sıralanması için.)
 *
 * ⚠️ URL'ler localePath'ten üretilir: ana sayfada eskiden "/tr/" çıkıyordu ve
 * o adres 308'le "/tr"ye gidiyordu — **yönlendirmeye işaret eden hreflang'i
 * Google geçersiz sayar** (2026-08-05 denetim bulgusu R2). Sondaki slash
 * politikası tek: hiçbir yolun sonunda slash yok. */
export function hreflangAlternates(path: string): Record<string, string> {
  return Object.fromEntries([
    ["x-default", path],
    ...LOCALES.map((l) => [l.htmlLang, localePath(l.code, path)]),
  ]);
}

export const DEFAULT_LOCALE = "en";
export const LOCALE_CODES = LOCALES.map((l) => l.code);

export function isLocale(code: string | null | undefined): code is string {
  return !!code && LOCALE_CODES.includes(code);
}

export function localeDef(code: string): LocaleDef {
  return LOCALES.find((l) => l.code === code) ?? LOCALES[0];
}

/** Locale'li URL üretir: localePath("tr", "/lol/champions/Ahri") → "/tr/champions/Ahri". */
export function localePath(code: string, path: string): string {
  return code === DEFAULT_LOCALE ? path || "/" : `/${code}${path === "/" ? "" : path}`;
}

/** Accept-Language başlığından desteklenen ilk dili seçer ("tr-TR,tr;q=0.9..."). */
export function fromAcceptLanguage(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    if (!tag) continue;
    if (LOCALE_CODES.includes(tag)) return tag; // tam eşleşme (zh-tw dahil)
    const primary = tag.split("-")[0];
    if (tag.startsWith("zh")) return "zh-tw"; // tek Çince varyantımız
    if (LOCALE_CODES.includes(primary)) return primary;
  }
  return null;
}
