import type { Metadata } from "next";
import LoginClient from "./LoginClient";

// member.report.gg/accounts/login (op.gg paritesi: member.op.gg/accounts/login
// ?redirect_url=...). Hesap sayfaları indekslenmez.

export const metadata: Metadata = {
  title: "Sign in | report.gg",
  robots: { index: false, follow: false },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  const { redirect_url } = await searchParams;
  // Açık yönlendirme koruması: yalnız kendi origin'lerimize dönülür.
  const safe =
    redirect_url && /^https:\/\/(www\.)?report\.gg(\/|$)/.test(redirect_url)
      ? redirect_url
      : "https://report.gg/";
  return (
    <LoginClient
      rsoClientId={process.env.NEXT_PUBLIC_RSO_CLIENT_ID ?? ""}
      redirectUrl={safe}
      callbackUrl="https://member.report.gg/oauth/rso/callback"
    />
  );
}
