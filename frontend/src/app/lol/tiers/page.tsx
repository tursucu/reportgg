import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import TiersClient from "./TiersClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";

export const metadata: Metadata = {
  title: "LoL Tier Listesi — Metanın En İyi Şampiyonları | report.gg",
  description:
    "League of Legends tier listesi: güncel patch'te rol rol en güçlü şampiyonlar, S-A-B-C bantları ve winrate/pickrate temelli puanlama.",
  alternates: { canonical: "/lol/tiers", languages: hreflangAlternates("/lol/tiers") },
};

export default async function Page() {
  const initial = await serverOp<{ patches: string[]; championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
  );
  return <TiersClient initial={initial} />;
}
