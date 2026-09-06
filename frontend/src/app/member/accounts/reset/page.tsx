import type { Metadata } from "next";
import ResetClient from "./ResetClient";
import { authStrings } from "@/lib/authStrings";
import { requestLang } from "@/lib/i18nServer";
import { memberBase } from "@/lib/authServer";

export const metadata: Metadata = {
  title: "Choose a new password | report.gg",
  robots: { index: false, follow: false },
};

// Sıfırlama bağlantısının indiği ekran: /accounts/reset?token=...
// Token yalnız istemciden backend'e geçer, sayfada saklanmaz.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <ResetClient
      S={authStrings(await requestLang())}
      base={await memberBase()}
      token={token ?? ""}
    />
  );
}
