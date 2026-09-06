import { cache } from "react";
import { cookies, headers } from "next/headers";
import { GQL_OPS } from "./gqlOps.server";
import { SESSION_COOKIE, type AuthConfig, type AuthUser } from "./authApi";

/**
 * Sunucu-öncelikli oturum okuma (SSR kuralı: admin hariç her sayfa sunucudan
 * dolu gelir). Üye sayfaları VE header oturumu BU fonksiyonla çözer; istemci
 * ilk fetch'i atlar, `initial` prop'uyla çizer.
 *
 * Üç durumlu dönüş, `/lol/[region]/[slug]` desenindeki gibi:
 *   { state:"anon" }        → oturum yok (giriş ekranına yönlendir)
 *   { state:"ok", user }    → oturum var
 *   { state:"unavailable" } → backend erişilemiyor — kullanıcıyı login'e
 *                             atmayız (sonsuz tur olurdu), ekran dürüst bir
 *                             "şu an erişilemiyor" durumu gösterir.
 *
 * ⚡ Maliyet notu: header her sayfada oturum durumu ister. Çerez YOKSA hiç
 * ağ isteği yapılmaz — anonim ziyaretçi (trafiğin ezici çoğunluğu) için ek
 * gecikme sıfırdır. Yalnız çerezi olan kullanıcıda backend'e tek `me` sorgusu
 * gider; aynı render içinde tekrar çağrılırsa React cache'inden döner.
 */

const BACKEND = process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";

export type SessionState =
  | { state: "ok"; user: AuthUser }
  | { state: "anon"; user: null }
  | { state: "unavailable"; user: null };

const ANON: SessionState = { state: "anon", user: null };
const UNAVAILABLE: SessionState = { state: "unavailable", user: null };

/** Kayıtlı operasyonu oturum çereziyle backend'e sorar (yalnız OKUMA). */
async function serverAuthOp<T>(name: string, cookie: string | null): Promise<T | null> {
  const query = GQL_OPS[name];
  if (!query) return null;
  const res = await fetch(BACKEND, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ query, variables: {} }),
    cache: "no-store",
    // Header oturum okuması: kısa timeout. Backend arızalıysa sayfa
    // 5 saniye beklemek yerine anonim header'la çizilir (giriş linki
    // her hâlükârda doğru eylem).
    signal: AbortSignal.timeout(2500),
  });
  const json = (await res.json()) as { data?: T };
  return json.data ?? null;
}

// React cache(): layout (header) ve sayfa aynı render'da oturumu sorarsa
// backend'e TEK istek gider.
export const getSession = cache(async function getSession(): Promise<SessionState> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  // Çerez yoksa kullanıcı kesinlikle anonim: backend'e sormaya gerek yok.
  if (!token) return ANON;
  try {
    const data = await serverAuthOp<{ me: AuthUser | null }>(
      "me",
      `${SESSION_COOKIE}=${token}`,
    );
    if (!data) return UNAVAILABLE;
    // me:null = çerez var ama oturum geçersiz/süresi dolmuş → anonim.
    return data.me ? { state: "ok", user: data.me } : ANON;
  } catch {
    return UNAVAILABLE;
  }
});

/** Giriş ekranının yetenekleri (Google butonu gösterilsin mi). */
export async function getAuthConfig(): Promise<AuthConfig | null> {
  try {
    const data = await serverAuthOp<{ authConfig: AuthConfig }>("authConfig", null);
    return data?.authConfig ?? null;
  } catch {
    return null;
  }
}

/**
 * member host'unda linkler öneksiz (/accounts/login), ana host'tan
 * /member/... ile erişimde önekli — proxy x-member başlığı söyler.
 */
export async function memberBase(): Promise<string> {
  return (await headers()).get("x-member") === "1" ? "" : "/member";
}
