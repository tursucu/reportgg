import { GQL_OPS } from "./gqlOps.server";

/**
 * Sunucu bileşenlerinin ortak GraphQL çağrısı (SSR ilk yük). Sorgu gövdesi
 * kayıt defterinden gelir; backend adresi iç ağdan okunur. Hata durumunda
 * null döner — client bileşenler telafi fetch'iyle devam eder (sayfa yine
 * render olur, SEO ilk yükü kaybolur ama site çökmez).
 */
const BACKEND = process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";

export async function serverOp<T>(
  op: string,
  vars?: Record<string, unknown>,
): Promise<T | null> {
  const query = GQL_OPS[op];
  if (!query) return null;
  try {
    const res = await fetch(BACKEND, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: vars ?? {} }),
      cache: "no-store",
    });
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch {
    return null;
  }
}
