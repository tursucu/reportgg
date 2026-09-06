import { SITE_URL } from "@/lib/site";

/**
 * Açık yönlendirme (open redirect) koruması.
 *
 * Giriş sonrası dönülecek adres URL'den geliyor (op.gg paritesi:
 * ?redirect_url=...). Yalnız kendi origin'lerimiz kabul edilir; başka bir
 * host'a dönmek kimlik avı için bulunmaz nimet olurdu.
 *
 * ⚠️ GÖRELİ YOL MUTLAKLAŞTIRILIR: header'daki "Giriş yap" linki `/lol/...`
 * gibi göreli bir dönüş yolu taşıyor, ama giriş ekranı prod'da AYRI HOST'ta
 * (member.report.gg). Göreli değeri olduğu gibi döndürseydik kullanıcı
 * member.report.gg/lol/... adresine düşerdi. Taban SITE_URL (dev'de
 * NEXT_PUBLIC_SITE_URL ile localhost olabilir — bu yüzden izin listesi
 * sabit değil, tabandan türetilir).
 */

/** Kabul edilen origin'ler: yapılandırılmış site + prod alan adları. */
function allowedOrigins(): string[] {
  const out = new Set(["https://report.gg", "https://www.report.gg", "https://member.report.gg"]);
  try {
    out.add(new URL(SITE_URL).origin);
  } catch {
    /* SITE_URL bozuksa sabit liste yeter */
  }
  return [...out];
}

export function safeRedirectUrl(raw: string | undefined): string {
  const home = `${SITE_URL}/`;
  if (!raw) return home;
  // "//evil.com" protokol-göreli: göreli DEĞİL, elenir.
  if (raw.startsWith("/") && !raw.startsWith("//")) return `${SITE_URL}${raw}`;
  try {
    return allowedOrigins().includes(new URL(raw).origin) ? raw : home;
  } catch {
    return home;
  }
}
