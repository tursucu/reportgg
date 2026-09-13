"use client";

/**
 * report.gg Console — admin panel, ported pixel-perfect from
 * design_handoff_riftline_console/report.gg Console.dc.html.
 * Token login → 5 sections (Overview, Crawler, Errors, Ad Slots, Players),
 * switched with client state; polls the admin API (:8081) every 10s.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ADMIN_TOKEN_KEY,
  AdminAuthError,
  adminGql,
  type AdminAdSlot,
  type AdminUsersPage,
  type AdminUserStats,
  type AdSlotInput,
  type AnalyticsSummary,
  type CrawlerPlatformStatus,
  type Discovery,
  type ErrorGroup,
  type PageCount,
  type QueueStats,
  type TrafficReport,
} from "@/lib/adminApi";
import BlogSection, { type BlogPostRow } from "./BlogSection";
import UsersSection from "./UsersSection";
import TrafficSection from "./TrafficSection";
import type { Summoner } from "@/lib/graphql";
import { profileIcon } from "@/lib/ddragon";
import { usePrefs } from "@/lib/prefs";
import { adminStrings, type AdminStrings } from "./strings";

// --- design tokens (globals.css: shared + rlc-* console-specific) ---

const V = {
  bg: "var(--bg)",
  card: "var(--card)",
  ink: "var(--ink)",
  sub: "var(--sub)",
  mut: "var(--mut)",
  faint: "var(--faint)",
  faint2: "var(--rlc-faint2)",
  win: "var(--win)",
  loss: "var(--loss)",
  warn: "var(--rlc-warn)",
  t03: "var(--rlc-t03)",
  t04: "var(--rlc-t04)",
  t05: "var(--rlc-t05)",
  t06: "var(--rlc-t06)",
  t08: "var(--rlc-t08)",
  t12: "var(--rlc-t12)",
};

const MONO = "ui-monospace, monospace";
const SERIF = "var(--font-lora), serif";
const COLD_BLUE = "#5F7E8C";

const TIER_BG: Record<string, string> = {
  CHALLENGER: "#B08D2E",
  GRANDMASTER: "#A34A3A",
  MASTER: "#8A5A9E",
  DIAMOND: "#5F7E8C",
  EMERALD: "#4E7A62",
  PLATINUM: "#4F8A83",
  GOLD: "#9A7A4F",
  SILVER: "#8B8578",
  BRONZE: "#8A6A50",
  IRON: "#6B6456",
};
const tierBg = (tier: string) => TIER_BG[tier] ?? "#8B8578";

const srcBg = (source: string) =>
  source === "crawler" ? "#5F7E8C" : source === "worker" ? "#8A5A9E" : "#8B8578";

// --- queries (all under the admin root; `recent` feeds the sidebar badge) ---

const BADGE_FIELD = `recent: errorGroups(days:1,limit:50){lastSeen}`;

const DASH_QUERY = `query($days:Int!){admin{
  liveVisitors
  analytics(days:$days){sessions pageviews avgDurationSec pagesPerSession}
  topPages(days:$days,limit:6){path count}
  queueStats{pending processing cold}
  systemStatus{diskUsedPct diskFreeGb diskTotalGb memUsedPct ingestPaused}
  ${BADGE_FIELD}
}}`;

const CRAWLER_QUERY = `query{admin{
  liveVisitors ladderSize
  rateLimits{host waiters retryInMs buckets{limit perSec used}}
  crawlerStatus{platform lastCycleAt lastCycleMs playersSeen newPlayers sweepPosition lastError}
  registrationLog(limit:8){puuid platform tier rank ts}
  ${BADGE_FIELD}
}}`;

const ERRORS_QUERY = `query($days:Int!){admin{
  liveVisitors
  groups: errorGroups(days:$days,limit:50){fingerprint source kind message count count1h count24h firstSeen lastSeen lastMeta}
  ${BADGE_FIELD}
}}`;

const ADS_QUERY = `query{admin{
  liveVisitors
  adSlots{key name enabled kind imageUrl linkUrl html startsAt endsAt updatedAt}
  ${BADGE_FIELD}
}}`;

const BLOG_LIST_QUERY = `query{admin{
  liveVisitors
  blogPosts{slug title description date updated tags minutes cover blocks published updatedAt}
  ${BADGE_FIELD}
}}`;

// Üyelik + trafik bölümleri (backend sözleşmesi: admin.userStats / users /
// traffic — alan adları rgg-backend'le birebir).
const USERS_LIMIT = 50;

const USERS_QUERY = `query($limit:Int!,$offset:Int!,$search:String){admin{
  liveVisitors
  userStats{total last24h last7d last30d verified claimed premium}
  users(limit:$limit,offset:$offset,search:$search){
    items{id email name plan emailVerified provider gameName tagLine region createdAt lastLoginAt}
    total
  }
  ${BADGE_FIELD}
}}`;

const TRAFFIC_QUERY = `query($days:Int!){admin{
  liveVisitors
  traffic(days:$days){
    days{date visitors pageviews sessions cfRequests cfUniques cfRumPageloads cfRumVisits}
    monthVisitors monthPageviews cfAvailable cfError
  }
  ${BADGE_FIELD}
}}`;

const PLAYERS_QUERY = `query{admin{
  liveVisitors
  players(limit:20){puuid gameName tagLine region profileIconId summonerLevel updatedAt
    leagueEntries{queueType tier rank leaguePoints wins losses}}
  ${BADGE_FIELD}
}}`;

const VALIDATE_QUERY = `{admin{liveVisitors}}`;

const REQUEUE_MUTATION = `mutation{adminRequeueStuck}`;
const UPSERT_MUTATION = `mutation($input:AdSlotInput!){adminUpsertAdSlot(input:$input){key}}`;
const DELETE_MUTATION = `mutation($key:ID!){adminDeleteAdSlot(key:$key)}`;
const TRIGGER_MUTATION = `mutation($g:String!,$t:String!,$r:String!){
  adminTriggerUpdate(gameName:$g,tagLine:$t,region:$r){puuid}
}`;

// --- formatting helpers ---

const HOUR = 3_600_000;
const DAY = 86_400_000;

function parseTs(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function fmtAgo(ms: number, L: AdminStrings): string {
  const m = Math.max(0, ms);
  if (m < HOUR) return Math.round(m / 60_000) + L.agoM;
  if (m < DAY) return Math.round(m / HOUR) + L.agoH;
  return Math.round(m / DAY) + L.agoD;
}

function fmtClock(iso: string): string {
  return new Date(parseTs(iso)).toTimeString().slice(0, 8);
}

function fmtDateTime(iso: string): string {
  const d = new Date(parseTs(iso));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function mmss(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

function shortPuuid(p: string): string {
  return p.length > 9 ? `${p.slice(0, 4)}…${p.slice(-4)}` : p;
}

/** lastMeta is a JSON string — pretty-print it for the expand panel. */
function prettyMeta(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/** Whole group as JSON for the clipboard (lastMeta parsed when possible). */
function groupJson(g: ErrorGroup): string {
  let meta: unknown = g.lastMeta;
  try {
    meta = JSON.parse(g.lastMeta);
  } catch {}
  return JSON.stringify({ ...g, lastMeta: meta }, null, 2);
}

/** "PLATINUM II p7" → badge tier + "II · p7" (fall back to the raw string). */
function sweepParts(sp: string): { tier: string; rest: string } {
  const parts = sp.split(" ");
  if (parts.length < 2) return { tier: sp, rest: "" };
  return { tier: parts[0], rest: parts.slice(1).join(" · ") };
}

// --- data shapes per section ---

interface RecentStamp {
  lastSeen: string;
}

interface SystemStatus {
  diskUsedPct: number;
  diskFreeGb: number;
  diskTotalGb: number;
  memUsedPct: number;
  ingestPaused: boolean;
}

interface DashData {
  analytics: AnalyticsSummary;
  topPages: PageCount[];
  queueStats: QueueStats;
  systemStatus: SystemStatus;
}

interface RateBucket {
  limit: number;
  perSec: number;
  used: number;
}
interface RateLimitStatus {
  host: string;
  waiters: number;
  retryInMs: number;
  buckets: RateBucket[];
}
interface CrawlerData {
  ladderSize: number;
  status: CrawlerPlatformStatus[];
  regLog: Discovery[];
  rateLimits: RateLimitStatus[];
}

type Page =
  | "dash"
  | "users"
  | "traffic"
  | "crawler"
  | "errors"
  | "ads"
  | "blog"
  | "players";
type BusyState = "idle" | "busy" | "done";

const EMPTY_AD_FORM = {
  key: "",
  name: "",
  kind: "image",
  imageUrl: "",
  linkUrl: "",
  html: "",
  startsAt: "",
  endsAt: "",
};

const NAV_ICONS: Record<Page, string> = {
  dash: "M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z",
  crawler: "M8 1l2 3h-4zM8 15l-2-3h4zM1 8l3-2v4zM15 8l-3 2V6zM6.5 6.5h3v3h-3z",
  errors: "M8 1L15 14H1L8 1zm-.8 5h1.6v4H7.2V6zm0 5h1.6v1.6H7.2V11z",
  ads: "M2 3h12v8H2V3zm2 10h8v1.5H4V13z",
  // blog: sayfa + satırlar (kalem ucu sağ üstte)
  blog: "M3 1.5h7l3 3v10H3v-13zm1.8 4.2h6v1.2h-6V5.7zm0 3h6v1.2h-6V8.7zm0 3h4v1.2h-4v-1.2z",
  players: "M8 2a3 3 0 110 6 3 3 0 010-6zM2 14c0-3 2.7-4.5 6-4.5s6 1.5 6 4.5H2z",
  // users: iki kişi (üyeler) — players'ın tek kişilik ikonundan ayrışır
  users:
    "M6 2.4a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM1 14c0-2.6 2.2-4 5-4s5 1.4 5 4H1zM11.7 3.6a2 2 0 110 4 2 2 0 010-4zM11.4 9.2c2 .1 3.6 1.2 3.6 3.6h-2.4c0-1.4-.4-2.6-1.2-3.6z",
  // traffic: sütun grafiği
  traffic: "M1.6 11h2.6v4H1.6zM6.2 7h2.6v8H6.2zM10.8 3h2.6v12h-2.6zM1 1.4h1.4v13.8H1z",
};

export default function AdminPage() {
  const { theme, lang, toggleTheme, toggleLang } = usePrefs();
  const L = adminStrings[lang];
  const fmtN = useCallback(
    (n: number) => n.toLocaleString(lang === "tr" ? "tr-TR" : "en-US"),
    [lang],
  );

  // auth
  const [authed, setAuthed] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [tokenErr, setTokenErr] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  // shell
  const [page, setPage] = useState<Page>("dash");
  const [offline, setOffline] = useState(false);
  const [badge, setBadge] = useState(0);
  const [liveVisitors, setLiveVisitors] = useState<number | null>(null);
  const [lastRef, setLastRef] = useState(0);
  const [nowTs, setNowTs] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);

  // section data (kept on screen while polling / offline)
  const [days, setDays] = useState(7);
  const [errDays, setErrDays] = useState(7);
  const [dash, setDash] = useState<DashData | null>(null);
  const [crawler, setCrawler] = useState<CrawlerData | null>(null);
  const [errGroups, setErrGroups] = useState<ErrorGroup[] | null>(null);
  const [slots, setSlots] = useState<AdminAdSlot[] | null>(null);
  const [playersList, setPlayersList] = useState<Summoner[] | null>(null);
  const [userStats, setUserStats] = useState<AdminUserStats | null>(null);
  const [usersPage, setUsersPage] = useState<AdminUsersPage | null>(null);
  // Arama: kutu anında yazılır, sorgu 300 ms sonra gider (debounce).
  const [userInput, setUserInput] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [userOffset, setUserOffset] = useState(0);
  const [trafficDays, setTrafficDays] = useState(30);
  const [traffic, setTraffic] = useState<TrafficReport | null>(null);
  const [blogPosts, setBlogPosts] = useState<BlogPostRow[] | null>(null);

  // interactions
  const [expErr, setExpErr] = useState<string | null>(null);
  const [requeue, setRequeue] = useState<BusyState>("idle");
  const [requeueN, setRequeueN] = useState(0);
  const [adFormOpen, setAdFormOpen] = useState(false);
  const [adEditKey, setAdEditKey] = useState<string | null>(null);
  const [adConfirm, setAdConfirm] = useState<string | null>(null);
  const [adSaving, setAdSaving] = useState(false);
  const [adF, setAdF] = useState({ ...EMPTY_AD_FORM });
  const [plF, setPlF] = useState({ name: "", tag: "", region: "tr1" });
  const [plTrig, setPlTrig] = useState<BusyState>("idle");
  const [plBusy, setPlBusy] = useState<Record<string, BusyState>>({});

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);

  // auto-login on revisit (token persisted in localStorage)
  useEffect(() => {
    if (localStorage.getItem(ADMIN_TOKEN_KEY)) setAuthed(true);
    setNowTs(Date.now());
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setAuthed(false);
    setTokenInput("");
    setPage("dash");
    setOffline(false);
    setBadge(0);
    setLiveVisitors(null);
    setDash(null);
    setCrawler(null);
    setErrGroups(null);
    setSlots(null);
    setPlayersList(null);
    setBlogPosts(null);
    setUserStats(null);
    setUsersPage(null);
    setUserInput("");
    setUserSearch("");
    setUserOffset(0);
    setTraffic(null);
  }, []);

  /** Auth errors drop back to login; anything else raises the offline banner. */
  const handleErr = useCallback(
    (e: unknown) => {
      if (e instanceof AdminAuthError) {
        logout();
        setTokenErr(e.message);
      } else {
        setOffline(true);
      }
    },
    [logout],
  );

  const applyBadge = useCallback((recent: RecentStamp[]) => {
    const now = Date.now();
    setBadge(recent.filter((r) => now - parseTs(r.lastSeen) < HOUR).length);
  }, []);

  const refresh = useCallback(async () => {
    try {
      if (page === "dash") {
        const d = await adminGql<{
          admin: {
            liveVisitors: number;
            analytics: AnalyticsSummary;
            topPages: PageCount[];
            queueStats: QueueStats;
            systemStatus: SystemStatus;
            recent: RecentStamp[];
          };
        }>(DASH_QUERY, { days });
        setDash({
          analytics: d.admin.analytics,
          topPages: d.admin.topPages,
          queueStats: d.admin.queueStats,
          systemStatus: d.admin.systemStatus,
        });
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "users") {
        const d = await adminGql<{
          admin: {
            liveVisitors: number;
            userStats: AdminUserStats;
            users: AdminUsersPage;
            recent: RecentStamp[];
          };
        }>(USERS_QUERY, {
          limit: USERS_LIMIT,
          offset: userOffset,
          search: userSearch.trim() || null,
        });
        setUserStats(d.admin.userStats);
        setUsersPage(d.admin.users);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "traffic") {
        const d = await adminGql<{
          admin: { liveVisitors: number; traffic: TrafficReport; recent: RecentStamp[] };
        }>(TRAFFIC_QUERY, { days: trafficDays });
        setTraffic(d.admin.traffic);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "crawler") {
        const d = await adminGql<{
          admin: {
            liveVisitors: number;
            ladderSize: number;
            crawlerStatus: CrawlerPlatformStatus[];
            registrationLog: Discovery[];
            rateLimits: RateLimitStatus[];
            recent: RecentStamp[];
          };
        }>(CRAWLER_QUERY);
        setCrawler({
          ladderSize: d.admin.ladderSize,
          status: d.admin.crawlerStatus,
          regLog: d.admin.registrationLog,
          rateLimits: d.admin.rateLimits,
        });
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "errors") {
        const d = await adminGql<{
          admin: { liveVisitors: number; groups: ErrorGroup[]; recent: RecentStamp[] };
        }>(ERRORS_QUERY, { days: errDays });
        setErrGroups(d.admin.groups);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "ads") {
        const d = await adminGql<{
          admin: { liveVisitors: number; adSlots: AdminAdSlot[]; recent: RecentStamp[] };
        }>(ADS_QUERY);
        setSlots(d.admin.adSlots);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else if (page === "blog") {
        const d = await adminGql<{
          admin: { liveVisitors: number; blogPosts: BlogPostRow[]; recent: RecentStamp[] };
        }>(BLOG_LIST_QUERY);
        setBlogPosts(d.admin.blogPosts);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      } else {
        const d = await adminGql<{
          admin: { liveVisitors: number; players: Summoner[]; recent: RecentStamp[] };
        }>(PLAYERS_QUERY);
        setPlayersList(d.admin.players);
        setLiveVisitors(d.admin.liveVisitors);
        applyBadge(d.admin.recent);
      }
      setOffline(false);
      setLastRef(Date.now());
    } catch (e) {
      handleErr(e);
    }
  }, [page, days, errDays, userSearch, userOffset, trafficDays, applyBadge, handleErr]);

  // 300 ms debounce: her tuşta sorgu atmaz, sayfalama başa döner.
  useEffect(() => {
    const t = setTimeout(() => {
      setUserSearch(userInput);
      setUserOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [userInput]);

  // 10s polling for the active section + sidebar; immediate on section/filter change
  useEffect(() => {
    if (!authed) return;
    refresh();
    const iv = setInterval(refresh, 10_000);
    return () => clearInterval(iv);
  }, [authed, refresh]);

  // 1s ticker for the "Refreshed: Xs ago" label and relative times
  useEffect(() => {
    if (!authed) return;
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [authed]);

  const connect = async () => {
    const tok = tokenInput.trim();
    if (!tok) {
      setTokenErr(L.tokenErr);
      return;
    }
    if (connecting) return;
    setConnecting(true);
    try {
      // light validation query — a bad token comes back as a GraphQL error
      await adminGql<{ admin: { liveVisitors: number } }>(VALIDATE_QUERY, undefined, tok);
      localStorage.setItem(ADMIN_TOKEN_KEY, tok);
      setTokenErr(null);
      setAuthed(true);
    } catch (e) {
      setTokenErr(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  const copyText = (text: string, id: string) => {
    try {
      navigator.clipboard.writeText(text);
    } catch {}
    setCopied(id);
    later(() => setCopied((c) => (c === id ? null : c)), 1600);
  };

  const onRequeue = async () => {
    if (requeue !== "idle") return;
    setRequeue("busy");
    try {
      const d = await adminGql<{ adminRequeueStuck: number }>(REQUEUE_MUTATION);
      setRequeueN(d.adminRequeueStuck);
      setRequeue("done");
      later(() => setRequeue("idle"), 2500);
      refresh();
    } catch (e) {
      setRequeue("idle");
      handleErr(e);
    }
  };

  const slotInput = (s: AdminAdSlot): AdSlotInput => ({
    key: s.key,
    name: s.name,
    enabled: s.enabled,
    kind: s.kind,
    imageUrl: s.imageUrl || null,
    linkUrl: s.linkUrl || null,
    html: s.html || null,
    startsAt: s.startsAt || null,
    endsAt: s.endsAt || null,
  });

  const toggleSlot = async (slot: AdminAdSlot) => {
    // optimistic flip, revert on failure
    setSlots((prev) =>
      prev?.map((x) => (x.key === slot.key ? { ...x, enabled: !x.enabled } : x)) ?? prev,
    );
    try {
      await adminGql(UPSERT_MUTATION, {
        input: slotInput({ ...slot, enabled: !slot.enabled }),
      });
      refresh();
    } catch (e) {
      setSlots((prev) =>
        prev?.map((x) => (x.key === slot.key ? { ...x, enabled: slot.enabled } : x)) ?? prev,
      );
      handleErr(e);
    }
  };

  const openAdForm = (slot: AdminAdSlot | null) => {
    setAdFormOpen(true);
    setAdEditKey(slot ? slot.key : null);
    setAdF(
      slot
        ? {
            key: slot.key,
            name: slot.name,
            kind: slot.kind,
            imageUrl: slot.imageUrl ?? "",
            linkUrl: slot.linkUrl ?? "",
            html: slot.html ?? "",
            startsAt: slot.startsAt ?? "",
            endsAt: slot.endsAt ?? "",
          }
        : { ...EMPTY_AD_FORM },
    );
  };

  const saveSlot = async () => {
    if (!adF.key.trim() || adSaving) return;
    const existing = slots?.find((x) => x.key === adEditKey);
    const input: AdSlotInput = {
      key: adF.key.trim(),
      name: adF.name,
      enabled: existing?.enabled ?? true,
      kind: adF.kind,
      imageUrl: adF.imageUrl || null,
      linkUrl: adF.linkUrl || null,
      html: adF.html || null,
      startsAt: adF.startsAt || null,
      endsAt: adF.endsAt || null,
    };
    setAdSaving(true);
    try {
      await adminGql(UPSERT_MUTATION, { input });
      setAdFormOpen(false);
      setAdEditKey(null);
      await refresh();
    } catch (e) {
      handleErr(e);
    } finally {
      setAdSaving(false);
    }
  };

  const deleteSlot = async (key: string) => {
    setAdConfirm(null);
    setSlots((prev) => prev?.filter((x) => x.key !== key) ?? prev);
    try {
      await adminGql(DELETE_MUTATION, { key });
      refresh();
    } catch (e) {
      handleErr(e);
      refresh();
    }
  };

  const onTrigger = async () => {
    if (plTrig !== "idle" || !plF.name.trim()) return;
    setPlTrig("busy");
    try {
      await adminGql(TRIGGER_MUTATION, {
        g: plF.name.trim(),
        t: plF.tag.trim(),
        r: plF.region,
      });
      setPlTrig("done");
      later(() => {
        setPlTrig("idle");
        setPlF((f) => ({ name: "", tag: "", region: f.region }));
      }, 1800);
    } catch (e) {
      setPlTrig("idle");
      handleErr(e);
    }
  };

  const onRowTrigger = async (p: Summoner) => {
    if ((plBusy[p.puuid] ?? "idle") !== "idle") return;
    setPlBusy((b) => ({ ...b, [p.puuid]: "busy" }));
    try {
      await adminGql(TRIGGER_MUTATION, { g: p.gameName, t: p.tagLine, r: p.region });
      setPlBusy((b) => ({ ...b, [p.puuid]: "done" }));
      later(() => setPlBusy((b) => ({ ...b, [p.puuid]: "idle" })), 1800);
    } catch (e) {
      setPlBusy((b) => ({ ...b, [p.puuid]: "idle" }));
      handleErr(e);
    }
  };

  // ---- login screen ----

  if (!authed) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: V.bg,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          style={{
            width: 380,
            background: V.card,
            border: `1px solid ${V.t08}`,
            borderRadius: 20,
            padding: "36px 34px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: "#BC5A3C",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#FBF9F4",
                fontFamily: SERIF,
                fontWeight: 700,
                fontSize: 16,
              }}
            >
              R
            </div>
            <div>
              <div style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 600, color: V.ink }}>
                report.gg Console
              </div>
              <div style={{ fontSize: 11.5, color: V.faint, fontWeight: 600 }}>
                report.gg · admin
              </div>
            </div>
          </div>
          <div
            style={{
              marginTop: 26,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: ".05em",
              textTransform: "uppercase",
              color: V.faint,
            }}
          >
            {L.tokenLabel}
          </div>
          <input
            value={tokenInput}
            onChange={(e) => {
              setTokenInput(e.target.value);
              setTokenErr(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") connect();
            }}
            type="password"
            placeholder="rl_admin_••••••••"
            style={{
              marginTop: 8,
              width: "100%",
              padding: "12px 15px",
              borderRadius: 12,
              border: `1px solid ${V.t12}`,
              background: V.bg,
              fontSize: 14,
              outline: "none",
              color: V.ink,
              letterSpacing: ".04em",
            }}
          />
          {tokenErr && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: V.loss, fontWeight: 700 }}>
              {tokenErr}
            </div>
          )}
          <div
            onClick={connect}
            className="hover-accent-dark"
            style={{
              marginTop: 16,
              padding: 12,
              borderRadius: 12,
              background: "#BC5A3C",
              color: "#FBF9F4",
              fontWeight: 800,
              fontSize: 14,
              textAlign: "center",
              cursor: "pointer",
            }}
          >
            {L.connect}
          </div>
          <div style={{ marginTop: 14, fontSize: 11.5, lineHeight: 1.6, color: V.faint }}>
            {L.tokenHint}
          </div>
        </div>
      </div>
    );
  }

  // ---- console ----

  const agoSec = Math.max(0, Math.floor((nowTs - lastRef) / 1000));
  const agoStr = lastRef === 0 || agoSec < 2 ? L.agoJust : `${agoSec} ${L.agoS}`;

  const navItems: [Page, string][] = [
    ["dash", L.navDash],
    ["users", L.navUsers],
    ["traffic", L.navTraffic],
    ["crawler", L.navCrawler],
    ["errors", L.navErrors],
    ["ads", L.navAds],
    ["blog", "Blog"],
    ["players", L.navPlayers],
  ];

  const titles: Record<Page, [string, string]> = {
    dash: [L.dashTitle, L.dashSub],
    users: [L.usersTitle, L.usersSub],
    traffic: [L.trafficTitle, L.trafficSub],
    crawler: [L.crawlerTitle, L.crawlerSub],
    errors: [L.errorsTitle, L.errorsSub],
    ads: [L.adsTitle, L.adsSub],
    blog: ["Blog", "Editoryal içerik — panelden yaz, anında yayında"],
    players: [L.playersTitle, L.playersSub],
  };

  const loading =
    (page === "dash" && !dash) ||
    (page === "users" && (!userStats || !usersPage)) ||
    (page === "traffic" && !traffic) ||
    (page === "crawler" && !crawler) ||
    (page === "errors" && !errGroups) ||
    (page === "ads" && !slots) ||
    (page === "blog" && !blogPosts) ||
    (page === "players" && !playersList);

  const dayTab = (d: number, active: boolean, onGo: () => void, label: string) => (
    <div
      key={d}
      onClick={onGo}
      className="rlc-hover-bc18"
      style={{
        padding: "6px 14px",
        borderRadius: 9,
        fontSize: 12.5,
        fontWeight: 800,
        cursor: "pointer",
        background: active ? V.ink : V.card,
        color: active ? V.bg : V.faint,
        border: `1px solid ${active ? V.ink : V.t12}`,
      }}
    >
      {label}
    </div>
  );

  const sectionLabelStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: ".05em",
    textTransform: "uppercase",
    color: V.faint,
  };

  const tableHeadStyle = (cols: string): React.CSSProperties => ({
    display: "grid",
    gridTemplateColumns: cols,
    gap: 10,
    padding: "11px 20px",
    fontSize: 10.5,
    fontWeight: 800,
    letterSpacing: ".05em",
    textTransform: "uppercase",
    color: V.faint2,
    borderBottom: `1px solid ${V.t08}`,
  });

  const badgePill = (text: string, bg: string) => (
    <span
      style={{
        padding: "2px 8px",
        borderRadius: 6,
        background: bg,
        color: "#FBF9F4",
        fontSize: 10,
        fontWeight: 800,
      }}
    >
      {text}
    </span>
  );

  const emptyRow = (
    <div style={{ padding: "16px 20px", fontSize: 12.5, color: V.faint, textAlign: "center" }}>
      —
    </div>
  );

  const adInputStyle: React.CSSProperties = {
    width: "100%",
    padding: "9px 12px",
    borderRadius: 10,
    border: `1px solid ${V.t12}`,
    background: V.bg,
    fontSize: 13,
    outline: "none",
    color: V.ink,
  };

  const adFieldLabel = (text: string) => (
    <div style={{ fontSize: 11, fontWeight: 800, color: V.faint, marginBottom: 5 }}>{text}</div>
  );

  return (
    <div
      style={{ minHeight: "100vh", background: V.bg, color: V.ink, display: "flex", flex: 1 }}
    >
      {/* Sidebar */}
      <div
        style={{
          width: 216,
          flex: "none",
          borderRight: `1px solid ${V.t08}`,
          padding: "20px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          position: "sticky",
          top: 0,
          height: "100vh",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "4px 10px 18px" }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: "#BC5A3C",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#FBF9F4",
              fontFamily: SERIF,
              fontWeight: 700,
              fontSize: 14,
            }}
          >
            R
          </div>
          <div>
            <div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, lineHeight: 1.1 }}>
              report.gg Console
            </div>
            <div style={{ fontSize: 10, color: V.faint, fontWeight: 700 }}>report.gg</div>
          </div>
        </div>
        {navItems.map(([id, label]) => {
          const active = page === id;
          return (
            <div
              key={id}
              onClick={() => setPage(id)}
              className={active ? undefined : "rlc-hover-t04"}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "9px 12px",
                borderRadius: 10,
                cursor: "pointer",
                background: active ? "var(--rlc-nav-active-bg)" : "transparent",
                color: active ? "var(--rlc-nav-active-fg)" : V.sub,
                fontWeight: active ? 800 : 600,
                fontSize: 13.5,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                <path d={NAV_ICONS[id]} />
              </svg>
              <span style={{ flex: 1 }}>{label}</span>
              {id === "errors" && badge > 0 && (
                <span
                  style={{
                    minWidth: 18,
                    height: 17,
                    padding: "0 5px",
                    borderRadius: 9,
                    background: V.loss,
                    color: "#FBF9F4",
                    fontSize: 10,
                    fontWeight: 800,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {badge}
                </span>
              )}
            </div>
          );
        })}
        <div style={{ flex: 1 }} />
        <div
          style={{
            padding: "10px 12px",
            borderTop: `1px solid ${V.t08}`,
            display: "flex",
            flexDirection: "column",
            gap: 9,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: "#4E7A62",
                animation: "rlcpulse 2s infinite",
              }}
            />
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: V.sub,
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              }}
            >
              {fmtN(liveVisitors ?? 0)} {L.liveNow}
            </span>
          </div>
          <div style={{ fontSize: 11, color: V.faint, fontVariantNumeric: "tabular-nums" }}>
            {L.refreshed} {agoStr}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <div
              onClick={toggleTheme}
              title={L.themeTip}
              className="rlc-hover-t04"
              style={{
                width: 30,
                height: 26,
                borderRadius: 8,
                border: `1px solid ${V.t12}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {theme === "dark" ? "☀" : "☾"}
            </div>
            <div
              onClick={toggleLang}
              className="rlc-hover-t04"
              style={{
                height: 26,
                padding: "0 9px",
                borderRadius: 8,
                border: `1px solid ${V.t12}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 800,
                color: V.sub,
              }}
            >
              {lang === "tr" ? "EN" : "TR"}
            </div>
            <div
              onClick={logout}
              title={L.logout}
              className="rlc-hover-logout"
              style={{
                width: 30,
                height: 26,
                borderRadius: 8,
                border: `1px solid ${V.t12}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 12,
                color: V.faint,
              }}
            >
              ⏻
            </div>
          </div>
        </div>
      </div>

      {/* Main */}
      <div style={{ flex: 1, minWidth: 0, padding: "26px 30px 60px", maxWidth: 1180 }}>
        {offline && (
          <div
            style={{
              marginBottom: 18,
              padding: "12px 18px",
              borderRadius: 12,
              background: "rgba(176,96,79,.12)",
              border: "1px solid rgba(176,96,79,.4)",
              color: V.loss,
              fontWeight: 800,
              fontSize: 13.5,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: V.loss }} />
            {L.offlineBanner}
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 22 }}>
          <span style={{ fontFamily: SERIF, fontSize: 25, fontWeight: 600 }}>
            {titles[page][0]}
          </span>
          <span style={{ fontSize: 12.5, color: V.faint }}>{titles[page][1]}</span>
        </div>

        {loading && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 14 }}>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: 104,
                    borderRadius: 16,
                    background: V.t06,
                    animation: `rlcskel 1.2s infinite ${i * 0.1}s`,
                  }}
                />
              ))}
            </div>
            <div
              style={{
                height: 300,
                borderRadius: 16,
                background: V.t06,
                animation: "rlcskel 1.2s infinite .3s",
              }}
            />
          </div>
        )}

        {/* ==== OVERVIEW ==== */}
        {!loading && page === "dash" && dash && (
          <div>
            <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
              {[
                [1, L.d1],
                [7, L.d7],
                [30, L.d30],
              ].map(([d, label]) =>
                dayTab(d as number, days === d, () => setDays(d as number), label as string),
              )}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))",
                gap: 12,
              }}
            >
              {[
                { label: L.stVisitors, value: fmtN(liveVisitors ?? 0) },
                { label: L.stSessions, value: fmtN(dash.analytics.sessions) },
                { label: L.stPageviews, value: fmtN(dash.analytics.pageviews) },
                { label: L.stDuration, value: mmss(dash.analytics.avgDurationSec) },
                { label: L.stPps, value: dash.analytics.pagesPerSession.toFixed(1) },
              ].map((st) => (
                <div
                  key={st.label}
                  style={{
                    background: V.card,
                    border: `1px solid ${V.t08}`,
                    borderRadius: 16,
                    padding: "16px 18px",
                  }}
                >
                  <div
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      textTransform: "uppercase",
                      color: V.faint,
                    }}
                  >
                    {st.label}
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      fontFamily: SERIF,
                      fontSize: 26,
                      fontWeight: 600,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {st.value}
                  </div>
                </div>
              ))}
            </div>
            <div
              style={{
                marginTop: 14,
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))",
                gap: 14,
                alignItems: "start",
              }}
            >
              <div
                style={{
                  background: V.card,
                  border: `1px solid ${V.t08}`,
                  borderRadius: 16,
                  padding: "20px 22px",
                }}
              >
                <div style={sectionLabelStyle}>{L.topPages}</div>
                <div
                  style={{ marginTop: 13, display: "flex", flexDirection: "column", gap: 9 }}
                >
                  {dash.topPages.length === 0 && emptyRow}
                  {dash.topPages.map((tp) => {
                    const max = Math.max(...dash.topPages.map((x) => x.count), 1);
                    return (
                      <div
                        key={tp.path}
                        style={{ display: "flex", alignItems: "center", gap: 12 }}
                      >
                        <span
                          style={{
                            flex: 1,
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: V.sub,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            fontFamily: MONO,
                          }}
                        >
                          {tp.path}
                        </span>
                        <div
                          style={{
                            width: "clamp(70px,26%,180px)",
                            height: 7,
                            borderRadius: 999,
                            background: V.t06,
                            flex: "none",
                          }}
                        >
                          <div
                            style={{
                              width: `${Math.round((tp.count / max) * 100)}%`,
                              height: "100%",
                              borderRadius: 999,
                              background: "#BC5A3C",
                              opacity: 0.75,
                            }}
                          />
                        </div>
                        <span
                          style={{
                            width: 64,
                            textAlign: "right",
                            fontSize: 12.5,
                            fontWeight: 800,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {fmtN(tp.count)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div
                style={{
                  background: V.card,
                  border: `1px solid ${V.t08}`,
                  borderRadius: 16,
                  padding: "20px 22px",
                }}
              >
                <div style={sectionLabelStyle}>{L.queueHealth}</div>
                {dash.systemStatus && (
                  <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                    {[
                      { label: "Disk", pct: dash.systemStatus.diskUsedPct,
                        sub: `${dash.systemStatus.diskFreeGb.toFixed(1)} GB boş / ${dash.systemStatus.diskTotalGb.toFixed(0)} GB` },
                      { label: "RAM", pct: dash.systemStatus.memUsedPct, sub: "" },
                    ].map((m) => (
                      <div key={m.label}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, color: V.sub }}>
                          <span>{m.label}{m.sub ? ` · ${m.sub}` : ""}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums", color: m.pct >= 85 ? V.loss : m.pct >= 70 ? V.warn : V.win }}>
                            %{m.pct.toFixed(1)}
                          </span>
                        </div>
                        <div style={{ marginTop: 4, height: 6, borderRadius: 4, background: V.t08, overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, m.pct)}%`, height: "100%", borderRadius: 4,
                            background: m.pct >= 85 ? V.loss : m.pct >= 70 ? V.warn : V.win }} />
                        </div>
                      </div>
                    ))}
                    {dash.systemStatus.ingestPaused && (
                      <div style={{ padding: "6px 10px", borderRadius: 8, background: V.loss + "22",
                        color: V.loss, fontSize: 12, fontWeight: 800 }}>
                        ⏸ Disk dolu — arka plan ingest duraklatıldı (kullanıcı akışları sürüyor)
                      </div>
                    )}
                  </div>
                )}
                <div
                  style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 11 }}
                >
                  {[
                    { label: L.qPending, value: dash.queueStats.pending, dot: V.warn },
                    { label: L.qProcessing, value: dash.queueStats.processing, dot: V.win },
                    { label: L.qCold, value: dash.queueStats.cold, dot: COLD_BLUE },
                  ].map((qr) => (
                    <div
                      key={qr.label}
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: qr.dot,
                          flex: "none",
                        }}
                      />
                      <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: V.sub }}>
                        {qr.label}
                      </span>
                      <span
                        style={{
                          fontSize: 14,
                          fontWeight: 800,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {fmtN(qr.value)}
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  onClick={onRequeue}
                  className="rlc-hover-bc18"
                  style={{
                    marginTop: 16,
                    padding: 9,
                    borderRadius: 10,
                    textAlign: "center",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    background: requeue === "done" ? "var(--rlc-done-bg)" : V.card,
                    color: requeue === "done" ? V.win : V.sub,
                    border: `1px solid ${V.t12}`,
                  }}
                >
                  {requeue === "busy"
                    ? L.requeueBusy
                    : requeue === "done"
                      ? L.requeueDone.replace("12", String(requeueN))
                      : L.requeue}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==== USERS ==== */}
        {!loading && page === "users" && userStats && usersPage && (
          <UsersSection
            stats={userStats}
            page={usersPage}
            search={userInput}
            onSearch={setUserInput}
            offset={userOffset}
            limit={USERS_LIMIT}
            onOffset={setUserOffset}
            V={V}
            L={L}
            fmtN={fmtN}
            mono={MONO}
            serif={SERIF}
            secLabel={sectionLabelStyle}
            headStyle={tableHeadStyle}
            ago={(iso) => fmtAgo(nowTs - parseTs(iso), L)}
            full={fmtDateTime}
          />
        )}

        {/* ==== TRAFFIC ==== */}
        {!loading && page === "traffic" && traffic && (
          <div>
            <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
              {[
                [7, L.d7],
                [30, L.d30],
              ].map(([d, label]) =>
                dayTab(
                  d as number,
                  trafficDays === d,
                  () => setTrafficDays(d as number),
                  label as string,
                ),
              )}
            </div>
            <TrafficSection
              data={traffic}
              days={trafficDays}
              V={V}
              L={L}
              fmtN={fmtN}
              mono={MONO}
              serif={SERIF}
              secLabel={sectionLabelStyle}
              headStyle={tableHeadStyle}
            />
          </div>
        )}

        {/* ==== CRAWLER ==== */}
        {!loading && page === "crawler" && crawler && (
          <div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
              {[
                { label: L.csLadder, value: fmtN(crawler.ladderSize) },
                { label: L.csPlatforms, value: String(crawler.status.length) },
                { label: L.csCycle, value: L.cycleVal },
              ].map((cs) => (
                <div
                  key={cs.label}
                  style={{
                    background: V.card,
                    border: `1px solid ${V.t08}`,
                    borderRadius: 16,
                    padding: "16px 18px",
                  }}
                >
                  <div
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      textTransform: "uppercase",
                      color: V.faint,
                    }}
                  >
                    {cs.label}
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      fontFamily: SERIF,
                      fontSize: 24,
                      fontWeight: 600,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {cs.value}
                  </div>
                </div>
              ))}
            </div>
            <div
              style={{
                marginTop: 14,
                background: V.card,
                border: `1px solid ${V.t08}`,
                borderRadius: 16,
                overflowX: "auto",
              }}
            >
              <div style={{ minWidth: 820 }}>
                <div
                  style={{
                    ...tableHeadStyle("64px 1fr 1.4fr .9fr .9fr .9fr 1.2fr"),
                    gap: 8,
                  }}
                >
                  <span />
                  <span>{L.hPlatform}</span>
                  <span>{L.hSweep}</span>
                  <span style={{ textAlign: "right" }}>{L.hSeen}</span>
                  <span style={{ textAlign: "right" }}>{L.hNew}</span>
                  <span style={{ textAlign: "right" }}>{L.hCycle}</span>
                  <span>{L.hError}</span>
                </div>
                {crawler.status.length === 0 && emptyRow}
                {crawler.status.map((pr) => {
                  const err = pr.lastError ?? "";
                  // stale cycle (> 20 min since last completion) counts as slow
                  const slow = nowTs - parseTs(pr.lastCycleAt) > 20 * 60_000;
                  const sweep = sweepParts(pr.sweepPosition);
                  return (
                    <div
                      key={pr.platform}
                      className="rlc-hover-t03"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "64px 1fr 1.4fr .9fr .9fr .9fr 1.2fr",
                        gap: 8,
                        padding: "9px 20px",
                        alignItems: "center",
                        borderBottom: `1px solid ${V.t05}`,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      <span
                        title={err ? err : slow ? L.slowCycle : "OK"}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: err ? V.loss : slow ? V.warn : V.win,
                          cursor: "default",
                        }}
                      />
                      <span style={{ fontSize: 13, fontWeight: 800, fontFamily: MONO }}>
                        {pr.platform}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: V.sub }}>
                        <span
                          style={{
                            padding: "2px 7px",
                            borderRadius: 6,
                            background: tierBg(sweep.tier),
                            color: "#FBF9F4",
                            fontSize: 10,
                            fontWeight: 800,
                            marginRight: 6,
                          }}
                        >
                          {sweep.tier}
                        </span>
                        {sweep.rest}
                      </span>
                      <span style={{ textAlign: "right", fontSize: 12.5, fontWeight: 700 }}>
                        {fmtN(pr.playersSeen)}
                      </span>
                      <span
                        style={{
                          textAlign: "right",
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: V.win,
                        }}
                      >
                        +{fmtN(pr.newPlayers)}
                      </span>
                      <span style={{ textAlign: "right", fontSize: 12.5, color: V.mut }}>
                        {fmtN(pr.lastCycleMs)} ms
                      </span>
                      <span
                        title={err}
                        style={{
                          fontSize: 11.5,
                          color: err ? V.loss : V.faint2,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {err}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div
              style={{
                marginTop: 14,
                background: V.card,
                border: `1px solid ${V.t08}`,
                borderRadius: 16,
                padding: "20px 22px",
              }}
            >
              <div style={sectionLabelStyle}>RATE LIMIT · CANLI</div>
              <div style={{ display: "grid", gap: 8, marginBottom: 22 }}>
                {crawler.rateLimits.length === 0 && emptyRow}
                {crawler.rateLimits.map((rl) => {
                  const short = rl.host.replace(".api.riotgames.com", "");
                  // Doluluk: en dolu pencere belirleyicidir (limiter da öyle bekletir)
                  const pct = Math.max(
                    0,
                    ...rl.buckets.map((b) => Math.round((b.used / Math.max(1, b.limit)) * 100)),
                  );
                  const hot = pct >= 90 || rl.retryInMs > 0;
                  return (
                    <div
                      key={rl.host}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "90px 1fr 52px minmax(150px,auto)",
                        gap: 12,
                        alignItems: "center",
                        padding: "8px 14px",
                        background: V.card,
                        border: `1px solid ${hot ? V.loss : V.t08}`,
                        borderRadius: 10,
                      }}
                    >
                      <span style={{ fontWeight: 800, fontSize: 12.5 }}>{short}</span>
                      <div
                        style={{
                          height: 7,
                          borderRadius: 999,
                          background: V.t08,
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            height: "100%",
                            borderRadius: 999,
                            background: pct >= 90 ? V.loss : pct >= 60 ? "#C99C4C" : V.win,
                            transition: "width .4s",
                          }}
                        />
                      </div>
                      <span
                        style={{
                          fontWeight: 800,
                          fontSize: 12.5,
                          textAlign: "right",
                          fontVariantNumeric: "tabular-nums",
                          color: pct >= 90 ? V.loss : V.ink,
                        }}
                      >
                        %{pct}
                      </span>
                      <span style={{ fontSize: 11, color: V.mut, fontVariantNumeric: "tabular-nums" }}>
                        {rl.buckets.map((b) => `${b.used}/${b.limit}·${b.perSec}s`).join("  ")}
                        {rl.waiters > 0 && (
                          <b style={{ color: V.loss }}> · bekleyen {rl.waiters}</b>
                        )}
                        {rl.retryInMs > 0 && (
                          <b style={{ color: V.loss }}> · 429 backoff {(rl.retryInMs / 1000).toFixed(1)}s</b>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={sectionLabelStyle}>{L.regLog}</div>
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column" }}>
                {crawler.regLog.length === 0 && emptyRow}
                {crawler.regLog.map((rl) => {
                  const id = `rl-${rl.puuid}`;
                  return (
                    <div
                      key={id}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "110px 64px 150px 1fr 30px",
                        gap: 10,
                        alignItems: "center",
                        padding: "7px 0",
                        borderBottom: `1px solid ${V.t05}`,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          color: V.mut,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {fmtClock(rl.ts)}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 800, fontFamily: MONO }}>
                        {rl.platform}
                      </span>
                      <span>{badgePill(`${rl.tier} ${rl.rank}`, tierBg(rl.tier))}</span>
                      <span style={{ fontSize: 12, color: V.sub, fontFamily: MONO }}>
                        {shortPuuid(rl.puuid)}
                      </span>
                      <span
                        onClick={() => copyText(rl.puuid, id)}
                        title={L.copyTip}
                        className="rlc-hover-accent"
                        style={{
                          cursor: "pointer",
                          fontSize: 12,
                          color: copied === id ? V.win : V.faint,
                          textAlign: "center",
                        }}
                      >
                        {copied === id ? "✓" : "⧉"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ==== ERRORS ==== */}
        {!loading && page === "errors" && errGroups && (
          <div>
            <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
              {[
                [1, L.d1],
                [7, L.d7],
                [30, L.d30],
              ].map(([d, label]) =>
                dayTab(
                  d as number,
                  errDays === d,
                  () => setErrDays(d as number),
                  label as string,
                ),
              )}
            </div>
            {errGroups.length === 0 ? (
              <div
                style={{
                  background: V.card,
                  border: `1px solid ${V.t08}`,
                  borderRadius: 16,
                  padding: 56,
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: 30 }}>🎉</div>
                <div
                  style={{ marginTop: 10, fontFamily: SERIF, fontSize: 19, fontWeight: 600 }}
                >
                  {L.errEmptyTitle}
                </div>
                <div style={{ marginTop: 6, fontSize: 13, color: V.mut }}>{L.errEmptySub}</div>
              </div>
            ) : (
              <div
                style={{
                  background: V.card,
                  border: `1px solid ${V.t08}`,
                  borderRadius: 16,
                  overflowX: "auto",
                }}
              >
                <div style={{ minWidth: 840 }}>
                  <div style={tableHeadStyle("86px 150px 1fr 70px 120px 120px 60px")}>
                    <span>{L.hSource}</span>
                    <span>{L.hKind}</span>
                    <span>{L.hMessage}</span>
                    <span style={{ textAlign: "right" }}>{L.hCount}</span>
                    <span>{L.hFirst}</span>
                    <span>{L.hLast}</span>
                    <span />
                  </div>
                  {[...errGroups]
                    .sort((a, b) => parseTs(b.lastSeen) - parseTs(a.lastSeen))
                    .map((g) => {
                      const recent = nowTs - parseTs(g.lastSeen) < HOUR;
                      const open = expErr === g.fingerprint;
                      const id = `eg-${g.fingerprint}`;
                      return (
                        <div key={g.fingerprint}>
                          <div
                            onClick={() => setExpErr(open ? null : g.fingerprint)}
                            className="rlc-hover-t04"
                            style={{
                              display: "grid",
                              gridTemplateColumns: "86px 150px 1fr 70px 120px 120px 60px",
                              gap: 10,
                              padding: "11px 20px",
                              alignItems: "center",
                              cursor: "pointer",
                              background: recent
                                ? "var(--rlc-err-row-bg)"
                                : "transparent",
                              borderBottom: `1px solid ${V.t05}`,
                            }}
                          >
                            <span>{badgePill(g.source, srcBg(g.source))}</span>
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: 800,
                                fontFamily: MONO,
                                color: recent ? V.loss : V.ink,
                              }}
                            >
                              {g.kind}
                            </span>
                            <span
                              style={{
                                fontSize: 12.5,
                                color: V.sub,
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                fontFamily: MONO,
                              }}
                            >
                              {g.message}
                            </span>
                            <span
                              style={{
                                textAlign: "right",
                                fontFamily: SERIF,
                                fontSize: 17,
                                fontWeight: 700,
                                color: recent ? V.loss : V.ink,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {fmtN(g.count24h)}
                              <span
                                style={{
                                  display: "block",
                                  fontSize: 10,
                                  fontWeight: 600,
                                  fontFamily: "inherit",
                                  color: g.count1h > 0 ? V.loss : V.mut,
                                }}
                              >
                                {g.count1h > 0 ? `1s: ${fmtN(g.count1h)}` : "dindi"}
                              </span>
                              <span
                                style={{
                                  display: "block",
                                  fontSize: 10,
                                  fontWeight: 500,
                                  color: V.mut,
                                }}
                              >
                                Σ {fmtN(g.count)}
                              </span>
                            </span>
                            <span
                              style={{
                                fontSize: 11.5,
                                color: V.mut,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {fmtAgo(nowTs - parseTs(g.firstSeen), L)}
                            </span>
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                color: recent ? V.loss : V.mut,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {fmtAgo(nowTs - parseTs(g.lastSeen), L)}
                            </span>
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                copyText(groupJson(g), id);
                              }}
                              title={L.errCopyTip}
                              className="rlc-hover-accent"
                              style={{
                                textAlign: "center",
                                fontSize: 12,
                                color: copied === id ? V.win : V.faint,
                                cursor: "pointer",
                              }}
                            >
                              {copied === id ? "✓" : "⧉"}
                            </span>
                          </div>
                          {open && (
                            <div
                              style={{
                                padding: "14px 20px 18px",
                                background: V.t03,
                                borderBottom: `1px solid ${V.t05}`,
                              }}
                            >
                              <div
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 800,
                                  letterSpacing: ".05em",
                                  textTransform: "uppercase",
                                  color: V.faint,
                                }}
                              >
                                lastMeta
                              </div>
                              <pre
                                style={{
                                  margin: "8px 0 0",
                                  padding: "13px 16px",
                                  borderRadius: 10,
                                  background: "var(--rlc-meta-bg)",
                                  color: "var(--rlc-meta-fg)",
                                  fontSize: 12,
                                  lineHeight: 1.6,
                                  overflowX: "auto",
                                  fontFamily: MONO,
                                }}
                              >
                                {prettyMeta(g.lastMeta)}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==== ADS ==== */}
        {!loading && page === "blog" && blogPosts && (
          <BlogSection
            posts={blogPosts}
            V={V}
            mono={MONO}
            onChanged={() => {
              setBlogPosts(null); // yeniden çekilsin (polling anında yakalar)
              void refresh();
            }}
          />
        )}

        {!loading && page === "ads" && slots && (
          <div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
              <div
                onClick={() => openAdForm(null)}
                className="hover-accent-dark"
                style={{
                  padding: "9px 18px",
                  borderRadius: 11,
                  background: "#BC5A3C",
                  color: "#FBF9F4",
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                + {L.adNew}
              </div>
            </div>
            {adFormOpen && (
              <div
                style={{
                  marginBottom: 14,
                  background: V.card,
                  border: "1px solid rgba(188,90,60,.35)",
                  borderRadius: 16,
                  padding: "20px 22px",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: ".05em",
                    textTransform: "uppercase",
                    color: "#A84F33",
                  }}
                >
                  {adEditKey ? L.adFormEdit : L.adFormNew}
                </div>
                <div
                  style={{
                    marginTop: 14,
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: 12,
                  }}
                >
                  <div>
                    {adFieldLabel("key")}
                    <input
                      value={adF.key}
                      onChange={(e) => setAdF({ ...adF, key: e.target.value })}
                      placeholder="home_top"
                      style={{ ...adInputStyle, fontFamily: MONO }}
                    />
                  </div>
                  <div>
                    {adFieldLabel(L.adName)}
                    <input
                      value={adF.name}
                      onChange={(e) => setAdF({ ...adF, name: e.target.value })}
                      style={adInputStyle}
                    />
                  </div>
                  <div>
                    {adFieldLabel(L.adKind)}
                    <div style={{ display: "flex", gap: 6 }}>
                      {["image", "html"].map((k) => (
                        <div
                          key={k}
                          onClick={() => setAdF({ ...adF, kind: k })}
                          style={{
                            flex: 1,
                            padding: 9,
                            borderRadius: 10,
                            textAlign: "center",
                            fontSize: 12.5,
                            fontWeight: 800,
                            cursor: "pointer",
                            background: adF.kind === k ? V.ink : V.card,
                            color: adF.kind === k ? V.bg : V.faint,
                            border: `1px solid ${V.t12}`,
                          }}
                        >
                          {k}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    {adFieldLabel("imageUrl")}
                    <input
                      value={adF.imageUrl}
                      onChange={(e) => setAdF({ ...adF, imageUrl: e.target.value })}
                      placeholder="https://…"
                      style={adInputStyle}
                    />
                  </div>
                  <div>
                    {adFieldLabel("linkUrl")}
                    <input
                      value={adF.linkUrl}
                      onChange={(e) => setAdF({ ...adF, linkUrl: e.target.value })}
                      placeholder="https://…"
                      style={adInputStyle}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      {adFieldLabel("startsAt")}
                      <input
                        value={adF.startsAt}
                        onChange={(e) => setAdF({ ...adF, startsAt: e.target.value })}
                        placeholder="2026-07-01"
                        style={{ ...adInputStyle, fontVariantNumeric: "tabular-nums" }}
                      />
                    </div>
                    <div style={{ flex: 1 }}>
                      {adFieldLabel("endsAt")}
                      <input
                        value={adF.endsAt}
                        onChange={(e) => setAdF({ ...adF, endsAt: e.target.value })}
                        placeholder="2026-08-01"
                        style={{ ...adInputStyle, fontVariantNumeric: "tabular-nums" }}
                      />
                    </div>
                  </div>
                </div>
                <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
                  <div
                    onClick={saveSlot}
                    className="hover-accent-dark"
                    style={{
                      padding: "9px 20px",
                      borderRadius: 10,
                      background: "#BC5A3C",
                      color: "#FBF9F4",
                      fontWeight: 800,
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    {L.adSave}
                  </div>
                  <div
                    onClick={() => {
                      setAdFormOpen(false);
                      setAdEditKey(null);
                    }}
                    className="rlc-hover-t04"
                    style={{
                      padding: "9px 20px",
                      borderRadius: 10,
                      border: `1px solid ${V.t12}`,
                      color: V.sub,
                      fontWeight: 800,
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    {L.adCancel}
                  </div>
                </div>
              </div>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(270px,1fr))",
                gap: 14,
              }}
            >
              {slots.map((ad) => {
                const confirming = adConfirm === ad.key;
                return (
                  <div
                    key={ad.key}
                    style={{
                      background: V.card,
                      border: `1px solid ${V.t08}`,
                      borderRadius: 16,
                      padding: "18px 20px",
                      opacity: ad.enabled ? 1 : 0.55,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {ad.name}
                        </div>
                        <div style={{ fontSize: 11, color: V.faint, fontFamily: MONO }}>
                          {ad.key}
                        </div>
                      </div>
                      <div
                        onClick={() => toggleSlot(ad)}
                        title={ad.enabled ? L.adOn : L.adOff}
                        style={{
                          width: 38,
                          height: 22,
                          borderRadius: 999,
                          background: ad.enabled ? V.win : V.t12,
                          position: "relative",
                          cursor: "pointer",
                          flex: "none",
                          transition: "background .2s",
                        }}
                      >
                        <div
                          style={{
                            position: "absolute",
                            top: 2,
                            left: ad.enabled ? 18 : 2,
                            width: 18,
                            height: 18,
                            borderRadius: "50%",
                            background: "#FBF9F4",
                            transition: "left .2s",
                            boxShadow: "0 1px 3px rgba(0,0,0,.2)",
                          }}
                        />
                      </div>
                    </div>
                    <div
                      style={{
                        marginTop: 12,
                        height: 86,
                        borderRadius: 10,
                        background:
                          ad.kind === "html"
                            ? V.t04
                            : ad.imageUrl
                              ? "var(--rlc-img-preview-bg)"
                              : V.t03,
                        border: `1px dashed ${V.t12}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 11,
                        fontWeight: 800,
                        color: V.faint,
                        overflow: "hidden",
                      }}
                    >
                      {ad.kind === "html"
                        ? `</> ${L.adPrevHtml}`
                        : ad.imageUrl
                          ? `🖼 ${L.adPrevImage}`
                          : L.adPrevNone}
                    </div>
                    <div
                      style={{
                        marginTop: 12,
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        fontSize: 11.5,
                        color: V.mut,
                      }}
                    >
                      <div style={{ display: "flex", gap: 6 }}>
                        <span style={{ fontWeight: 800, color: V.faint, width: 52 }}>kind</span>
                        <span style={{ fontFamily: MONO }}>{ad.kind}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <span style={{ fontWeight: 800, color: V.faint, width: 52 }}>link</span>
                        <span
                          style={{
                            fontFamily: MONO,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {ad.linkUrl || "—"}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <span style={{ fontWeight: 800, color: V.faint, width: 52 }}>
                          {L.adRange}
                        </span>
                        <span style={{ fontVariantNumeric: "tabular-nums" }}>
                          {(ad.startsAt ? ad.startsAt.slice(0, 10) : "—") +
                            " → " +
                            (ad.endsAt ? ad.endsAt.slice(0, 10) : "—")}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <span style={{ fontWeight: 800, color: V.faint, width: 52 }}>
                          {L.adUpd}
                        </span>
                        <span style={{ fontVariantNumeric: "tabular-nums" }}>
                          {fmtDateTime(ad.updatedAt)}
                        </span>
                      </div>
                    </div>
                    <div style={{ marginTop: 14, display: "flex", gap: 8 }}>
                      <div
                        onClick={() => openAdForm(ad)}
                        className="rlc-hover-t04"
                        style={{
                          flex: 1,
                          padding: 7,
                          borderRadius: 9,
                          textAlign: "center",
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: "pointer",
                          border: `1px solid ${V.t12}`,
                          color: V.sub,
                        }}
                      >
                        {L.adEdit}
                      </div>
                      {confirming ? (
                        <>
                          <div
                            onClick={() => deleteSlot(ad.key)}
                            style={{
                              flex: 1,
                              padding: 7,
                              borderRadius: 9,
                              textAlign: "center",
                              fontSize: 12,
                              fontWeight: 800,
                              cursor: "pointer",
                              background: V.loss,
                              color: "#FBF9F4",
                            }}
                          >
                            {L.adDelYes}
                          </div>
                          <div
                            onClick={() => setAdConfirm(null)}
                            style={{
                              padding: "7px 10px",
                              borderRadius: 9,
                              textAlign: "center",
                              fontSize: 12,
                              fontWeight: 800,
                              cursor: "pointer",
                              border: `1px solid ${V.t12}`,
                              color: V.sub,
                            }}
                          >
                            ✕
                          </div>
                        </>
                      ) : (
                        <div
                          onClick={() => setAdConfirm(ad.key)}
                          className="rlc-hover-loss-border"
                          style={{
                            flex: 1,
                            padding: 7,
                            borderRadius: 9,
                            textAlign: "center",
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: "pointer",
                            border: `1px solid ${V.t12}`,
                            color: V.loss,
                          }}
                        >
                          {L.adDel}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==== PLAYERS ==== */}
        {!loading && page === "players" && playersList && (
          <div>
            <div
              style={{
                background: V.card,
                border: `1px solid ${V.t08}`,
                borderRadius: 16,
                padding: "18px 22px",
                marginBottom: 14,
              }}
            >
              <div style={sectionLabelStyle}>{L.plManual}</div>
              <div
                style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center" }}
              >
                <input
                  value={plF.name}
                  onChange={(e) => setPlF({ ...plF, name: e.target.value })}
                  placeholder="gameName"
                  style={{
                    flex: 2,
                    padding: "10px 13px",
                    borderRadius: 10,
                    border: `1px solid ${V.t12}`,
                    background: V.bg,
                    fontSize: 13,
                    outline: "none",
                    color: V.ink,
                  }}
                />
                <input
                  value={plF.tag}
                  onChange={(e) => setPlF({ ...plF, tag: e.target.value })}
                  placeholder="tagLine"
                  style={{
                    flex: 1,
                    padding: "10px 13px",
                    borderRadius: 10,
                    border: `1px solid ${V.t12}`,
                    background: V.bg,
                    fontSize: 13,
                    outline: "none",
                    color: V.ink,
                  }}
                />
                <select
                  value={plF.region}
                  onChange={(e) => setPlF({ ...plF, region: e.target.value })}
                  style={{
                    flex: 1,
                    padding: "10px 13px",
                    borderRadius: 10,
                    border: `1px solid ${V.t12}`,
                    background: V.bg,
                    fontSize: 13,
                    outline: "none",
                    color: V.ink,
                    fontWeight: 700,
                  }}
                >
                  <option value="tr1">TR</option>
                  <option value="euw1">EUW</option>
                  <option value="eun1">EUNE</option>
                  <option value="na1">NA</option>
                  <option value="kr">KR</option>
                </select>
                <div
                  onClick={onTrigger}
                  className="hover-accent-dark"
                  style={{
                    padding: "10px 20px",
                    borderRadius: 10,
                    background: "#BC5A3C",
                    color: "#FBF9F4",
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  {plTrig === "busy"
                    ? L.plTrigBusy
                    : plTrig === "done"
                      ? L.plTrigDone
                      : L.plTrigger}
                </div>
              </div>
            </div>
            <div
              style={{
                background: V.card,
                border: `1px solid ${V.t08}`,
                borderRadius: 16,
                overflowX: "auto",
              }}
            >
              <div style={{ minWidth: 800 }}>
                <div style={tableHeadStyle("44px 1.4fr 70px 150px 70px 120px 130px")}>
                  <span />
                  <span>{L.hPlayer}</span>
                  <span>{L.hRegion}</span>
                  <span>{L.hRank}</span>
                  <span style={{ textAlign: "right" }}>{L.hLevel}</span>
                  <span>{L.hUpdated}</span>
                  <span />
                </div>
                {playersList.length === 0 && emptyRow}
                {playersList.map((pw) => {
                  const entry =
                    pw.leagueEntries.find((e) => e.queueType === "RANKED_SOLO_5x5") ??
                    pw.leagueEntries[0];
                  const busy = plBusy[pw.puuid] ?? "idle";
                  return (
                    <div
                      key={pw.puuid}
                      className="rlc-hover-t03"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "44px 1.4fr 70px 150px 70px 120px 130px",
                        gap: 10,
                        padding: "9px 20px",
                        alignItems: "center",
                        borderBottom: `1px solid ${V.t05}`,
                      }}
                    >
                      <div
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: "50%",
                          background: `#8B8578 url('${profileIcon(pw.profileIconId)}') center/cover no-repeat`,
                          overflow: "hidden",
                        }}
                      />
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {pw.gameName}
                        <span style={{ color: V.faint, fontWeight: 600 }}> #{pw.tagLine}</span>
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 800,
                          fontFamily: MONO,
                          color: V.mut,
                        }}
                      >
                        {pw.region}
                      </span>
                      <span>
                        {entry ? (
                          badgePill(`${entry.tier} ${entry.rank}`, tierBg(entry.tier))
                        ) : (
                          <span style={{ fontSize: 12, color: V.faint }}>—</span>
                        )}
                      </span>
                      <span
                        style={{
                          textAlign: "right",
                          fontSize: 12.5,
                          fontVariantNumeric: "tabular-nums",
                          color: V.mut,
                        }}
                      >
                        {pw.summonerLevel}
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          color: V.mut,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {fmtAgo(nowTs - parseTs(pw.updatedAt), L)}
                      </span>
                      <div
                        onClick={() => onRowTrigger(pw)}
                        className="rlc-hover-bc18"
                        style={{
                          padding: "6px 10px",
                          borderRadius: 8,
                          textAlign: "center",
                          fontSize: 11.5,
                          fontWeight: 800,
                          cursor: busy === "idle" ? "pointer" : "default",
                          border: `1px solid ${V.t12}`,
                          color: busy === "done" ? V.win : V.sub,
                          background: busy === "done" ? "var(--rlc-done-bg)" : "transparent",
                        }}
                      >
                        {busy === "busy" ? L.rowBusy : busy === "done" ? L.rowDone : L.rowTrigger}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
