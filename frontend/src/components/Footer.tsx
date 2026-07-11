"use client";

import { usePathname } from "next/navigation";

// Site-geneli yasal footer (Riot "Legal Jibber Jabber" politikası gereği
// standart feragat metni — İngilizce bırakılır, op.gg dahil sektör pratiği).
export default function Footer() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin")) return null;

  return (
    <footer
      style={{
        marginTop: "auto",
        borderTop: "1px solid var(--t08)",
        padding: "28px 24px 34px",
      }}
    >
      <div
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          fontSize: 11.5,
          lineHeight: 1.7,
          color: "var(--faint2)",
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 6, color: "var(--sub)" }}>
          © 2026 report.gg
        </div>
        <p style={{ margin: 0, maxWidth: 760 }}>
          report.gg is not endorsed by Riot Games and does not reflect the views or
          opinions of Riot Games or anyone officially involved in producing or managing
          League of Legends. League of Legends and Riot Games are trademarks or
          registered trademarks of Riot Games, Inc. League of Legends © Riot Games, Inc.
        </p>
      </div>
    </footer>
  );
}
