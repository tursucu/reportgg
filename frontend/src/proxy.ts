import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/lib/locales";

// Locale path-prefix proxy'si (op.gg deseni): /tr/champions/Ahri isteği
// x-locale=tr başlığıyla /champions/Ahri rotasına rewrite edilir — app
// ağacında locale segmenti YOK, tüm rotalar tek kopya. Cookie'ye de yazılır
// ki öneksiz iç linklerde dil devam etsin. /en/* kanonik öneksiz haline
// 308'lenir (kopya içerik önlenir). Layout dil önceliği:
// x-locale (URL) > rl-lang cookie > Accept-Language > en.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // kontrol.report.gg → admin konsolu (backlog #6): admin host'unda kök ve
  // diğer yollar /admin'e rewrite edilir; /query Caddy'de :8081'e gittiği
  // için buraya hiç düşmez, statik dosyalar matcher'da zaten hariç.
  const host = request.headers.get("host") ?? "";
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
  // Statik dosyalar, _next, api, sitemap/robots proxy'ye hiç girmez.
  matcher: ["/((?!_next/|api/|sitemap|robots\\.txt|favicon\\.ico|.*\\.(?:png|svg|ico|jpg|webp|xml|txt)$).*)"],
};
