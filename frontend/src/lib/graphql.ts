/** Minimal GraphQL client for the Go backend (no heavy deps needed yet). */

const GRAPHQL_URL =
  process.env.NEXT_PUBLIC_GRAPHQL_URL ?? "http://localhost:8080/query";

export async function gql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }
  return json.data as T;
}

/**
 * Kayıtlı operasyon çağrısı: sorgu gövdesi istemciye İNMEZ — yalnızca
 * operasyon adı /api/gql proxy'sine gider, gövde sunucuda eklenir
 * (bkz. lib/gqlOps.server.ts). Yeni istemci sorguları bunu kullanmalı;
 * mevcut gql() çağrıları kademeli olarak buraya taşınacak.
 */
export async function op<T>(
  name: string,
  vars?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch("/api/gql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op: name, vars }),
    // ⚠️ credentials:"include" ŞART — oturum HttpOnly `rgg_session` çerezinde
    // taşınıyor ve login/register/logout mutasyonları token DÖNDÜRMÜYOR.
    // (Aynı origin'de "same-origin" da yeterdi; "include" niyeti açık kılıyor
    // ve member.report.gg gibi ayrı bir origin'den çağrıldığında da tutar.)
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`GraphQL HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    data?: T;
    errors?: { message: string }[];
  };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }
  return json.data as T;
}

// --- API types mirroring backend/graph/schema.graphqls ---

export interface LeagueEntry {
  queueType: string;
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
}

export interface Summoner {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  profileIconId: number;
  summonerLevel: number;
  updatedAt: string;
  leagueEntries: LeagueEntry[];
}

/** Maçın oyuncuya LP etkisi — ranked kuyruklarda ve yalnızca subject'te gelir. */
export interface LpChange {
  /** LP farkı; tier/kademe değiştiyse null (promoted/demoted'a bak). */
  diff: number | null;
  beforeLp: number;
  beforeTier: string;
  beforeRank: string;
  afterLp: number;
  afterTier: string;
  afterRank: string;
  promoted: boolean;
  demoted: boolean;
}

export interface Participant {
  puuid: string;
  gameName: string;
  tagLine: string;
  championName: string;
  champLevel: number;
  summonerLevel?: number;
  teamId: number;
  teamPosition: string;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  goldEarned: number;
  damageToChampions: number;
  damageTaken?: number;
  visionScore: number;
  items: number[];
  spell1Id?: number;
  spell2Id?: number;
  keystoneId?: number;
  subStyleId?: number;
  win: boolean;
  // v2 türetilmiş metrikler — yalnızca subject alanında istenir
  kp?: number | null;
  cspm?: number;
  csDiff10?: number | null;
  mvpScore?: number | null;
  /** Skor v2: timeline-faz kırılımlı puan; timeline türevi inmemişse null. */
  phaseScore?: PhaseScore | null;
  lp?: LpChange | null;
}

/** Skor v2 faz kırılımı (1-10) — oynanmamış faz null. */
export interface PhaseScore {
  laning?: number | null;
  mid?: number | null;
  late?: number | null;
  /** Geri dönüş bonusu (yalnız 3k+ geriden kazanılan maçta). */
  comeback?: number | null;
  total: number;
}

export interface TeamObjectives {
  teamId: number;
  win: boolean;
  championKills: number;
  towerKills: number;
  inhibitorKills: number;
  baronKills: number;
  dragonKills: number;
  heraldKills: number;
}

export interface Match {
  matchId: string;
  queueId: number;
  gameDurationSec: number;
  gameEndTs: number;
  teams: TeamObjectives[];
  participants: Participant[];
  /** Sorgulanan oyuncunun katılımcısı (player.matches yolundan gelirse dolu). */
  subject?: Participant | null;
}

// --- v2: player kök objesi ---

export interface MatchPage {
  items: Match[];
  hasNext: boolean;
}

export interface LpSnapshot {
  ts: string;
  queueType: string;
  tier: string;
  rank: string;
  leaguePoints: number;
}

export interface PlayerError {
  code: string; // PLAYER_NOT_FOUND | UNKNOWN_REGION
  message: string;
}

export interface ActivityDay {
  date: string; // YYYY-MM-DD (UTC gün)
  games: number;
  wins: number;
  durationSec: number;
}

/** Skorbord için katılımcının maç anındaki rank'i (matchRanks sorgusu). */
export interface ParticipantRank {
  puuid: string;
  tier: string;
  division: string;
  leaguePoints: number;
}

export interface LadderRank {
  position: number;
  total: number;
}

export interface LeaderboardRow {
  position: number;
  puuid: string;
  gameName: string | null;
  tagLine: string | null;
  tier: string;
  division: string;
  leaguePoints: number;
  wins: number;
  losses: number;
}

/** Alanlar sorguya göre kısmen istenir; hepsi optional. */
export interface Player {
  profile?: Summoner;
  matches?: MatchPage;
  lpHistory?: LpSnapshot[];
  activity?: ActivityDay[];
  ladderRank?: LadderRank | null;
}

export interface PlayerResult {
  player: Player | null;
  error: PlayerError | null;
}
