import type { Metadata } from "next";
import LeaderboardClient from "./LeaderboardClient";
import { serverOp } from "@/lib/serverGql";
import type { LeaderboardRow } from "@/lib/graphql";

export const metadata: Metadata = {
  title: "LoL Liderlik Tablosu — Challenger Sıralaması | report.gg",
  description:
    "League of Legends liderlik tablosu: bölge bölge Challenger/Grandmaster/Master sıralaması, LP ve kazanma oranları — canlı takip edilen ladder.",
  alternates: { canonical: "/leaderboard" },
};

export default async function Page() {
  const data = await serverOp<{ leaderboard: LeaderboardRow[] }>("leaderboardTop", {
    r: "euw1",
    n: 100,
  });
  return <LeaderboardClient initial={data?.leaderboard ?? null} />;
}
