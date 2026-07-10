import { GQL_OPS } from "@/lib/gqlOps.server";

/**
 * GraphQL proxy: istemciden {op, vars} alır, kayıtlı sorgu gövdesini sunucuda
 * ekleyip Go backend'ine iletir. Sorgu metinleri istemciye hiç inmez.
 * Backend adresi sunucu ortamından gelir (docker/prod'da iç ağ adresi).
 */
const BACKEND_URL =
  process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";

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

  const res = await fetch(BACKEND_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: body.vars ?? {} }),
    cache: "no-store",
  });
  return Response.json(await res.json(), { status: res.status });
}
