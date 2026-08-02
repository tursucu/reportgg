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
  const [openDetails, setOpenDetails] = useState(false);
  // Footer'dan "çerez ayarları" ile gelindiyse panel doğrudan açık gelir —
  // kullanıcı zaten ayarları görmek istemiştir.
  const details = openDetails || reopened;

  // Anahtarların başlangıcı: önceki karar varsa O, yoksa KAPALI. Zorunlu
  // olmayan kutuları önceden işaretli getirmek geçerli onay sayılmaz;
  // "Tümünü kabul et" düğmesi zaten tek tıkla açık rızayı veriyor.
  // Taslak, anlık görüntüye bağlanır: yeniden açılışta kayıtlı karara döner.
  const [draft, setDraft] = useState<{ key: string; c: Consent } | null>(null);
  const base: Consent = decision ?? { analytics: false, ads: false };
  const current = draft && draft.key === snapshot ? draft.c : base;
  const { analytics, ads } = current;
  const setAnalytics = (v: boolean) => setDraft({ key: snapshot, c: { ...current, analytics: v } });
  const setAds = (v: boolean) => setDraft({ key: snapshot, c: { ...current, ads: v } });

  // Sunucuda ve hidrasyon render'ında çizilmez; konsol/üyelik yüzeylerinde de
  // hiç görünmez (oralarda reklam/analitik zaten yüklenmiyor).
  if (serverPass) return null;
  if (pathname.startsWith("/admin") || pathname.startsWith("/member")) return null;
  if (decision && !reopened) return null;

  const decide = (c: Consent) => {
    consentStore.save(c);
    setOpenDetails(false);
  };

  const btn = (primary: boolean): React.CSSProperties => ({
    padding: "10px 18px",
    borderRadius: 11,
    border: primary ? "none" : "1px solid var(--ck-line)",
    background: primary ? "var(--accent)" : "transparent",
    color: primary ? "#FBF9F4" : "var(--ck-ink)",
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
        borderTop: "1px solid var(--ck-line)",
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
          background: on ? "var(--ck-on)" : "var(--ck-off)",
          opacity: setOn ? 1 : 0.6,
          display: "flex",
          justifyContent: on ? "flex-end" : "flex-start",
        }}
      >
        <span style={{ width: 18, height: 18, borderRadius: "50%", background: "#FBF9F4" }} />
      </button>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{title}</div>
        <div style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--ck-sub)", marginTop: 2 }}>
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
        background: "var(--ck-bg)",
        color: "var(--ck-ink)",
        // Üstteki terracotta şerit bandı markaya bağlar ve sayfadan ayırır.
        borderTop: "3px solid var(--accent)",
        boxShadow: "0 -10px 34px rgba(0,0,0,.28)",
        padding: "17px 24px calc(17px + env(safe-area-inset-bottom))",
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
            <div style={{ marginTop: 4, fontSize: 13, lineHeight: 1.6, color: "var(--ck-sub)" }}>
              {L.ckBody}{" "}
              <Link
                href={localePath(lang, "/cookies")}
                // Koyu zeminde terracotta okunmuyor: aydınlık tonu kullanılır.
                style={{ color: "#E09B7F", fontWeight: 700, textDecoration: "underline" }}
              >
                {L.ckPolicy}
              </Link>
            </div>
          </div>

          <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
            <button type="button" onClick={() => setOpenDetails((v) => !v)} style={btn(false)}>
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
