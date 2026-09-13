"use client";

/**
 * Anonymous usage beacon. İKİ KATMAN:
 *
 * 1) `hit` — ONAYDAN BAĞIMSIZ, kimliksiz sayım. Her rota değişiminde tek
 *    POST; gövdede yalnız `{type:"hit", path}` var: sessionId YOK, çerez
 *    YOK, localStorage'a hiç dokunulmaz. ePrivacy'de onay gereken şey
 *    "terminal ekipmanında depolama/erişim"dir — burada depolama olmadığı
 *    için (Plausible'ın modeli) onay şartı doğmuyor; ziyaretçi sunucuda
 *    IP+UA'nın günlük özetinden türetilir ve ham IP saklanmaz.
 *    NEDEN: onaya bağlı ölçüm gerçeğin onda birini görüyordu (günde ~37
 *    olay, Cloudflare'de ~300+ gerçek insan sayfası) — kendi trafiğimizi
 *    kendi panelimizden takip edebilmek için (admin → Trafik).
 *
 * 2) `pageview` + 30 sn'lik `heartbeat` — ANALİTİK ONAYI varsa. Oturum
 *    kimliği localStorage'da rastgele uuid (`rl-sid`): zorunlu olmayan
 *    depolama olduğu için onaya bağlı. Oturum süresi/sayfa-per-oturum
 *    metrikleri yalnız bu katmandan gelir.
 *
 * /admin yolları iki katmanda da sayılmaz — kendi ziyaretimiz trafik değil.
 */

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { consentStore, parseConsent } from "@/lib/consent";

// Aynı-origin proxy (app/api/events/route.ts) backend'e iletir — tarayıcıdan
// backend adresine doğrudan istek yok (CORS/loopback engeli prod'da bunu
// kırmıştı, 2026-07-11).
const EVENTS_URL = "/api/events";

// Konsol ziyareti trafik değildir. Dil değiştirildiğinde konsolun yolu
// "/tr/admin" olabiliyor (proxy locale önekini içeride rewrite eder), bu
// yüzden düz startsWith("/admin") yetmiyor — önekli hali de eleniyor.
// NOT: Nav/Footer/GoogleAnalytics hâlâ düz guard kullanıyor (ayrı iş).
const ADMIN_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?admin(?:\/|$)/;
const isAdminPath = (p: string) => ADMIN_PATH.test(p);

function sessionId(): string {
  let sid = localStorage.getItem("rl-sid");
  if (!sid) {
    sid = crypto.randomUUID();
    localStorage.setItem("rl-sid", sid);
  }
  return sid;
}

function send(type: "pageview" | "heartbeat", path: string) {
  post(JSON.stringify({ sessionId: sessionId(), type, path }));
}

/** Onaysız, depolamasız sayım — gövdede kimlik taşımaz. */
function sendHit(path: string) {
  post(JSON.stringify({ type: "hit", path }));
}

function post(body: string) {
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

  // Katman 1: onaydan bağımsız hit (depolama yok → onay gerekmiyor).
  useEffect(() => {
    // Admin console visits are not public traffic — keep them out of analytics.
    if (isAdminPath(pathname)) return;
    sendHit(pathname);
  }, [pathname]);

  // Katman 2: onaylı pageview (oturum kimliğiyle).
  useEffect(() => {
    if (!allowed || isAdminPath(pathname)) return;
    send("pageview", pathname);
  }, [pathname, allowed]);

  useEffect(() => {
    if (!allowed) return;
    const tick = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !isAdminPath(window.location.pathname)
      ) {
        send("heartbeat", window.location.pathname);
      }
    }, 30_000);
    return () => clearInterval(tick);
  }, [allowed]);

  return null;
}
