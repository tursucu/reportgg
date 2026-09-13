/** GraphQL client for the admin backend (:8081) — every request carries X-Admin-Token. */

// kontrol.report.gg'de göreli /query kullanılır — Caddy o host'ta /query'yi
// :8081 admin portuna yönlendirir (adres tarayıcıya gömülmez, CORS yok).
// Dev'de localhost:8081'e düşer.
const ADMIN_GRAPHQL_URL =
  typeof window !== "undefined" && window.location.hostname.startsWith("kontrol.")
    ? "/query"
    : (process.env.NEXT_PUBLIC_ADMIN_GRAPHQL_URL ?? "http://localhost:8081/query");

/** localStorage key for the persisted admin token. */
export const ADMIN_TOKEN_KEY = "rlc_token";

/** Raised when the backend rejects the X-Admin-Token — callers drop to login. */
export class AdminAuthError extends Error {}

export async function adminGql<T>(
  query: string,
  variables?: Record<string, unknown>,
  tokenOverride?: string,
): Promise<T> {
  const token = tokenOverride ?? localStorage.getItem(ADMIN_TOKEN_KEY) ?? "";
  const res = await fetch(ADMIN_GRAPHQL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) {
    throw new Error(`GraphQL HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    data?: T;
    errors?: { message: string }[];
  };
  if (json.errors?.length) {
    const msg = json.errors.map((e) => e.message).join("; ");
    // The backend reports a bad/missing token as a GraphQL error on the admin root.
    if (msg.includes("X-Admin-Token")) throw new AdminAuthError(msg);
    throw new Error(msg);
  }
  return json.data as T;
}

// --- API types mirroring the admin part of backend/graph/schema.graphqls ---

export interface QueueStats {
  pending: number;
  processing: number;
  cold: number;
}

export interface AnalyticsSummary {
  sessions: number;
  pageviews: number;
  avgDurationSec: number;
  pagesPerSession: number;
}

export interface PageCount {
  path: string;
  count: number;
}

export interface CrawlerPlatformStatus {
  platform: string;
  lastCycleAt: string;
  lastCycleMs: number;
  playersSeen: number;
  newPlayers: number;
  sweepPosition: string;
  lastError: string | null;
}

export interface ErrorGroup {
  fingerprint: string;
  source: string; // crawler | worker | resolver
  kind: string;
  message: string;
  count: number;
  /** Son 1 saat / 24 saat olay sayısı — hata dindiyse 0'a düşer. */
  count1h: number;
  count24h: number;
  firstSeen: string;
  lastSeen: string;
  /** Son örneğin bağlamı, JSON string. */
  lastMeta: string;
}

export interface Discovery {
  puuid: string;
  platform: string;
  tier: string;
  rank: string;
  ts: string;
}

export interface AdminAdSlot {
  key: string;
  name: string;
  enabled: boolean;
  kind: string; // image | html
  imageUrl: string | null;
  linkUrl: string | null;
  html: string | null;
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
}

export interface AdSlotInput {
  key: string;
  name: string;
  enabled: boolean;
  kind: string;
  imageUrl?: string | null;
  linkUrl?: string | null;
  html?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
}

// --- Members & traffic (kontrol paneli "Kullanıcılar" + "Trafik" bölümleri) ---

/** admin.userStats — kayıt hunisi + abone sayısı (Paddle bağlanana dek premium=0). */
export interface AdminUserStats {
  total: number;
  last24h: number;
  last7d: number;
  last30d: number;
  /** E-postası doğrulanmış hesap sayısı. */
  verified: number;
  /** Simge doğrulamasıyla Riot hesabı sahiplenmiş üye sayısı. */
  claimed: number;
  /** Ücretli plandaki üye sayısı (abone). */
  premium: number;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  plan: string;
  emailVerified: boolean;
  /** google | password | both */
  provider: string;
  gameName: string | null;
  tagLine: string | null;
  region: string | null;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminUsersPage {
  items: AdminUser[];
  total: number;
}

/**
 * Günlük trafik satırı. `cf*` alanları CF_ANALYTICS_TOKEN sunucuda yokken
 * null döner (traffic.cfAvailable=false) — UI o kolonları "—" gösterir.
 */
export interface TrafficDay {
  date: string;
  visitors: number;
  pageviews: number;
  sessions: number;
  cfRequests: number | null;
  cfUniques: number | null;
  cfRumPageloads: number | null;
  cfRumVisits: number | null;
}

export interface TrafficReport {
  days: TrafficDay[];
  monthVisitors: number;
  monthPageviews: number;
  cfAvailable: boolean;
  cfError: string | null;
}
