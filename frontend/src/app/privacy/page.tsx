import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal";

// Gizlilik politikası — RSO (Riot Sign-On) kaydı ve AdSense/GDPR uyumu için
// zorunlu yüzey. Footer feragatı gibi HER dilde sabit İngilizce (sektör
// pratiği; op.gg de yasal metinleri İngilizce tutar).

export const metadata: Metadata = {
  title: "Privacy Policy | report.gg",
  description:
    "How report.gg collects, uses and protects data: public Riot Games API game data, analytics, cookies and your choices.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="July 19, 2026">
      <LegalSection heading="1. Who we are">
        report.gg (&quot;we&quot;, &quot;us&quot;) is a statistics and analytics platform for
        League of Legends. This policy explains what data we process, why, and the choices
        you have. Questions and requests: <strong>contact@report.gg</strong>.
      </LegalSection>

      <LegalSection heading="2. Game data from the Riot Games API">
        We display publicly available game data obtained through the official Riot Games
        API: summoner profiles (Riot ID, level, rank), match history and in-game
        statistics, and regional leaderboards. This data is provided by Riot Games and is
        already public within the game ecosystem. We process it on the basis of legitimate
        interest — providing game statistics and analysis to the player community. We do
        not collect real names, contact details or any off-game identity from the Riot API.
      </LegalSection>

      <LegalSection heading="3. Data we collect from you">
        report.gg does not require an account. When you visit the site we process: (a)
        standard technical logs (IP address, browser type) needed to operate and secure the
        service; (b) anonymous usage analytics (pages viewed, session duration) via Google
        Analytics and our own aggregate counters; (c) your preferences (theme, language)
        stored locally in your browser. If you sign in with Riot Sign-On in the future, we
        will additionally store the account identifier Riot provides, solely to link your
        game profile.
      </LegalSection>

      <LegalSection heading="4. Cookies and advertising">
        We use cookies and similar technologies for: remembering preferences, measuring
        traffic (Google Analytics), and serving ads (Google AdSense). Third-party vendors,
        including Google, use cookies to serve ads based on your prior visits to this and
        other websites. You can opt out of personalized advertising at{" "}
        <a href="https://www.google.com/settings/ads">Google Ads Settings</a>, and manage
        cookies in your browser settings.
      </LegalSection>

      <LegalSection heading="5. Data retention and removal">
        Aggregate statistics (champion win rates and similar) contain no personal
        identifiers and are kept indefinitely. Individual match and profile data is
        retained while it remains relevant to current game seasons. If you want your
        profile removed from report.gg, email <strong>contact@report.gg</strong> from a
        verifiable address with your Riot ID; we will process removal requests within 30
        days. Note that the underlying data remains available from Riot Games regardless
        of removal here.
      </LegalSection>

      <LegalSection heading="6. Sharing">
        We do not sell personal data. Data is shared only with the processors named above
        (Google Analytics, Google AdSense) and when required by law.
      </LegalSection>

      <LegalSection heading="7. Changes">
        We may update this policy as the service evolves. Material changes will be
        reflected on this page with an updated date above.
      </LegalSection>
    </LegalPage>
  );
}
