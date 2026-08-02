"use client";

/**
 * Anonymous usage beacon: `pageview` on every route change, `heartbeat` every
 * 30s while the tab is visible. Session id is a random uuid in localStorage —
 * no cookies, no personal data. Powers the admin dashboard's analytics.
 */

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { consentStore, parseConsent } from "@/lib/consent";

// Aynı-origin proxy (app/api/events/route.ts) backend'e iletir — tarayıcıdan
// backend adresine doğrudan istek yok (CORS/loopback engeli prod'da bunu
// kırmıştı, 2026-07-11).
const EVENTS_URL = "/api/events";

function sessionId(): string {
  let sid = localStorage.getItem("rl-sid");
  if (!sid) {
    sid = crypto.randomUUID();
    localStorage.setItem("rl-sid", sid);
  }
  return sid;
}

function send(type: "pageview" | "heartbeat", path: string) {
  const body = JSON.stringify({ sessionId: sessionId(), type, path });
  // Not sendBeacon: JSON content type needs a CORS preflight, which beacons
  // can't do. fetch(keepalive) survives unloads and preflights normally.
  fetch(EVENTS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}

export default function AnalyticsBeacon() {
  const pathname = usePathname();
  // Birinci-taraf da olsa zorunlu olmayan bir depolama (rl-sid): analitik
  // onayı verilmeden ölçüm yapılmaz. Onay gelince beacon kendiliğinden
  // devreye girer (snapshot değişince efektler yeniden koşar).
  const snapshot = useSyncExternalStore(
    consentStore.subscribe,
    consentStore.getSnapshot,
    consentStore.getServerSnapshot,
  );
  const allowed = parseConsent(snapshot).decision?.analytics === true;

  useEffect(() => {
    // Admin console visits are not public traffic — keep them out of analytics.
    if (!allowed || pathname.startsWith("/admin")) return;
    send("pageview", pathname);
  }, [pathname, allowed]);

  useEffect(() => {
    if (!allowed) return;
    const tick = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !window.location.pathname.startsWith("/admin")
      ) {
        send("heartbeat", window.location.pathname);
      }
    }, 30_000);
    return () => clearInterval(tick);
  }, [allowed]);

  return null;
}
