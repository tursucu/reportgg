import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AccountClient from "./AccountClient";
import ServiceComingSoon from "./ServiceComingSoon";
import { authStrings } from "@/lib/authStrings";
import { requestLang } from "@/lib/i18nServer";
import { getSession, memberBase } from "@/lib/authServer";

export const metadata: Metadata = {
  title: "Account | report.gg",
  robots: { index: false, follow: false },
};

// Hesap kökü (member.report.gg/). SSR kuralı: oturum SUNUCUDA çözülür ve
// hesap dolu olarak gelir — istemci ilk fetch'i atlar (initial prop deseni).
export default async function Page() {
  const base = await memberBase();
  const S = authStrings(await requestLang());
  const session = await getSession();

  // Auth servisi henüz açık değilse kullanıcıyı login'e atmak anlamsız —
  // orada da aynı duvara çarpar. Dürüst durum kartı gösterilir.
  if (session.state === "unavailable") return <ServiceComingSoon S={S} />;
  if (session.state === "anon") redirect(`${base}/accounts/login`);

  return <AccountClient S={S} base={base} initial={session.user} />;
}
