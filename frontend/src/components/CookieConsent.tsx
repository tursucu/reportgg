"use client";

// Alt çerez bandı — ilk ziyarette çıkar, karar verilince bir daha görünmez
// (footer'daki "Çerez ayarları" bağlantısı yeniden açar).
//
// Üç yol: tümünü kabul / yalnızca gerekli / ayarlar (kategori anahtarları).
// Karar `lib/consent.ts`'e yazılır ve aynı anda Google Consent Mode v2
// sinyallerine çevrilir.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { usePrefs } from "@/lib/prefs";
import { consentStore, parseConsent, type Consent } from "@/lib/consent";
import { localePath } from "@/lib/locales";

export default function CookieConsent() {
  const { L, lang } = usePrefs();
  const pathname = usePathname();
  const snapshot = useSyncExternalStore(
    consentStore.subscribe,
    consentStore.getSnapshot,
    consentStore.getServerSnapshot,
  );
  const { decision, reopened, serverPass } = parseConsent(snapshot);
  const [details, setDetails] = useState(false);
  const [analytics, setAnalytics] = useState(true);
  const [ads, setAds] = useState(true);

  // Sunucuda ve hidrasyon render'ında çizilmez; konsol/üyelik yüzeylerinde de
  // hiç görünmez (oralarda reklam/analitik zaten yüklenmiyor).
  if (serverPass) return null;
  if (pathname.startsWith("/admin") || pathname.startsWith("/member")) return null;
  if (decision && !reopened) return null;

  const decide = (c: Consent) => {
    consentStore.save(c);
    setDetails(false);
  };

  const btn = (primary: boolean): React.CSSProperties => ({
    padding: "10px 18px",
    borderRadius: 11,
    border: primary ? "none" : "1px solid var(--t14)",
    background: primary ? "#BC5A3C" : "transparent",
    color: primary ? "#FBF9F4" : "var(--sub)",
    fontFamily: "var(--font-karla), sans-serif",
    fontSize: 13.5,
    fontWeight: 700,
    cursor: "pointer",
    whiteSpace: "nowrap",
  });

  const row = (
    on: boolean,
    setOn: ((v: boolean) => void) | null,
    title: string,
    body: string,
  ) => (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        padding: "11px 0",
        borderTop: "1px solid var(--t06)",
      }}
    >
      <button
        type="button"
        onClick={() => setOn?.(!on)}
        disabled={!setOn}
        aria-pressed={on}
        aria-label={title}
        style={{
          marginTop: 2,
          width: 38,
          height: 22,
          flex: "none",
          borderRadius: 999,
          border: "none",
          padding: 2,
          cursor: setOn ? "pointer" : "not-allowed",
          background: on ? "#4E7A62" : "var(--t14)",
          opacity: setOn ? 1 : 0.6,
          display: "flex",
          justifyContent: on ? "flex-end" : "flex-start",
        }}
      >
        <span style={{ width: 18, height: 18, borderRadius: "50%", background: "#FBF9F4" }} />
      </button>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{title}</div>
        <div style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--mut)", marginTop: 2 }}>
          {body}
        </div>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-label={L.ckTitle}
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 200,
        background: "var(--nav)",
        backdropFilter: "blur(12px)",
        borderTop: "1px solid var(--t12)",
        boxShadow: "0 -8px 30px rgba(0,0,0,.14)",
        padding: "16px 24px calc(16px + env(safe-area-inset-bottom))",
      }}
    >
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 20,
            flexWrap: "wrap",
            justifyContent: "space-between",
          }}
        >
          <div style={{ flex: "1 1 380px", minWidth: 260 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>{L.ckTitle}</div>
            <div style={{ marginTop: 4, fontSize: 13, lineHeight: 1.6, color: "var(--mut)" }}>
              {L.ckBody}{" "}
              <Link
                href={localePath(lang, "/cookies")}
                style={{ color: "#BC5A3C", fontWeight: 700, textDecoration: "none" }}
              >
                {L.ckPolicy}
              </Link>
            </div>
          </div>

          <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
            <button type="button" onClick={() => setDetails((v) => !v)} style={btn(false)}>
              {L.ckSettings}
            </button>
            <button
              type="button"
              onClick={() => decide({ analytics: false, ads: false })}
              style={btn(false)}
            >
              {L.ckReject}
            </button>
            <button
              type="button"
              onClick={() => decide({ analytics: true, ads: true })}
              style={btn(true)}
            >
              {L.ckAccept}
            </button>
          </div>
        </div>

        {details && (
          <div style={{ marginTop: 14, maxWidth: 720 }}>
            {row(true, null, L.ckNecessary, L.ckNecessaryD)}
            {row(analytics, setAnalytics, L.ckAnalytics, L.ckAnalyticsD)}
            {row(ads, setAds, L.ckAds, L.ckAdsD)}
            <div style={{ marginTop: 12 }}>
              <button type="button" onClick={() => decide({ analytics, ads })} style={btn(true)}>
                {L.ckSave}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
