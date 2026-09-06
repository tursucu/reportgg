import type { Metadata } from "next";
import ForgotClient from "./ForgotClient";
import { authStrings } from "@/lib/authStrings";
import { requestLang } from "@/lib/i18nServer";
import { memberBase } from "@/lib/authServer";

export const metadata: Metadata = {
  title: "Reset password | report.gg",
  robots: { index: false, follow: false },
};

export default async function Page() {
  return <ForgotClient S={authStrings(await requestLang())} base={await memberBase()} />;
}
