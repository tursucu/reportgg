import type { Metadata } from "next";
import { resolveDdPatch } from "@/lib/ddVersion";
import { setDdPatch } from "@/lib/ddragon";
import { cookies, headers } from "next/headers";
import { Lora, Karla } from "next/font/google";
import "./globals.css";
import { PrefsProvider } from "@/lib/prefs";
import Nav from "@/components/Nav";
import TooltipLayer from "@/lib/tooltip";
import AdSense from "@/components/AdSense";
import AnalyticsBeacon from "@/components/AnalyticsBeacon";
import Footer from "@/components/Footer";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import CookieConsent from "@/components/CookieConsent";
import { consentBootScript } from "@/lib/consent";
import { SITE_URL } from "@/lib/site";
import { fromAcceptLanguage, isLocale, localeDef, LOCALES } from "@/lib/locales";
import { resolveStrings } from "@/lib/i18nServer";

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const karla = Karla({
  variable: "--font-karla",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  // metadataBase: alt sayfaların canonical/OG URL'leri mutlaklaşır (SEO).
  metadataBase: new URL(SITE_URL),
  title: "report.gg — League of Legends Stats",
  description:
    "Summoner profiles, match history, champion builds, tier lists and AI-powered coaching insights.",
  applicationName: "report.gg",
  // hreflang kümesi (op.gg deseni: ana sayfada tüm dil varyantları +
  // x-default; içerik sayfaları dilsiz canonical kullanır).
  alternates: {
    canonical: "/",
    languages: Object.fromEntries([
      ["x-default", "/"],
      ...LOCALES.map((l) => [l.htmlLang, l.code === "en" ? "/" : `/${l.code}`]),
    ]),
  },
  openGraph: {
    siteName: "report.gg",
    type: "website",
    url: "/",
  },
  robots: { index: true, follow: true },
  // AdSense hesap doğrulaması (meta yöntemi; script AdSense.tsx'te).
  other: { "google-adsense-account": "ca-pub-5519008534028435" },
};

// WebSite JSON-LD: marka + site adı zengin sonuçlarda doğru görünsün.
const websiteJsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "report.gg",
  url: `${SITE_URL}/`,
  description:
    "League of Legends champion builds, runes, counters, tier lists and live-tracked leaderboards.",
});

// Organization JSON-LD: marka aramalarında ("report.gg") logo gösterimi +
// Knowledge Graph'a kurumsal kimlik sinyali (bilgi panelinin önkoşullarından;
// panelin kendisi Wikipedia/kurumsal ayak izi ister — uzun vade).
// sameAs: sosyal profiller (YouTube/X/Discord) açılınca buraya eklenecek.
const orgJsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "report.gg",
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/apple-icon.png`,
  email: "contact@report.gg",
});

// Cookie'si olmayan eski kullanıcılar için localStorage teması pre-paint
// uygulanır (geçiş fallback'i; cookie'li kullanıcıda SSR zaten doğru basar).
const themeScript = `try{if(!document.cookie.includes('rl-theme=')&&localStorage.getItem('rl-theme')==='dark')document.documentElement.setAttribute('data-theme','dark')}catch(e){}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Dil önceliği: URL locale öneki (proxy'nin x-locale'i) > cookie >
  // Accept-Language > en. İlk HTML doğru dilde gelir, flash olmaz;
  // sözlük sunucuda çözülür (client bundle tek dil taşır).
  const jar = await cookies();
  const hdrs = await headers();
  const urlLocale = hdrs.get("x-locale");
  const cookieLang = jar.get("rl-lang")?.value;
  const lang = isLocale(urlLocale)
    ? urlLocale
    : isLocale(cookieLang)
      ? cookieLang
      : (fromAcceptLanguage(hdrs.get("accept-language")) ?? "en");
  const L = resolveStrings(lang);
  const theme = jar.get("rl-theme")?.value === "dark" ? "dark" : "light";
  // kontrol.report.gg: konsol trafiği ne canlı ziyaretçi sayılır ne GA4'e
  // düşer ne de reklam yükler. İstemci guard'ları burada YETMEZ — host
  // rewrite'ı içeride kaldığından tarayıcının yolu "/" olur, bileşenlerdeki
  // pathname.startsWith("/admin") kontrolü tutmaz (proxy x-admin-host basar).
  const adminHost = hdrs.get("x-admin-host") === "1";
  // DDragon sürümü: sunucuda günlük çözülür (24 saat önbellek), hem sunucu
  // yardımcılarına yerleşir hem window.__DD_PATCH ile istemciye iner —
  // aynı sürüm iki tarafta da kullanılır, hidrasyon farkı olmaz.
  const ddp = await resolveDdPatch();
  setDdPatch(ddp);
  const ddScript = `window.__DD_PATCH=${JSON.stringify(ddp)}`;

  return (
    <html
      lang={localeDef(lang).htmlLang}
      suppressHydrationWarning
      data-theme={theme === "dark" ? "dark" : undefined}
      className={`${lora.variable} ${karla.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: ddScript }} />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Consent Mode v2 varsayılanları GA/AdSense'ten ÖNCE: onay yokken
            hiçbir izleme çerezi yazılmaz, saklanmış karar varsa anında
            uygulanır (bkz. lib/consent.ts). */}
        <script dangerouslySetInnerHTML={{ __html: consentBootScript }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: websiteJsonLd }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: orgJsonLd }} />
        <PrefsProvider initialLang={lang} initialTheme={theme} initialStrings={L}>
          {/* Nav/Footer'ın kendi /admin guard'ı da kontrol host'unda tutmaz
              (yol "/" görünür) — konsol kendi kabuğunu getirir. */}
          {!adminHost && <Nav />}
          {children}
          {!adminHost && <Footer />}
          <TooltipLayer />
          {!adminHost && (
            <>
              <AnalyticsBeacon />
              <GoogleAnalytics />
              <AdSense />
              <CookieConsent />
            </>
          )}
        </PrefsProvider>
      </body>
    </html>
  );
}
