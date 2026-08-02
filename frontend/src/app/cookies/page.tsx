import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal";
import CookieSettingsLink from "@/components/CookieSettingsLink";

// Çerez politikası — banner'ın ("Çerez Politikası" bağlantısı) ve footer'ın
// işaret ettiği yüzey. AdSense/GDPR/KVKK için gerekli; privacy ve terms gibi
// HER dilde sabit İngilizce (sektör pratiği, RSO kaydı da bu dili bekliyor).
//
// Rakiplerin (mobalytics) çerez sayfasından farkı: burada GERÇEK çerezlerimiz
// ad ad listeli. "Google Analytics kullanıyoruz" demek yerine hangi çerezin ne
// kadar yaşadığını yazmak hem denetimde hem kullanıcı güveninde işe yarıyor.

export const metadata: Metadata = {
  title: "Cookie Policy | report.gg",
  description:
    "Which cookies report.gg uses, what each one does, how long it lives, and how to change your choices at any time.",
  alternates: { canonical: "/cookies" },
};

const cell: React.CSSProperties = {
  padding: "9px 11px",
  fontSize: 12.5,
  lineHeight: 1.55,
  color: "var(--mut)",
  verticalAlign: "top",
  borderTop: "1px solid var(--t06)",
};

const head: React.CSSProperties = {
  padding: "8px 11px",
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: ".05em",
  textTransform: "uppercase",
  color: "var(--faint)",
  textAlign: "left",
};

function Table({ rows }: { rows: [string, string, string, string][] }) {
  return (
    <div
      style={{
        marginTop: 10,
        border: "1px solid var(--t08)",
        borderRadius: 12,
        overflowX: "auto",
        background: "var(--card)",
      }}
    >
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
        <thead>
          <tr>
            <th style={head}>Name</th>
            <th style={head}>Provider</th>
            <th style={head}>Purpose</th>
            <th style={head}>Lifetime</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              <td style={{ ...cell, fontWeight: 700, color: "var(--ink)", whiteSpace: "nowrap" }}>
                {r[0]}
              </td>
              <td style={{ ...cell, whiteSpace: "nowrap" }}>{r[1]}</td>
              <td style={cell}>{r[2]}</td>
              <td style={{ ...cell, whiteSpace: "nowrap" }}>{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CookiesPage() {
  return (
    <LegalPage title="Cookie Policy" updated="August 2, 2026">
      <LegalSection heading="1. What cookies are">
        Cookies are small text files a website stores in your browser. We also use
        equivalent browser storage (localStorage) for the same kinds of purposes. In this
        policy &quot;cookies&quot; covers both. Some are set by report.gg (first-party) and
        some by services we embed, such as Google (third-party).
      </LegalSection>

      <LegalSection heading="2. Your choice">
        The first time you visit, a banner asks what we may use. Strictly necessary
        cookies are always on because the site cannot work without them; analytics and
        advertising cookies are only used if you allow them. You can change your mind at
        any moment — nothing is permanent.
      </LegalSection>
      <CookieSettingsLink />

      <LegalSection heading="3. Strictly necessary">
        These keep the site working and secure. They store no advertising identifier and
        are not used to profile you.
      </LegalSection>
      <Table
        rows={[
          ["rl-lang", "report.gg", "Remembers the interface language you chose.", "1 year"],
          ["rl-theme", "report.gg", "Remembers light or dark theme.", "1 year"],
          [
            "__cf_bm",
            "Cloudflare",
            "Distinguishes humans from bots so the site stays available under attack.",
            "30 minutes",
          ],
          [
            "rl-region, rl-recent, rl-favs",
            "report.gg",
            "Your selected region, recent searches and favourite summoners. Stored in your browser only — never sent to us.",
            "Until you clear them",
          ],
        ]}
      />

      <LegalSection heading="4. Analytics">
        Used only with your consent. They tell us which pages are read and how long
        sessions last, so we know what to improve. We do not sell this data and do not use
        it to identify you personally.
      </LegalSection>
      <Table
        rows={[
          ["_ga, _ga_*", "Google Analytics", "Distinguishes visitors and sessions for aggregate traffic reports.", "Up to 2 years"],
          [
            "rl-sid",
            "report.gg",
            "A random session identifier for our own page-view and live-visitor counters. Contains no personal data.",
            "Until you clear it",
          ],
        ]}
      />

      <LegalSection heading="5. Advertising">
        report.gg is free and paid for by ads. With your consent, Google AdSense may set
        cookies to measure ad performance, limit how often you see the same ad, and make
        ads more relevant. If you decline, you still see ads — they are simply not
        personalised, and Google is instructed not to store an advertising identifier.
      </LegalSection>
      <Table
        rows={[
          ["__gads, __gpi", "Google", "Ad delivery, frequency capping and measurement.", "Up to 13 months"],
          ["IDE, test_cookie", "Google (DoubleClick)", "Measures ad interaction and personalises ads.", "Up to 13 months"],
        ]}
      />

      <LegalSection heading="6. How we enforce your choice">
        We implement Google Consent Mode v2. Before any Google tag runs, consent for ad
        storage, ad personalisation, ad user data and analytics storage is set to
        &quot;denied&quot;. Those signals flip to &quot;granted&quot; only for the
        categories you accept, and our own analytics beacon does not run at all without
        analytics consent.
      </LegalSection>

      <LegalSection heading="7. Managing cookies in your browser">
        Independently of the choices above, every major browser lets you block or delete
        cookies from its settings. Blocking strictly necessary cookies may break parts of
        the site (for example your language will reset on each visit). You can also opt out
        of personalised advertising across the web at{" "}
        <a href="https://www.google.com/settings/ads">Google Ads Settings</a>.
      </LegalSection>

      <LegalSection heading="8. Changes and contact">
        If we add a new cookie category, the banner asks again rather than assuming your
        previous answer covers it. Questions or requests:{" "}
        <strong>contact@report.gg</strong>. See also our{" "}
        <a href="/privacy">Privacy Policy</a>.
      </LegalSection>
    </LegalPage>
  );
}
