import type { Metadata } from "next";
import Link from "next/link";
import SmartSearch from "@/components/SmartSearch";
import { requestLang, resolveStrings } from "@/lib/i18nServer";
import { localePath } from "@/lib/locales";

// 404: sadece "bulunamadı" demek ölü uç. Buraya düşen isteklerin çoğu yanlış
// yazılmış bir şampiyon/sihirdar adı ya da eski bir bağlantı — kullanıcıyı
// kapıda bırakmak yerine ARAMAYI sayfanın merkezine koyuyoruz (anlık öneriler
// hem şampiyonları hem kendi oyuncu veritabanımızı tarar).
//
// Not: not-found.tsx eşleşmeyen rotalarda VE notFound() çağıran sayfalarda
// (şampiyon detayı, vs sayfası) aynı şekilde çizilir; kök layout korunur.

export const metadata: Metadata = {
  title: "404 · report.gg",
  robots: { index: false, follow: true },
};

export default async function NotFound() {
  const lang = await requestLang();
  const L = resolveStrings(lang);

  const links = [
    { href: "/", label: L.nfHome },
    { href: "/lol/champions", label: L.nfChampions },
    { href: "/lol/tiers", label: L.nfTiers },
  ];

  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "92px 24px 96px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        textAlign: "center",
      }}
    >
      <div
        style={{
          fontFamily: "var(--font-lora), serif",
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: ".22em",
          color: "#BC5A3C",
        }}
      >
        {L.nfKicker}
      </div>

      <h1
        className="serif"
        style={{
          margin: "12px 0 0",
          fontSize: 38,
          fontWeight: 600,
          letterSpacing: "-.02em",
          lineHeight: 1.18,
        }}
      >
        {L.nfTitle}
      </h1>

      <p
        style={{
          margin: "14px 0 0",
          fontSize: 15.5,
          lineHeight: 1.6,
          color: "var(--mut)",
          maxWidth: 480,
        }}
      >
        {L.nfBody}
      </p>

      <div style={{ marginTop: 32, width: "100%", maxWidth: 620 }}>
        <SmartSearch autoFocus />
      </div>

      <div style={{ marginTop: 30, display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        {links.map((l) => (
          <Link
            key={l.href}
            href={localePath(lang, l.href)}
            style={{
              padding: "8px 15px",
              borderRadius: 11,
              background: "var(--t06)",
              border: "1px solid var(--t08)",
              fontSize: 13.5,
              fontWeight: 700,
              color: "var(--sub)",
              textDecoration: "none",
            }}
          >
            {l.label}
          </Link>
        ))}
      </div>
    </main>
  );
}
