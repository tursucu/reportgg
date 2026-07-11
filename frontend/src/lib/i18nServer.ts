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
