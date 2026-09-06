/**
 * GraphQL sorgu gövdeleri — TEK yer.
 *
 * Web tarafındaki `frontend/src/lib/gqlOps.server.ts` kuralının masaüstü
 * karşılığı: ekranlar sorgu metni yazmaz, buradan çağırır. Rust katmanı
 * (src-tauri/src/api) yalnız taşıyıcıdır, şemayı BİLMEZ — böylece yeni ekran
 * eklemek Rust'a dokunmayı gerektirmez.
 *
 * Alan adları `backend/graph/schema.graphqls` ile birebir; her biri yerel
 * backend'e (127.0.0.1:8080/query) karşı doğrulandı.
 */
import { gql } from "./gql";

/* ------------------------------------------------------------------ üyelik */

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  plan: string;
  account: ClaimedAccount | null;
  pendingClaim: AccountClaim | null;
}

export interface ClaimedAccount {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  claimedAt: string;
}

export interface AccountClaim {
  gameName: string;
  tagLine: string;
  region: string;
  targetIcon: number;
  fromIcon: number;
  expiresAt: string;
}

export interface AuthError {
  code: string;
  message: string;
}

export interface AuthPayload {
  me: Me | null;
  error: AuthError | null;
}

export interface ClaimPayload {
  claim: AccountClaim | null;
  me: Me | null;
  error: AuthError | null;
}

export interface AuthConfig {
  googleEnabled: boolean;
  googleStartPath: string;
  mailer: string;
}

const ME_FIELDS = `
  id email emailVerified plan
  account { puuid gameName tagLine region claimedAt }
  pendingClaim { gameName tagLine region targetIcon fromIcon expiresAt }
`;

export const fetchSession = () =>
  gql<{ me: Me | null; authConfig: AuthConfig }>(
    `query Session { me { ${ME_FIELDS} } authConfig { googleEnabled googleStartPath mailer } }`,
  );

export const fetchMe = () => gql<{ me: Me | null }>(`query Me { me { ${ME_FIELDS} } }`);

export const login = (email: string, password: string) =>
  gql<{ login: AuthPayload }>(
    `mutation Login($email:String!,$password:String!){ login(email:$email,password:$password){ me { ${ME_FIELDS} } error { code message } } }`,
    { email, password },
  );

export const register = (email: string, password: string) =>
  gql<{ register: AuthPayload }>(
    `mutation Register($email:String!,$password:String!){ register(email:$email,password:$password){ me { ${ME_FIELDS} } error { code message } } }`,
    { email, password },
  );

export const logout = () => gql<{ logout: boolean }>(`mutation Logout { logout }`);

export const requestPasswordReset = (email: string) =>
  gql<{ requestPasswordReset: boolean }>(
    `mutation Reset($email:String!){ requestPasswordReset(email:$email) }`,
    { email },
  );

export const resendVerification = () =>
  gql<{ resendVerification: boolean }>(`mutation Resend { resendVerification }`);

export const changePassword = (oldPassword: string, newPassword: string) =>
  gql<{ changePassword: AuthPayload }>(
    `mutation ChangePw($oldPassword:String!,$newPassword:String!){ changePassword(oldPassword:$oldPassword,newPassword:$newPassword){ me { ${ME_FIELDS} } error { code message } } }`,
    { oldPassword, newPassword },
  );

export const startAccountClaim = (gameName: string, tagLine: string, region: string) =>
  gql<{ startAccountClaim: ClaimPayload }>(
    `mutation StartClaim($gameName:String!,$tagLine:String!,$region:String!){
       startAccountClaim(gameName:$gameName,tagLine:$tagLine,region:$region){
         claim { gameName tagLine region targetIcon fromIcon expiresAt }
         me { ${ME_FIELDS} } error { code message } } }`,
    { gameName, tagLine, region },
  );

export const verifyAccountClaim = () =>
  gql<{ verifyAccountClaim: ClaimPayload }>(
    `mutation VerifyClaim { verifyAccountClaim {
       claim { gameName tagLine region targetIcon fromIcon expiresAt }
       me { ${ME_FIELDS} } error { code message } } }`,
  );

export const releaseAccount = () =>
  gql<{ releaseAccount: AuthPayload }>(
    `mutation ReleaseAccount { releaseAccount { me { ${ME_FIELDS} } error { code message } } }`,
  );

/* --------------------------------------------------------------- şampiyon */

export interface MatchupStat {
  opponent: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
}

export interface ChampionStat {
  champion: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
  pickrate: number;
  banrate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  cspm: number;
  goldPerMin: number;
  damagePerMin: number;
  counters: MatchupStat[];
}

export interface ChampionStatsPage {
  patch: string;
  tier: string;
  totalMatches: number;
  updatedAt: string | null;
  items: ChampionStat[];
}

export const fetchChampionStats = (v: {
  queue: number;
  tier: string;
  region: string;
  role?: string | null;
}) =>
  gql<{ championStats: ChampionStatsPage }>(
    `query Champions($queue:Int!,$tier:String!,$region:String!,$role:String){
       championStats(queue:$queue,tier:$tier,region:$region,role:$role){
         patch tier totalMatches updatedAt
         items { champion role games wins winrate pickrate banrate kda
                 avgKills avgDeaths avgAssists cspm goldPerMin damagePerMin
                 counters { opponent role games wins winrate } } } }`,
    v,
  );

export interface RunePageCount {
  primaryStyle: number;
  primary: number[];
  subStyle: number;
  secondary: number[];
  games: number;
  wins: number;
}

export interface ShardCount {
  offense: number;
  flex: number;
  defense: number;
  games: number;
  wins: number;
}

export interface ItemCount {
  itemId: number;
  games: number;
  wins: number;
}

export interface BuildCount {
  items: number[];
  games: number;
  wins: number;
}

export interface SlotItemCount {
  slot: number;
  itemId: number;
  games: number;
  wins: number;
}

export interface SpellPairStat {
  spell1: number;
  spell2: number;
  games: number;
  wins: number;
}

export interface ChampionPlayer {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  tier: string | null;
  games: number;
  wins: number;
  winrate: number;
  kda: number;
}

export interface SkillLevelCount {
  level: number;
  slot: number;
  games: number;
}

export interface MaxOrderCount {
  slots: number[];
  games: number;
}

export interface ChampionDetail {
  champion: string;
  patch: string;
  tier: string;
  totalMatches: number;
  timelineGames: number;
  roles: ChampionStat[];
  runePages: RunePageCount[];
  statShards: ShardCount[];
  spells: SpellPairStat[];
  starterItems: ItemCount[];
  buildOrders: BuildCount[];
  itemSlots: SlotItemCount[];
  items: ItemCount[];
  matchups: MatchupStat[];
  topPlayers: ChampionPlayer[];
  skillLevels: SkillLevelCount[];
  maxOrders: MaxOrderCount[];
}

export const fetchChampionDetail = (v: {
  champion: string;
  queue: number;
  tier: string;
  region: string;
  role?: string | null;
}) =>
  gql<{ championDetail: ChampionDetail }>(
    `query ChampionDetail($champion:String!,$queue:Int!,$tier:String!,$region:String!,$role:String){
       championDetail(champion:$champion,queue:$queue,tier:$tier,region:$region,role:$role){
         champion patch tier totalMatches timelineGames
         roles { champion role games wins winrate pickrate banrate kda avgKills avgDeaths avgAssists cspm goldPerMin damagePerMin counters { opponent role games wins winrate } }
         runePages { primaryStyle primary subStyle secondary games wins }
         statShards { offense flex defense games wins }
         spells { spell1 spell2 games wins }
         starterItems { itemId games wins }
         buildOrders { items games wins }
         itemSlots { slot itemId games wins }
         items { itemId games wins }
         matchups { opponent role games wins winrate }
         topPlayers { puuid gameName tagLine region tier games wins winrate kda }
         skillLevels { level slot games }
         maxOrders { slots games } } }`,
    v,
  );

/* ---------------------------------------------------------------- oyuncu */

export interface LeagueEntry {
  queueType: string;
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
}

export interface SummonerProfile {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  profileIconId: number;
  summonerLevel: number;
  updatedAt: string;
  leagueEntries: LeagueEntry[];
}

export interface LpChange {
  diff: number | null;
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
  teamId: number;
  teamPosition: string;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  goldEarned: number;
  damageToChampions: number;
  visionScore: number;
  items: number[];
  spell1Id: number;
  spell2Id: number;
  keystoneId: number;
  subStyleId: number;
  win: boolean;
  cspm: number;
  mvpScore: number | null;
  phaseScore: { laning: number | null; mid: number | null; late: number | null; total: number } | null;
  lp: LpChange | null;
}

export interface MatchRow {
  matchId: string;
  queueId: number;
  gameDurationSec: number;
  gameEndTs: number;
  subject: Participant | null;
  participants: Participant[];
}

export interface PlayerChampionStat {
  champion: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  cspm: number;
  topOpponent: string | null;
}

export interface PlayerData {
  profile: SummonerProfile;
  ladderRank: { position: number; total: number } | null;
  matches: { hasNext: boolean; items: MatchRow[] };
  championStats: PlayerChampionStat[];
}

export interface PlayerResult {
  player: PlayerData | null;
  error: { code: string; message: string } | null;
}

const PARTICIPANT_FIELDS = `
  puuid gameName tagLine championName champLevel teamId teamPosition
  kills deaths assists cs goldEarned damageToChampions visionScore items
  spell1Id spell2Id keystoneId subStyleId win cspm mvpScore
  phaseScore { laning mid late total }
  lp { diff afterLp afterTier afterRank promoted demoted }
`;

export const fetchPlayer = (v: {
  gameName: string;
  tagLine: string;
  region: string;
  top: number;
  skip: number;
  queueId?: number | null;
}) =>
  gql<{ player: PlayerResult }>(
    `query PlayerScreen($gameName:String!,$tagLine:String!,$region:String!,$top:Int!,$skip:Int!,$queueId:Int){
       player(gameName:$gameName,tagLine:$tagLine,region:$region){
         error { code message }
         player {
           profile { puuid gameName tagLine region profileIconId summonerLevel updatedAt
                     leagueEntries { queueType tier rank leaguePoints wins losses } }
           ladderRank { position total }
           matches(top:$top, skip:$skip, queueId:$queueId){
             hasNext
             items { matchId queueId gameDurationSec gameEndTs
                     subject { ${PARTICIPANT_FIELDS} }
                     participants { ${PARTICIPANT_FIELDS} } } }
           championStats { champion role games wins winrate kda avgKills avgDeaths avgAssists cspm topOpponent } } } }`,
    v,
  );

export const updateSummoner = (gameName: string, tagLine: string, region: string) =>
  gql<{ updateSummoner: { updatedAt: string } | null }>(
    `mutation Update($gameName:String!,$tagLine:String!,$region:String!){
       updateSummoner(gameName:$gameName,tagLine:$tagLine,region:$region){ updatedAt } }`,
    { gameName, tagLine, region },
  );

export interface PlayerSuggestion {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  profileIconId: number;
  summonerLevel: number;
  tier: string | null;
  division: string | null;
  leaguePoints: number | null;
}

export const searchPlayers = (query: string, region?: string | null, limit = 8) =>
  gql<{ searchPlayers: PlayerSuggestion[] }>(
    `query SearchPlayers($query:String!,$region:String,$limit:Int!){
       searchPlayers(query:$query,region:$region,limit:$limit){
         puuid gameName tagLine region profileIconId summonerLevel tier division leaguePoints } }`,
    { query, region: region ?? null, limit },
  );

/* ----------------------------------------------------------- liderlik */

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

export const fetchLeaderboard = (region: string, queue: string, limit: number) =>
  gql<{ leaderboard: LeaderboardRow[] }>(
    `query Leaderboard($region:String!,$queue:String!,$limit:Int!){
       leaderboard(region:$region,queue:$queue,limit:$limit){
         position puuid gameName tagLine tier division leaguePoints wins losses } }`,
    { region, queue, limit },
  );
