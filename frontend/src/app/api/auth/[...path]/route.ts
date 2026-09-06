import type { NextRequest } from "next/server";

/**
 * Google OAuth tüneli: /api/auth/google/<yol> → {backend}/auth/google/<yol>
 *
 * ⚠️ 2026-08-20: bu tünel eskiden login/register/session gibi uçları da
 * listeliyordu — backend onları HİÇ açmadı, kimlik yüzeyinin tamamı GraphQL
 * (bkz. lib/authApi.ts). Geriye YALNIZ Google'ın 302 dansı kaldı: yönlendirme
 * ve Set-Cookie HTTP seviyesinde yaşıyor, GraphQL'e sığmıyor.
 *
 * Neden tünel: oturum çerezi BİRİNCİ TARAF kalmalı, CORS ve SameSite dertleri
 * çıkmasın; ayrıca backend adresi tarayıcıya hiç sızmaz.
 *
 * Google client env'i yokken backend 503 döner (authConfig.googleEnabled=false
 * olduğu için buton zaten çizilmez).
 */

const BACKEND_BASE = (
  process.env.AUTH_INTERNAL_URL ??
  (process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query").replace(/\/query$/, "")
).replace(/\/$/, "");

// Tünelden geçmesine izin verilen uçlar — açık röle olmasın.
const ALLOWED = new Set(["google/start", "google/callback"]);

async function proxy(request: NextRequest, path: string[]) {
  const route = path.join("/");
  if (!ALLOWED.has(route)) {
    return Response.json({ error: "unknown_endpoint" }, { status: 404 });
  }

  const url = `${BACKEND_BASE}/auth/${route}${request.nextUrl.search}`;
  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const ct = request.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  // Backend hız sınırı ve oturum günlüğü için gerçek istemci bilgisi.
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) headers.set("x-forwarded-for", fwd);
  const ua = request.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua);

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.text(),
      redirect: "manual", // OAuth 302'leri tarayıcıya AYNEN geçsin
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return Response.json({ error: "auth_unavailable" }, { status: 503 });
  }

  // Uç henüz yazılmadıysa arayüz bunu "hazır değil" diye ayırt edebilmeli.
  // ⚠️ 404 tek başına yetmiyor: Go backend'i tanımadığı yollarda GraphQL
  // playground'unu 200 + HTML olarak servis ediyor (canlıda ölçüldü —
  // /auth/session isteği playground HTML'i döndürüyordu). Bu yüzden ölçüt
  // İÇERİK TÜRÜ: JSON değilse ve yönlendirme değilse, uç yok demektir.
  // (OAuth 302'lerinin gövdesi olmaz, onlar bu kontrolden muaf.)
  const upstreamType = upstream.headers.get("content-type") ?? "";
  const isRedirect = upstream.status >= 300 && upstream.status < 400;
  const isJson = upstreamType.includes("json");
  if (upstream.status === 404 || (!isRedirect && upstream.status !== 204 && !isJson)) {
    return Response.json({ error: "not_implemented" }, { status: 501 });
  }

  const out = new Headers();
  // ⚠️ Headers iteratörü birden çok Set-Cookie'yi TEK dizede birleştirir
  // (oturum + CSRF çerezi aynı yanıtta gelirse ikisi de bozulur) —
  // getSetCookie() her birini ayrı verir.
  for (const c of upstream.headers.getSetCookie()) out.append("set-cookie", c);
  const loc = upstream.headers.get("location");
  if (loc) out.set("location", loc);
  const type = upstream.headers.get("content-type");
  if (type) out.set("content-type", type);
  out.set("cache-control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(request, (await ctx.params).path);
}
export async function POST(request: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(request, (await ctx.params).path);
}
