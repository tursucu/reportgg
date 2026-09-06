/**
 * Kimlik (auth) sözleşmesi — frontend tarafı.
 *
 * Ürün kararı (2026-08-19): kimlik = **Google OAuth + e-posta/şifre**.
 * RSO BEKLENMİYOR; oyuncu kendi Riot hesabını **simge doğrulamasıyla**
 * sahiplenir (kullanıcı başına tek hesap).
 *
 * ⚠️ 2026-08-20 DÜZELTMESİ — sözleşme REST DEĞİL GraphQL.
 * Bu dosyanın ilk hali `/auth/session`, `/auth/login`… gibi REST uçları
 * varsayıyordu; backend o uçları HİÇ açmadı (ölçüldü: `/auth/session` → 404
 * text/plain). Sonuç: giriş ekranları "hesap sistemi henüz açık değil"
 * moduna düşüyordu, tek satır bile çalışmıyordu. Gerçek yüzey:
 *
 *   query   me: Me                       → oturum yoksa null (hata DEĞİL)
 *   query   authConfig: AuthConfig!      → googleEnabled / googleStartPath / mailer
 *   mutation register(email,password)    → AuthPayload
 *   mutation login(email,password)       → AuthPayload
 *   mutation logout                      → Boolean
 *   mutation requestPasswordReset(email) → Boolean (HER ZAMAN true)
 *   mutation resetPassword(token,pw)     → AuthPayload
 *   mutation verifyEmail(token)          → AuthPayload
 *   mutation resendVerification          → Boolean
 *   mutation changePassword(old,new)     → AuthPayload
 *   mutation startAccountClaim(g,t,r)    → ClaimPayload
 *   mutation verifyAccountClaim          → ClaimPayload  (argümansız: bekleyen claim)
 *   mutation releaseAccount              → AuthPayload
 *
 * Oturum **HttpOnly `rgg_session` çerezinde** taşınır; mutasyonlar token
 * DÖNDÜRMEZ. Bu yüzden tarayıcıdan giden her auth çağrısı
 * `credentials: "include"` ile gider (lib/graphql.ts `op()`) ve `/api/gql`
 * proxy'si Cookie/Set-Cookie'yi iki yönde geçirir.
 *
 * Sorgu gövdeleri yine yalnız `gqlOps.server.ts`'te — istemci yalnız
 * operasyon ADI gönderir (değişmez kural korunuyor).
 *
 * Google OAuth: `authConfig.googleEnabled` false iken buton GİZLENİR.
 * Açıldığında başlangıç yolu backend'in HTTP kökünde (`/auth/google/start`),
 * `/api/auth/*` tüneli üzerinden çağrılır — 302 dansı GraphQL'e sığmaz.
 */

import { op } from "./graphql";

/** Backend'in yazdığı oturum çerezi (internal/auth/http.go: SessionCookie). */
export const SESSION_COOKIE = "rgg_session";

/** Sahiplenilmiş Riot hesabı (kullanıcı başına en fazla 1). */
export interface ClaimedAccount {
  puuid: string;
  gameName: string;
  tagLine: string;
  /** Platform/bölge anahtarı (kr, euw1…) — URL'de lib/regions.ts ile eşlenir. */
  region: string;
  claimedAt: string;
}

/** Bekleyen simge meydan okuması. */
export interface AccountClaim {
  gameName: string;
  tagLine: string;
  region: string;
  /** Oyunda seçilmesi gereken profil simgesi. */
  targetIcon: number;
  /** Meydan okuma açılırken takılı olan simge (hedef bundan farklıdır). */
  fromIcon: number;
  expiresAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  /** free | premium */
  plan: string;
  account: ClaimedAccount | null;
  pendingClaim: AccountClaim | null;
}

export interface AuthConfig {
  googleEnabled: boolean;
  googleStartPath: string;
  mailer: string;
}

export interface AuthErrorPayload {
  /** INVALID_EMAIL | WEAK_PASSWORD | EMAIL_TAKEN | INVALID_CREDENTIALS | … */
  code: string;
  message: string;
}

export interface AuthPayload {
  me: AuthUser | null;
  error: AuthErrorPayload | null;
}

export interface ClaimPayload {
  claim: AccountClaim | null;
  me: AuthUser | null;
  error: AuthErrorPayload | null;
}

/**
 * Tek çağrı yolu. Dönen üç durum:
 *   { ok:true, data }                  → başarı
 *   { ok:false, code }                 → tipli üyelik hatası (AuthError.code)
 *   { ok:false, unavailable:true }     → ağ/sistem arızası (ekran dürüst
 *                                        "şu an erişilemiyor" der; sahte
 *                                        başarı ÜRETİLMEZ)
 */
export type AuthResult<T> =
  | { ok: true; data: T; code: null; unavailable: false }
  | { ok: false; data: null; code: string | null; unavailable: boolean };

const FAILED: AuthResult<never> = { ok: false, data: null, code: null, unavailable: true };

/** AuthPayload/ClaimPayload dönen mutasyonlar için ortak sarmalayıcı. */
export async function authMutation<T extends { error: AuthErrorPayload | null }>(
  name: string,
  vars?: Record<string, unknown>,
): Promise<AuthResult<T>> {
  try {
    const data = await op<Record<string, T>>(name, vars);
    const payload = data?.[name];
    if (!payload) return FAILED;
    if (payload.error) {
      return { ok: false, data: null, code: payload.error.code, unavailable: false };
    }
    return { ok: true, data: payload, code: null, unavailable: false };
  } catch {
    return FAILED;
  }
}

/** Boolean dönen mutasyonlar (logout, requestPasswordReset, resendVerification). */
export async function authBoolean(
  name: string,
  vars?: Record<string, unknown>,
): Promise<AuthResult<boolean>> {
  try {
    const data = await op<Record<string, boolean>>(name, vars);
    return { ok: true, data: data?.[name] ?? false, code: null, unavailable: false };
  } catch {
    return FAILED;
  }
}

/** Oturumu istemciden tazele (SSR ilk yükü varken normalde gerekmez). */
export async function fetchMe(): Promise<AuthUser | null> {
  try {
    return (await op<{ me: AuthUser | null }>("me")).me;
  } catch {
    return null;
  }
}
