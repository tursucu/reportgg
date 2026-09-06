import { strings, type Lang, type Strings } from "./i18n";
import { fromAcceptLanguage, isLocale } from "./locales";
import ko from "./locales/ko";
import ja from "./locales/ja";
import de from "./locales/de";
import fr from "./locales/fr";
import es from "./locales/es";
import it from "./locales/it";
import pt from "./locales/pt";
import ru from "./locales/ru";
import pl from "./locales/pl";
import zhTW from "./locales/zh-tw";
import vi from "./locales/vi";
import th from "./locales/th";

// Sözlük çözümü YALNIZ sunucuda: layout aktif dilin tam sözlüğünü çözer ve
// PrefsProvider'a prop geçer — 14 dilin sözlüğü client bundle'a girmez.
// Eksik anahtar EN'e düşer (çeviriler Partial<Strings>).

const dicts: Record<string, Partial<Strings>> = {
  tr: strings.tr,
  ko,
  ja,
  de,
  fr,
  es,
  it,
  pt,
  ru,
  pl,
  "zh-tw": zhTW,
  vi,
  th,
};

export function resolveStrings(lang: Lang): Strings {
  if (lang === "en") return strings.en;
  const d = dicts[lang];
  return d ? { ...strings.en, ...d } : strings.en;
}

/** İstek dili: URL locale öneki (proxy x-locale) > cookie > Accept-Language > en. */
export async function requestLang(): Promise<Lang> {
  const { cookies, headers } = await import("next/headers");
  const hdrs = await headers();
  const jar = await cookies();
  const urlLocale = hdrs.get("x-locale");
  if (isLocale(urlLocale)) return urlLocale;
  const cookieLang = jar.get("rl-lang")?.value;
  if (isLocale(cookieLang)) return cookieLang;
  return fromAcceptLanguage(hdrs.get("accept-language")) ?? "en";
}

/**
 * YALNIZ URL'deki locale öneki (proxy'nin x-locale'i), cookie/Accept-Language
 * fallback'i YOK — canonical üretiminin tek doğru kaynağı.
 *
 * requestLang() burada kullanılamaz: öneksiz `/lol/champions/Ahri` adresini
 * Türkçe cookie'li bir tarayıcı istediğinde canonical `/tr/lol/champions/Ahri`
 * olurdu; yani sayfa KENDİ URL'ini değil başka bir URL'i kanonikleştirirdi.
 * Öneki olmayan istek her zaman "en" sayılır.
 */
export async function urlLocale(): Promise<Lang> {
  const { headers } = await import("next/headers");
  const seg = (await headers()).get("x-locale");
  return isLocale(seg) ? seg : "en";
}

/**
 * Bir içerik sayfasının `alternates` bloğu: **kendine dönen** canonical +
 * 14 dil hreflang'i.
 *
 * Neden kritik (2026-08-05 denetim bulgusu R1): canonical dilsiz sabitti, yani
 * `/tr/lol/champions/Aatrox` sayfası Google'a "ben İngilizce sayfanın
 * kopyasıyım, onu indeksle" diyordu. **13 dilin tamamı bu yüzden index dışı
 * kalıyordu**; üstelik canonical hreflang ile çeliştiği için Google hreflang
 * setini de bütünüyle yok sayıyordu — çeviri emeği arama motoruna hiç
 * ulaşmıyordu. (op.gg'de de aynı hata var, bkz. docs/seo-mimarisi.md §4;
 * kopyalanacak bir desen değil.)
 */
export async function seoAlternates(path: string) {
  const { hreflangAlternates, localePath } = await import("./locales");
  return {
    canonical: localePath(await urlLocale(), path),
    languages: hreflangAlternates(path),
  };
}
