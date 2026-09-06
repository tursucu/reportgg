import type { Metadata } from "next";
import Link from "next/link";
import ContactForm from "./ContactForm";
import { contactStrings } from "./strings";
import { SITE_URL } from "@/lib/site";
import { requestLang, seoAlternates } from "@/lib/i18nServer";

// /contact — AdSense/yayıncı ağı ve okuyucu güveni için zorunlu yüzey.
// Rota HİÇ YOKTU (404 dönüyordu) ve reddin gerekçelerinden biri buydu.
//
// ⚠️ 2026-08-20 (QA bulgusu): sayfa yasal sayfa deseninden (sabit İngilizce)
// yazılmıştı — `/tr/contact` İngilizce başlık dönüyordu. Artık head de gövde
// de İSTEK DİLİNDE (`./strings.ts`, en+tr dolu; kalan 12 dil EN'e düşer,
// sitenin genel kuralı). Canonical kendine döner + 14 dil hreflang'i
// (seoAlternates) — eskiden canonical dilsiz sabitti, yani /tr/contact
// kendini İngilizce sayfaya kanonikleştiriyordu.

const CONTACT_EMAIL = "contact@report.gg";

export async function generateMetadata(): Promise<Metadata> {
  const S = contactStrings(await requestLang());
  return {
    title: S.title,
    description: S.description,
    alternates: await seoAlternates("/contact"),
    openGraph: {
      title: S.ogTitle,
      description: S.ogDescription,
      url: "/contact",
      type: "website",
    },
  };
}

export default async function ContactPage() {
  const lang = await requestLang();
  const S = contactStrings(lang);

  // ContactPage yapılandırılmış verisi: iletişim yüzeyinin makine tarafından
  // da okunabilir olması (denetim araçları ve arama motoru için).
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: S.ogTitle,
    url: `${SITE_URL}/contact`,
    inLanguage: lang,
    mainEntity: {
      "@type": "Organization",
      name: "report.gg",
      url: SITE_URL,
      email: CONTACT_EMAIL,
      contactPoint: [
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: CONTACT_EMAIL,
          availableLanguage: ["en", "tr"],
        },
      ],
    },
  });

  const linkStyle = { color: "var(--sub)", fontWeight: 700 } as const;

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "44px 24px 90px", width: "100%" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />

      <h1 className="serif" style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}>
        {S.h1}
      </h1>
      <p style={{ margin: "14px 0 0", fontSize: 14, lineHeight: 1.75, color: "var(--mut)" }}>
        {S.intro1}{" "}
        <a href={`mailto:${CONTACT_EMAIL}`} className="hover-accent" style={linkStyle}>
          {CONTACT_EMAIL}
        </a>
        . {S.intro2}
      </p>

      <section style={{ marginTop: 30 }}>
        <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: "0 0 8px", color: "var(--ink)" }}>
          {S.formHeading}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "var(--mut)" }}>
          {S.formSub}
        </p>
        <ContactForm S={S} lang={lang} />
      </section>

      <section style={{ marginTop: 34 }}>
        <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: "0 0 8px", color: "var(--ink)" }}>
          {S.topicsHeading}
        </h2>
        <div style={{ display: "grid", gap: 18, marginTop: 14 }}>
          {S.topics.map((t, i) => (
            <div key={t.heading}>
              <h3 style={{ fontSize: 13.5, fontWeight: 800, margin: "0 0 5px", color: "var(--ink)" }}>
                {t.heading}
              </h3>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "var(--mut)" }}>
                {t.body}
                {/* Gizlilik maddesi yasal sayfalara bağlanır (iç link ağı). */}
                {i === 2 && (
                  <>
                    {" "}
                    <Link href="/privacy" className="hover-accent" style={linkStyle}>
                      {S.privacyLink}
                    </Link>{" "}
                    {S.beforeAnd}{" "}
                    <Link href="/cookies" className="hover-accent" style={linkStyle}>
                      {S.cookiesLink}
                    </Link>
                    .
                  </>
                )}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section style={{ marginTop: 34 }}>
        <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: "0 0 8px", color: "var(--ink)" }}>
          {S.beforeHeading}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "var(--mut)" }}>
          {S.beforeBody1}{" "}
          <Link href="/about" className="hover-accent" style={linkStyle}>
            {S.aboutLink}
          </Link>{" "}
          {S.beforeAnd}{" "}
          <Link href="/lol/dna" className="hover-accent" style={linkStyle}>
            {S.dnaLink}
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
