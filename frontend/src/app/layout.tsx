import type { Metadata } from "next";
import { resolveDdPatch } from "@/lib/ddVersion";
import { setDdPatch } from "@/lib/ddragon";
import { cookies, headers } from "next/headers";
import localFont from "next/font/local";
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
import { getSession } from "@/lib/authServer";
import { navAuthStrings } from "@/lib/authStrings";

// Fontlar DEPODA (src/app/fonts, @fontsource woff2 dosyaları — Google'ın
// yayınladığı aynı sürümler). Önceden next/font/google kullanılıyordu ve
// build ZAMANINDA fonts.gstatic.com'a gidiyordu: 2026-08-05'te o adres
// erişilemez olunca sıfırdan build hiç yapılamadı. Kendi dosyalarımızla
// build ağdan bağımsız; ayrıca çalışma zamanında da üçüncü taraf font
// isteği yok (çerez politikası açısından da daha temiz).
const lora = localFont({
  variable: "--font-lora",
  display: "swap",
  src: [
    { path: "./fonts/lora-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/lora-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/lora-700.woff2", weight: "700", style: "normal" },
  ],
});

const karla = localFont({
  variable: "--font-karla",
  display: "swap",
  src: [
    { path: "./fonts/karla-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/karla-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/karla-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/karla-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/karla-800.woff2", weight: "800", style: "normal" },
  ],
});

export const metadata: Metadata = {
  // metadataBase: alt sayfaların canonical/OG URL'leri mutlaklaşır (SEO).
  metadataBase: new URL(SITE_URL),
  // Varsayılan başlık/açıklama: kendi metadata'sını üretmeyen sayfalar için.
  // Ana sayfa ve index'ler generateMetadata ile İSTEK DİLİNDE üretiyor.
  title: "report.gg — LoL Stats, Builds & Tier List",
  description:
    "League of Legends summoner profiles, match history, champion builds, runes, counters and a live tier list from ranked games.",
  applicationName: "report.gg",
  // ⚠️ Burada canonical/hreflang TANIMLI DEĞİL — bilerek. Layout metadata'sı
  // tüm alt rotalara miras kalır; sabit bir canonical: "/" kendi alternates'ini
  // yazmayan her sayfayı ana sayfaya kanonikleştirirdi (sessiz index kaybı).
  // İndekslenen her sayfa kendi `seoAlternates(path)` bloğunu üretir.
  openGraph: {
    siteName: "report.gg",
    type: "website",
    url: "/",
  },
  // summary_large_image: küçük kare kart yerine tam genişlikte görsel kart.
  // Görselin kendisi opengraph-image.tsx / twitter-image.tsx dosyalarından
  // gelir (file-based metadata sayfa metadata'sını geçersiz kılar ve alt
  // rotalara miras kalır — tek yerden tüm site).
  twitter: { card: "summary_large_image" },
  // Meta keywords: Google 2009'dan beri yok sayıyor ama **Naver ve Yandex**
  // hÂlÂ okuyor — op.gg da tam bu yüzden tutuyor (Kore + Rusya pazarı).
  //
  // Listede KAPANMIŞ rakiplerin adları var (Champion.gg, LOLKing, LoLNexus,
  // LoLSkill, Probuilds...): op.gg'nin taktiği bu ve mantığı şu — bu siteler
  // kapandı, markalarını arayan insanlar hÂlÂ var ve gidecek yer arıyorlar.
  // Marka isimlerini SAHİPLENMİYORUZ, yalnız aynı ihtiyaca cevap verdiğimizi
  // işaretliyoruz. (Sayfa metninde bu isimler geçmez — orada karşılaştırma
  // yapmak yanıltıcı olurdu.)
  keywords: [
    "lol stats",
    "league of legends stats",
    "lol builds",
    "lol tier list",
    "champion builds",
    "lol runes",
    "lol counters",
    "riot id search",
    "summoner search",
    "lol leaderboard",
    "lol win rate",
    "lol istatistik",
    "lol build",
    "şampiyon rehberi",
    "sihirdar ara",
    "champion.gg",
    "lolking",
    "lolnexus",
    "lolskill",
    "probuilds",
  ],
  robots: { index: true, follow: true },
  // AdSense hesap doğrulaması (meta yöntemi; script AdSense.tsx'te).
  other: { "google-adsense-account": "ca-pub-5519008534028435" },
};

// WebSite JSON-LD: marka + site adı zengin sonuçlarda doğru görünsün.
//
// potentialAction/SearchAction: Google'ın "sitelinks searchbox"ı — marka
// aramasında sonucun altında site içi arama kutusu çıkarır (op.gg'de var,
// bizde yoktu). Hedef /search sayfası; kutu Google'ın kararı, biz yalnızca
// koşulunu sağlıyoruz.
const websiteJsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "report.gg",
  alternateName: ["reportgg", "report gg"],
  url: `${SITE_URL}/`,
  description:
    "League of Legends champion builds, runes, counters, tier lists and live-tracked leaderboards.",
  potentialAction: {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
    },
    "query-input": "required name=search_term_string",
  },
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
  // Header'ın oturum köşesi SUNUCUDA çözülür (SSR kuralı) — ilk HTML doğru
  // durumu taşır. Oturum çerezi yoksa getSession hiç ağ isteği yapmaz, yani
  // anonim ziyaretçide (trafiğin ezici çoğunluğu) ek maliyet sıfır.
  const session = await getSession();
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
          {!adminHost && (
            <Nav
              authS={navAuthStrings(lang)}
              user={session.state === "ok" ? session.user : null}
              siteUrl={SITE_URL}
            />
          )}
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
