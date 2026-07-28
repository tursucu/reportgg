import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal";
import { hreflangAlternates } from "@/lib/locales";

// Hakkımızda + iletişim — AdSense/yayıncı ağı beklentisi (kim bu site, kim
// yazıyor, nasıl ulaşılır) ve okuyucu güveni. Sabit İngilizce (yasal sayfa deseni).

export const metadata: Metadata = {
  title: "About report.gg — Who We Are and How the Data Works",
  description:
    "report.gg is an independent League of Legends analytics platform. How we collect data from the official Riot API, what we build with it, and how to reach us.",
  alternates: { canonical: "/about", languages: hreflangAlternates("/about") },
};

export default function AboutPage() {
  return (
    <LegalPage title="About report.gg" updated="July 28, 2026">
      <LegalSection heading="What this site is">
        report.gg is an independent analytics platform for League of Legends. We track
        ranked ladders across all 15 Riot regions, store the matches those players
        produce, and turn them into champion statistics, build recommendations, player
        profiles and performance analysis. Everything is free to read and there is no
        account requirement.
      </LegalSection>

      <LegalSection heading="Where the data comes from">
        All game data is retrieved from the official Riot Games API under a production
        API key. We crawl the ranked leagues continuously, download the matches those
        players play, and aggregate them into per-patch, per-region and per-rank
        statistics. Nothing is scraped from other sites, and no data is purchased from
        third parties. Match timelines are folded into aggregate counters and then
        deleted — we keep the conclusions, not a permanent copy of every game state.
      </LegalSection>

      <LegalSection heading="What makes our analysis different">
        Most platforms give you a single opaque rating per game. We split performance
        into laning, mid game and late game phases and publish the formula behind each
        one, so a score can be checked rather than trusted. The same principle drives
        Playstyle DNA, our six-axis behavioural profile: every axis states what feeds it,
        and every climbing tip carries the sample size it was computed from. When we do
        not have enough games to say something meaningful, we say nothing instead of
        producing a confident guess.
      </LegalSection>

      <LegalSection heading="Who runs it">
        report.gg is built and maintained by a small independent team, not by a studio or
        an esports organisation. The project has been in development since 2015 and
        launched publicly in July 2026. We write our own guides and articles; nothing on
        this site is syndicated or auto-generated prose.
      </LegalSection>

      <LegalSection heading="Contact">
        Questions, corrections, data removal requests or partnership enquiries:{" "}
        <strong>contact@report.gg</strong>. We read everything and reply to anything that
        needs a reply. Corrections to statistics or guides are especially welcome — if a
        number on this site looks wrong, tell us and we will check it.
      </LegalSection>

      <LegalSection heading="Riot Games">
        report.gg is not endorsed by Riot Games and does not reflect the views or opinions
        of Riot Games or anyone officially involved in producing or managing League of
        Legends. League of Legends and Riot Games are trademarks or registered trademarks
        of Riot Games, Inc.
      </LegalSection>
    </LegalPage>
  );
}
