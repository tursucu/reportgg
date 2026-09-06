/**
 * Üyelik yüzeyinin tabanı (header'daki giriş/hesap linkleri buradan).
 *
 * Varsayılan GÖRELİ `/member`: tek host'ta (dev, preview, tek konteynerli
 * kurulum) hiçbir yapılandırma gerekmeden çalışır — proxy.ts member host'unu
 * zaten aynı ağaca rewrite ediyor, yani iki adres de aynı sayfayı verir.
 * Prod'da `NEXT_PUBLIC_MEMBER_URL=https://member.report.gg` verilerek op.gg
 * deseni (member.op.gg) tam uygulanır.
 *
 * Sunucuda ve istemcide AYNI değer (NEXT_PUBLIC_*, build-time) → hidrasyon
 * uyuşmazlığı yok.
 */
export const MEMBER_URL = (process.env.NEXT_PUBLIC_MEMBER_URL ?? "/member").replace(/\/+$/, "");

/** `/accounts/login` gibi bir üyelik yolunu tam adrese çevirir. */
export function memberUrl(path: string): string {
  return `${MEMBER_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
