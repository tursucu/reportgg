"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

// AdSense yükleyicisi: site doğrulaması + Auto Ads için yeterli; reklam
// birimleri AdSense panelinden yönetilir. /admin hiç yüklemez. Trafik
// büyüyünce (100k+/ay) header-bidding ortağına geçiş planı CLAUDE.md'de.
const ADSENSE_CLIENT = "ca-pub-5519008534028435";

export default function AdSense() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin")) return null;

  return (
    <Script
      async
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
      crossOrigin="anonymous"
      strategy="afterInteractive"
    />
  );
}
