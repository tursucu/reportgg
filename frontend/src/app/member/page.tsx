import type { Metadata } from "next";
import { headers } from "next/headers";
import MemberHome from "./MemberHome";

export const metadata: Metadata = {
  title: "Account | report.gg",
  robots: { index: false, follow: false },
};

export default async function Page() {
  // member host'unda linkler öneksiz (/accounts/login), ana host'tan
  // /member/... erişiminde önekli — proxy x-member başlığı söyler.
  const isMemberHost = (await headers()).get("x-member") === "1";
  const base = isMemberHost ? "" : "/member";
  return <MemberHome loginHref={`${base}/accounts/login`} />;
}
