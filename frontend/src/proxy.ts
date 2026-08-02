import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/lib/locales";

// cdn.report.gg üzerinden geçen KENDİ statik varlıklarımız (public/ altında).
// DDragon aynası değiller — rewrite edilmeden servis edilirler.
const LOCAL_CDN_PREFIXES = ["/ranks/", "/classic/"];

// Locale path-prefix proxy'si (op.gg deseni): /tr/champions/Ahri isteği
// x-locale=tr başlığıyla /champions/Ahri rotasına rewrite edilir — app
// ağacında locale segmenti YOK, tüm rotalar tek kopya. Cookie'ye de yazılır
// ki öneksiz iç linklerde dil devam etsin. /en/* kanonik öneksiz haline
// 308'lenir (kopya içerik önlenir). Layout dil önceliği:
// x-locale (URL) > rl-lang cookie > Accept-Language > en.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host") ?? "";

  // cdn.report.gg → varlık CDN'i. Host'taki her yol /dd ağacına rewrite
  // edilir: /16.15.1/img/champion/Aatrox.png → /dd/16.15.1/img/champion/...
  // Kullanıcı yüzeyi bir nesne deposu gibi davranır (dosya yolu görünmez,
  // hatalar XML). Bu blok EN BAŞTA: locale çözümü, admin/member kuralları ve
  // analitik bu host'ta hiç çalışmamalı.
  if (host.startsWith("cdn.")) {
    if (pathname === "/robots.txt") {
      // Varlıklar taranabilir kalsın (görsel araması), ama sayfa değiller.
      return new NextResponse("User-agent: *\nAllow: /\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (pathname === "/") {
      // Catch-all rota boş segmenti eşleştirmediğinden kök burada karşılanır:
      // uygulamanın HTML 404'ü yerine nesne deposu tarzı XML.
      return new NextResponse(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Error>\n  <Code>NoSuchKey</Code>\n` +
          `  <Message>The specified key does not exist.</Message>\n  <Key>/</Key>\n` +
          `  <Resource>cdn.report.gg</Resource>\n</Error>\n`,
        {
          status: 404,
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=60",
            "x-robots-tag": "noindex",
          },
        },
      );
    }
    // Depodaki kendi varlıklarımız (rank amblemleri, Classic mod görselleri)
    // CDN host'unda da yayınlanır: /dd ağacına rewrite EDİLMEZ, public/
    // klasöründen olduğu gibi servis edilir (başlıkları next.config'te
    // immutable). Aynı görselin iki alan adından servis edilmemesi için
    // uygulama tarafı da CDN URL'ini üretir (lib/ddragon.ts).
    if (LOCAL_CDN_PREFIXES.some((p) => pathname.startsWith(p))) {
      return NextResponse.next();
    }
    const url = request.nextUrl.clone();
    url.pathname = "/dd" + pathname;
    return NextResponse.rewrite(url);
  }

  // kontrol.report.gg → admin konsolu (backlog #6): admin host'unda kök ve
  // diğer yollar /admin'e rewrite edilir; /query Caddy'de :8081'e gittiği
  // için buraya hiç düşmez, statik dosyalar matcher'da zaten hariç.
  // x-admin-host: rewrite İÇERİDE kaldığından tarayıcıdaki yol "/" olarak
  // kalır — istemci guard'ları (pathname.startsWith("/admin")) bu host'ta
  // tutmuyordu, konsol ziyaretleri canlı ziyaretçi + GA4'e düşüyordu.
  // Başlık layout'ta okunur: analitik bileşenleri hiç render edilmez.
  if (host.startsWith("kontrol.")) {
    if (!pathname.startsWith("/admin") && !pathname.startsWith("/api")) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      const headers = new Headers(request.headers);
      headers.set("x-admin-host", "1");
      return NextResponse.rewrite(url, { request: { headers } });
    }
    const headers = new Headers(request.headers);
    headers.set("x-admin-host", "1");
    return NextResponse.next({ request: { headers } });
  }

  // member.report.gg → üyelik yüzeyi (op.gg deseni: member.op.gg).
  // Host'taki her yol /member ağacına rewrite edilir: / → /member,
  // /accounts/login → /member/accounts/login, /oauth/rso/callback →
  // /member/oauth/rso/callback (RSO redirect URI kaydıyla birebir).
  if (host.startsWith("member.") && !pathname.startsWith("/member") && !pathname.startsWith("/api")) {
    const url = request.nextUrl.clone();
    url.pathname = "/member" + (pathname === "/" ? "" : pathname);
    // x-member: sayfalar iç linkleri /member öneksiz kurar (URL'ler temiz kalır).
    const headers = new Headers(request.headers);
    headers.set("x-member", "1");
    return NextResponse.rewrite(url, { request: { headers } });
  }

  const seg = pathname.split("/")[1];
  if (!isLocale(seg)) return NextResponse.next();

  const rest = pathname.slice(seg.length + 1) || "/";
  const url = request.nextUrl.clone();
  url.pathname = rest;

  if (seg === DEFAULT_LOCALE) {
    return NextResponse.redirect(url, 308); // /en/... → /...
  }

  const headers = new Headers(request.headers);
  headers.set("x-locale", seg);
  const res = NextResponse.rewrite(url, { request: { headers } });
  res.cookies.set("rl-lang", seg, { path: "/", maxAge: 31536000, sameSite: "lax" });
  return res;
}

export const config = {
  matcher: [
    // Statik dosyalar, _next, api, sitemap/robots proxy'ye hiç girmez.
    "/((?!_next/|api/|sitemap|robots\\.txt|favicon\\.ico|.*\\.(?:png|svg|ico|jpg|webp|xml|txt)$).*)",
    // cdn.* host'u İSTİSNA: varlık yolları .png/.jpg ile bittiğinden yukarıdaki
    // negatif desen onları dışlıyordu ve CDN istekleri proxy'ye hiç girmiyordu
    // (ölçüldü: hepsi 404 HTML dönüyordu). Bu giriş yalnız o host'ta çalışır.
    { source: "/:path*", has: [{ type: "header", key: "host", value: "cdn\\..*" }] },
  ],
};
