"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import CookieSettingsLink from "@/components/CookieSettingsLink";

// Site-geneli yasal footer (Riot "Legal Jibber Jabber" politikası gereği
// standart feragat metni — İngilizce bırakılır, op.gg dahil sektör pratiği).
export default function Footer() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin") || pathname.startsWith("/member")) return null;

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
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 14,
            flexWrap: "wrap",
            marginBottom: 6,
          }}
        >
          <span style={{ fontWeight: 700, color: "var(--sub)" }}>© 2026 report.gg</span>
          {/* Yasal linkler feragat gibi sabit İngilizce (RSO kaydı bu URL'leri ister). */}
          <Link href="/privacy" className="hover-accent" style={{ color: "var(--faint)", textDecoration: "none", fontWeight: 600 }}>
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover-accent" style={{ color: "var(--faint)", textDecoration: "none", fontWeight: 600 }}>
            Terms of Service
          </Link>
          <Link href="/cookies" className="hover-accent" style={{ color: "var(--faint)", textDecoration: "none", fontWeight: 600 }}>
            Cookie Policy
          </Link>
          <Link href="/about" className="hover-accent" style={{ color: "var(--faint)", textDecoration: "none", fontWeight: 600 }}>
            About
          </Link>
          {/* AdSense/yayıncı beklentisi: her sayfadan ulaşılabilir iletişim yolu. */}
          <Link href="/contact" className="hover-accent" style={{ color: "var(--faint)", textDecoration: "none", fontWeight: 600 }}>
            Contact
          </Link>
          {/* Onayın geri alınabilir olması yasal gereklilik: banner'ı kararı
              silmeden yeniden açar. */}
          <CookieSettingsLink inline />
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
