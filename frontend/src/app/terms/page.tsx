import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal";

// Kullanım koşulları — RSO kaydının istediği ikinci zorunlu yüzey.
// Her dilde sabit İngilizce (bkz. privacy/page.tsx notu).

export const metadata: Metadata = {
  title: "Terms of Service | report.gg",
  description:
    "Terms of Service for report.gg — the League of Legends statistics platform.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="July 19, 2026">
      <LegalSection heading="1. Acceptance">
        By accessing report.gg you agree to these terms. If you do not agree, please do
        not use the service.
      </LegalSection>

      <LegalSection heading="2. The service">
        report.gg provides statistics, rankings and analysis for League of Legends, built
        on publicly available data from the official Riot Games API. The service is
        provided free of charge and is supported by advertising.
      </LegalSection>

      <LegalSection heading="3. Riot Games">
        report.gg is not endorsed by Riot Games and does not reflect the views or opinions
        of Riot Games or anyone officially involved in producing or managing Riot Games
        properties. Riot Games and all associated properties are trademarks or registered
        trademarks of Riot Games, Inc. Game data, champion names, images and other game
        assets remain the property of Riot Games, Inc.
      </LegalSection>

      <LegalSection heading="4. Acceptable use">
        You agree not to: (a) access the service through automated means (scraping, bots)
        or attempt to overload it; (b) attempt to gain unauthorized access to our systems
        or data; (c) use the service to harass other players or in violation of any
        applicable law or the Riot Games Terms of Service.
      </LegalSection>

      <LegalSection heading="5. No warranty">
        The service and all statistics are provided &quot;as is&quot; without warranty of
        any kind. Scores, ratings and analysis are statistical estimates derived from
        public game data and may be incomplete or inaccurate. We do not guarantee
        uninterrupted availability of the service.
      </LegalSection>

      <LegalSection heading="6. Limitation of liability">
        To the maximum extent permitted by law, report.gg shall not be liable for any
        indirect, incidental or consequential damages arising from your use of the
        service.
      </LegalSection>

      <LegalSection heading="7. Changes and contact">
        We may modify these terms as the service evolves; continued use after changes
        constitutes acceptance. Questions: <strong>contact@report.gg</strong>.
      </LegalSection>
    </LegalPage>
  );
}
