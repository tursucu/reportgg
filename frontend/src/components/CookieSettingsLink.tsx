"use client";

// "Çerez ayarları" düğmesi: kaydedilmiş kararı SİLMEDEN banner'ı yeniden açar
// (consentStore.reopen). Hem footer'da hem çerez politikası sayfasında —
// onayın geri alınabilir olması yasal gereklilik, tek tık uzakta olmalı.

import { usePrefs } from "@/lib/prefs";
import { consentStore } from "@/lib/consent";

export default function CookieSettingsLink({ inline = false }: { inline?: boolean }) {
  const { L } = usePrefs();

  const style: React.CSSProperties = inline
    ? {
        background: "none",
        border: "none",
        padding: 0,
        cursor: "pointer",
        fontFamily: "var(--font-karla), sans-serif",
        fontSize: 11.5,
        fontWeight: 600,
        color: "var(--faint)",
      }
    : {
        marginTop: 12,
        padding: "9px 16px",
        borderRadius: 11,
        border: "1px solid var(--t14)",
        background: "transparent",
        cursor: "pointer",
        fontFamily: "var(--font-karla), sans-serif",
        fontSize: 13.5,
        fontWeight: 700,
        color: "var(--sub)",
      };

  return (
    <button type="button" onClick={() => consentStore.reopen()} className="hover-accent" style={style}>
      {L.ckManage}
    </button>
  );
}
