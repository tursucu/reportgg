import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SignupClient from "./SignupClient";
import { authStrings } from "@/lib/authStrings";
import { requestLang } from "@/lib/i18nServer";
import { getAuthConfig, getSession, memberBase } from "@/lib/authServer";
import { safeRedirectUrl } from "../redirect";

export const metadata: Metadata = {
  title: "Create account | report.gg",
  robots: { index: false, follow: false },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  const { redirect_url } = await searchParams;
  const base = await memberBase();
  const session = await getSession();
  // Girişliyse: açık bir dönüş adresi varsa oraya, yoksa hesap köküne
  // (member host'unda "/", ana host'ta "/member/").
  if (session.state === "ok") redirect(redirect_url ? safeRedirectUrl(redirect_url) : `${base}/`);

  const cfg = await getAuthConfig();

  return (
    <SignupClient
      S={authStrings(await requestLang())}
      base={base}
      redirectUrl={safeRedirectUrl(redirect_url)}
      googleEnabled={cfg?.googleEnabled ?? false}
    />
  );
}
