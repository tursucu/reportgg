"use client";

import Link from "next/link";
import SmartSearch from "@/components/SmartSearch";
import { usePrefs } from "@/lib/prefs";
import { localePath } from "@/lib/locales";

/**
 * 404 gövdesi — İSTEMCİ bileşeni olmak ZORUNDA.
 *
 * ⚠️ Next 16 (16.2.10'da ölçüldü): `not-found.tsx` iki ayrı yolda çiziliyor —
 * (a) hiçbir rotaya uymayan URL'de SUNUCUDA sayfa gibi, (b) bir rotadan
 * `notFound()` fırlatıldığında NotFoundBoundary'nin fallback'i olarak.
 * (b) bir React error-boundary fallback'idir: **async sunucu bileşeni
 * olamaz**, sessizce BOŞ çizilir. Eski `app/not-found.tsx` async'ti
 * (requestLang/headers) ve tam da bu yüzden veri olmayan şampiyon/vs/profil
 * URL'lerinde bomboş bir 404 sayfası dönüyordu.
 *
 * Çözüm: not-found.tsx senkron kalır, dil PrefsProvider'dan (layout'ta,
 * yani her iki yolda da kapsamda) okunur.
 */
export default function NotFoundView() {
  const { L, lang } = usePrefs();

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

      <div
        style={{
          marginTop: 30,
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          justifyContent: "center",
        }}
      >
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
