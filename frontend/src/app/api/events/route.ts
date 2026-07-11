// Analitik olay proxy'si (/api/gql deseniyle aynı): tarayıcı aynı-origin'e
// atar, Next sunucusu backend'in /events ucuna iletir — CORS/loopback sorunu
// olmaz, backend adresi tarayıcıya hiç sızmaz. Ziyaretçi kimliği için IP ve
// User-Agent başlıkları backend'e taşınır.
const EVENTS_URL = (
  process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query"
).replace(/\/query$/, "/events");

export async function POST(req: Request) {
  const body = await req.text();
  try {
    const res = await fetch(EVENTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": req.headers.get("user-agent") ?? "",
        "X-Forwarded-For":
          req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "",
      },
      body,
    });
    return new Response(null, { status: res.ok ? 204 : res.status });
  } catch {
    return new Response(null, { status: 502 });
  }
}
