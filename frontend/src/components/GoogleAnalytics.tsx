"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

// GA4 — yalnız NEXT_PUBLIC_GA_ID doluyken yüklenir (dev/demo'da boş bırak).
// send_page_view kapalı: App Router'da rota geçişleri tam sayfa yüklemesi
// değildir, page_view'ları pathname değişiminden biz göndeririz (ilk yükleme
// dahil — effect mount'ta da koşar). /admin hiç ölçülmez (AnalyticsBeacon
// deseniyle aynı kural).
const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export default function GoogleAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (!GA_ID || pathname.startsWith("/admin")) return;
    window.gtag?.("event", "page_view", { page_path: pathname });
  }, [pathname]);

  if (!GA_ID || pathname.startsWith("/admin")) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">{`
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag('js', new Date());
        gtag('config', '${GA_ID}', { send_page_view: false });
      `}</Script>
    </>
  );
}
