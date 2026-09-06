import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LoginClient from "./LoginClient";
import { authStrings } from "@/lib/authStrings";
import { requestLang } from "@/lib/i18nServer";
import { getAuthConfig, getSession, memberBase } from "@/lib/authServer";
import { safeRedirectUrl } from "../redirect";

// member.report.gg/accounts/login (op.gg paritesi: member.op.gg/accounts/login
// ?redirect_url=...). Hesap sayfaları indekslenmez.
//
// Kimlik: Google OAuth + e-posta/şifre. RSO YOK (2026-08-19 ürün kararı) —
// oyuncu Riot hesabını hesap sayfasındaki simge doğrulamasıyla sahiplenir.

export const metadata: Metadata = {
  title: "Sign in | report.gg",
  robots: { index: false, follow: false },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string; error?: string }>;
}) {
  const { redirect_url, error } = await searchParams;
  const base = await memberBase();
  // SSR kuralı: oturum sunucuda çözülür — girişli kullanıcı login ekranını
  // hiç görmez (istemci yönlendirmesi = bir kare boyunca yanlış ekran).
  const session = await getSession();
  // Girişliyse: açık bir dönüş adresi varsa oraya, yoksa hesap köküne
  // (member host'unda "/", ana host'ta "/member/").
  if (session.state === "ok") redirect(redirect_url ? safeRedirectUrl(redirect_url) : `${base}/`);

  // Google butonu yalnız client id tanımlıysa çizilir (authConfig.googleEnabled).
  const cfg = await getAuthConfig();

  return (
    <LoginClient
      S={authStrings(await requestLang())}
      base={base}
      redirectUrl={safeRedirectUrl(redirect_url)}
      initialError={error ?? null}
      googleEnabled={cfg?.googleEnabled ?? false}
    />
  );
}
