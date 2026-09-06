import { GQL_OPS } from "@/lib/gqlOps.server";
import { SESSION_COOKIE } from "@/lib/authApi";

/**
 * GraphQL proxy: istemciden {op, vars} alır, kayıtlı sorgu gövdesini sunucuda
 * ekleyip Go backend'ine iletir. Sorgu metinleri istemciye hiç inmez.
 * Backend adresi sunucu ortamından gelir (docker/prod'da iç ağ adresi).
 *
 * ⚠️ ÜYELİK (2026-08-20): oturum HttpOnly `rgg_session` çerezinde taşınıyor ve
 * login/register/logout mutasyonları TOKEN DÖNDÜRMÜYOR — çerezi backend
 * yazıyor. Bu yüzden proxy iki yönde de çerez taşımak zorunda:
 *   tarayıcı → backend : yalnız oturum çerezi (GA/onay çerezleri backend'i
 *                        ilgilendirmez, boşuna bayt taşımayalım)
 *   backend → tarayıcı : Set-Cookie AYNEN (getSetCookie ile — Headers
 *                        iteratörü birden çok Set-Cookie'yi tek dizede
 *                        birleştirir ve ikisini de bozar)
 * İstemci tarafında `op()` bu yüzden `credentials: "include"` ile çağırır.
 */
const BACKEND_URL =
  process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";

/** Gelen Cookie başlığından yalnız oturum çerezini süz. */
function sessionCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) return part.trim();
  }
  return null;
}

export async function POST(request: Request) {
  let body: { op?: string; vars?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ errors: [{ message: "bad request" }] }, { status: 400 });
  }
  const query = body.op ? GQL_OPS[body.op] : undefined;
  if (!query) {
    return Response.json({ errors: [{ message: "unknown operation" }] }, { status: 400 });
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const session = sessionCookie(request.headers.get("cookie"));
  if (session) headers.cookie = session;
  // Backend hız sınırı (RATE_LIMITED) gerçek istemci IP'sine göre işliyor;
  // proxy arkasında herkes aynı IP'den görünmemeli.
  for (const h of ["x-forwarded-for", "cf-connecting-ip", "user-agent"]) {
    const v = request.headers.get(h);
    if (v) headers[h] = v;
  }

  const res = await fetch(BACKEND_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables: body.vars ?? {} }),
    cache: "no-store",
  });

  const out = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}
