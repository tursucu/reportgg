import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Lora, Karla } from "next/font/google";
import "./globals.css";
import { PrefsProvider } from "@/lib/prefs";
import Nav from "@/components/Nav";
import TooltipLayer from "@/lib/tooltip";
import AnalyticsBeacon from "@/components/AnalyticsBeacon";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import { SITE_URL } from "@/lib/site";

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
  alternates: { canonical: "/" },
  openGraph: {
    siteName: "report.gg",
    type: "website",
    url: "/",
  },
  robots: { index: true, follow: true },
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

// Cookie'si olmayan eski kullanıcılar için localStorage teması pre-paint
// uygulanır (geçiş fallback'i; cookie'li kullanıcıda SSR zaten doğru basar).
const themeScript = `try{if(!document.cookie.includes('rl-theme=')&&localStorage.getItem('rl-theme')==='dark')document.documentElement.setAttribute('data-theme','dark')}catch(e){}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Dil + tema cookie'den: ilk HTML doğru dilde/temada gelir, EN→TR flash olmaz.
  const jar = await cookies();
  const lang = jar.get("rl-lang")?.value === "tr" ? "tr" : "en";
  const theme = jar.get("rl-theme")?.value === "dark" ? "dark" : "light";

  return (
    <html
      lang={lang}
      suppressHydrationWarning
      data-theme={theme === "dark" ? "dark" : undefined}
      className={`${lora.variable} ${karla.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: websiteJsonLd }} />
        <PrefsProvider initialLang={lang} initialTheme={theme}>
          <Nav />
          {children}
          <TooltipLayer />
          <AnalyticsBeacon />
          <GoogleAnalytics />
        </PrefsProvider>
      </body>
    </html>
  );
}
