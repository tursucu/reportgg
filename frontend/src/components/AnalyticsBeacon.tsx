"use client";

/**
 * Anonymous usage beacon: `pageview` on every route change, `heartbeat` every
 * 30s while the tab is visible. Session id is a random uuid in localStorage —
 * no cookies, no personal data. Powers the admin dashboard's analytics.
 */

import { useEffect } from "react";
import { usePathname } from "next/navigation";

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

  useEffect(() => {
    // Admin console visits are not public traffic — keep them out of analytics.
    if (pathname.startsWith("/admin")) return;
    send("pageview", pathname);
  }, [pathname]);

  useEffect(() => {
    const tick = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !window.location.pathname.startsWith("/admin")
      ) {
        send("heartbeat", window.location.pathname);
      }
    }, 30_000);
    return () => clearInterval(tick);
  }, []);

  return null;
}
