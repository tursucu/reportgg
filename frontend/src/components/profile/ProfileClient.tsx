"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  op,
  type LeagueEntry,
  type Match,
  type Participant,
  type PlayerResult,
  type Summoner,
} from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { riotIdFromSlug } from "@/lib/riotid";
import { regionByPlatform } from "@/lib/regions";
import { addRecent } from "@/lib/history";
import {
  championIcon,
  nameColor,
  profileIcon,
  rankCrest,
  tierLabel,
  timeAgo,
} from "@/lib/ddragon";
import MatchCard from "@/components/profile/MatchCard";
import InsightCards from "@/components/profile/InsightCards";
import FingerprintCard from "@/components/profile/FingerprintCard";
import LpGainsTab from "@/components/profile/LpGainsTab";
import ChampionsTab from "@/components/profile/ChampionsTab";
import EmptyState from "@/components/EmptyState";




// v2 player kökü: profil + ilk maç sayfası (görünen 10 + önizleme tamponu) tek istekte



const PAGE_SIZE = 10;

type MatchList = { items: Match[]; hasNext: boolean };
const EMPTY_LIST: MatchList = { items: [], hasNext: false };

/** Sorgulanan oyuncunun katılımcısı — v2 subject varsa onu kullan. */
function meIn(m: Match, puuid: string): Participant | undefined {
  return m.subject ?? m.participants.find((p) => p.puuid === puuid);
}

type UpdState = "idle" | "busy" | "done" | "cooldown";
type Tab = "overview" | "champions" | "lp" | "live";

export default function ProfileClient({
  region: platform,
  slug,
  initial,
}: {
  region: string;
  slug: string;
  initial: PlayerResult | null;
}) {
  const { L, lang } = usePrefs();

  const riotId = riotIdFromSlug(slug);
  const [summoner, setSummoner] = useState<Summoner | null>(initial?.player?.profile ?? null);
  const [ladderRank, setLadderRank] = useState<{ position: number; total: number } | null>(initial?.player?.ladderRank ?? null);
  const [all, setAll] = useState<MatchList>(initial?.player?.matches ?? EMPTY_LIST);
  // Kuyruk filtresi aktifken sunucudan queueId ile çekilen ayrı liste;
  // null = filtre yok, ana liste (all) gösterilir.
  const [filtered, setFiltered] = useState<MatchList | null>(null);
  const [filterBusy, setFilterBusy] = useState(false);
  const [loading, setLoading] = useState(initial === null);
  const [notFound, setNotFound] = useState(!!(initial && (initial.error || !initial.player?.profile)));
  const [tab, setTab] = useState<Tab>("overview");
  const [queueFilter, setQueueFilter] = useState<number | null>(null);
  const queueRef = useRef<number | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const [upd, setUpd] = useState<UpdState>("idle");
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const fetchPage = useCallback(
    async (queueId: number | null, skip: number, top: number): Promise<MatchList> => {
      if (!riotId) return EMPTY_LIST;
      const data = await op<{ player: PlayerResult }>("matchPage", {
        g: riotId.name,
        t: riotId.tag,
        r: platform,
        q: queueId,
        skip,
        top,
      });
      const page = data.player.player?.matches;
      return { items: page?.items ?? [], hasNext: page?.hasNext ?? false };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [platform, riotId?.name, riotId?.tag],
  );

  // Son aramalar listesi: profil nereden gelirse gelsin bir kez kaydet.
  useEffect(() => {
    if (summoner) {
      addRecent({ name: summoner.gameName, tag: summoner.tagLine, platform });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summoner?.puuid]);

  // İlk yük normalde SUNUCUDAN gelir (SSR/SEO). Bu effect yalnızca sunucu
  // fetch'i başarısız olduysa (initial null) istemci tarafında telafi eder.
  useEffect(() => {
    if (!riotId || initial !== null) return;
    let alive = true;
    (async () => {
      try {
        const data = await op<{ player: PlayerResult }>("playerBootstrap", {
          g: riotId.name,
          t: riotId.tag,
          r: platform,
          top: PAGE_SIZE * 2,
        });
        if (!alive) return;
        const p = data.player.player;
        if (data.player.error || !p?.profile) {
          setNotFound(true);
        } else {
          setSummoner(p.profile);
          setLadderRank(p.ladderRank ?? null);
          setAll(p.matches ?? EMPTY_LIST);
          addRecent({
            name: p.profile.gameName,
            tag: p.profile.tagLine,
            platform,
          });
        }
      } catch {
        if (alive) setNotFound(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      timers.current.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, slug]);

  // Update sonrası maç listelerinin başını tazele (yüklenmiş derinliği koruyarak)
  const refreshMatches = useCallback(async () => {
    const top = Math.max(PAGE_SIZE * 2, all.items.length);
    const q = queueFilter;
    const [head, filteredHead] = await Promise.all([
      fetchPage(null, 0, top),
      q !== null ? fetchPage(q, 0, top) : Promise.resolve(null),
    ]);
    setAll(head);
    if (q !== null && queueRef.current === q) setFiltered(filteredHead);
  }, [all.items.length, queueFilter, fetchPage]);

  const selectQueue = (q: number | null) => {
    setQueueFilter(q);
    queueRef.current = q;
    setVisible(PAGE_SIZE);
    if (q === null) {
      setFiltered(null);
      setFilterBusy(false);
      return;
    }
    setFilterBusy(true);
    fetchPage(q, 0, PAGE_SIZE * 2)
      .then((page) => {
        if (queueRef.current === q) setFiltered(page);
      })
      .catch(() => {
        if (queueRef.current === q) setFiltered(EMPTY_LIST);
      })
      .finally(() => {
        if (queueRef.current === q) setFilterBusy(false);
      });
  };

  // Tampondaki sonraki sayfayı arka planda indirir (tıklamayı beklemeden).
  // prefetchingRef: hover + tıklama aynı sayfayı iki kez istemesin.
  const prefetchingRef = useRef(false);
  const prefetchNext = useCallback(
    (aheadOf: number) => {
      const list = filtered ?? all;
      const q = queueFilter;
      if (!list.hasNext || prefetchingRef.current) return;
      if (list.items.length - aheadOf >= PAGE_SIZE) return; // tampon zaten dolu
      prefetchingRef.current = true;
      fetchPage(q, list.items.length, PAGE_SIZE)
        .then((page) => {
          const merge = (prev: MatchList): MatchList => {
            const seen = new Set(prev.items.map((m) => m.matchId));
            return {
              items: [...prev.items, ...page.items.filter((m) => !seen.has(m.matchId))],
              hasNext: page.hasNext,
            };
          };
          if (q === null) setAll(merge);
          else if (queueRef.current === q) setFiltered((p) => (p ? merge(p) : p));
        })
        .catch(() => {})
        .finally(() => {
          prefetchingRef.current = false;
        });
    },
    [filtered, all, queueFilter, fetchPage],
  );

  // Bir sayfa göster + tampon bir sayfa önden getir (önizleme noktaları için).
  // Kullanıcı butonun ÜZERİNE geldiğinde indirme zaten başlamış olur
  // (onMouseEnter → prefetchNext), tıklama anında veri çoğunlukla hazırdır.
  const onLoadMore = () => {
    const newVisible = visible + PAGE_SIZE;
    setVisible(newVisible);
    prefetchNext(newVisible);
  };

  // Update button state machine: idle → busy → done(2s) → cooldown(60s) → idle
  const onUpdate = async () => {
    if (upd !== "idle" || !riotId) return;
    setUpd("busy");
    try {
      const data = await op<{ updateSummoner: Summoner | null }>("updateSummoner", {
        g: riotId.name,
        t: riotId.tag,
        r: platform,
      });
      if (data.updateSummoner) setSummoner(data.updateSummoner);
      // Give the backend worker a moment, then refresh matches (twice).
      [4000, 10000].forEach((ms) =>
        timers.current.push(
          setTimeout(() => {
            refreshMatches().catch(() => {});
          }, ms),
        ),
      );
      setUpd("done");
      timers.current.push(
        setTimeout(() => {
          setUpd("cooldown");
          setCooldownLeft(60);
          const tick = setInterval(() => {
            setCooldownLeft((s) => {
              if (s <= 1) {
                clearInterval(tick);
                setUpd("idle");
                return 0;
              }
              return s - 1;
            });
          }, 1000);
        }, 2000),
      );
    } catch {
      setUpd("idle");
    }
  };

  if (!riotId)
    return (
      <main style={{ maxWidth: 1120, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
        <EmptyState emoji="🔍" title={L.notFoundTitle} body={L.notFoundBody} dashed />
      </main>
    );

  if (loading)
    return (
      <main
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          padding: "120px 24px",
          width: "100%",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            width: 26,
            height: 26,
            borderRadius: "50%",
            border: "3px solid var(--t08)",
            borderTopColor: "#BC5A3C",
            animation: "rlspin .7s linear infinite",
          }}
        />
      </main>
    );

  if (notFound || !summoner)
    return (
      <main style={{ maxWidth: 1120, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
        <EmptyState emoji="🔍" title={L.notFoundTitle} body={L.notFoundBody} dashed />
      </main>
    );

  const solo = summoner.leagueEntries.find((e) => e.queueType === "RANKED_SOLO_5x5");
  const flex = summoner.leagueEntries.find((e) => e.queueType === "RANKED_FLEX_SR");
  const region = regionByPlatform(platform);

  // Update button visuals per state
  const updStyles: Record<UpdState, { bg: string; fg: string; cursor: string }> = {
    idle: { bg: "#BC5A3C", fg: "#FBF9F4", cursor: "pointer" },
    busy: { bg: "#A84F33", fg: "#FBF9F4", cursor: "default" },
    done: { bg: "var(--win)", fg: "#FBF9F4", cursor: "default" },
    cooldown: { bg: "var(--t07)", fg: "var(--faint)", cursor: "not-allowed" },
  };
  const updLabel =
    upd === "busy"
      ? L.updating
      : upd === "done"
        ? L.updated
        : upd === "cooldown"
          ? `${L.update} · 0:${String(cooldownLeft).padStart(2, "0")}`
          : L.update;

  const list = filtered ?? all;
  const queueIds = [...new Set(all.items.map((m) => m.queueId))];

  const shownMatches = list.items.slice(0, visible);
  const nextBatch = list.items.slice(visible, visible + PAGE_SIZE);
  const nextWins = nextBatch.filter((m) => meIn(m, summoner.puuid)?.win).length;

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: L.profOverview },
    { id: "champions", label: L.profChampions },
    { id: "lp", label: L.profLp },
    // Live Game sekmesi lansmanda GİZLİ: liveGame sorgusu hazır ama UI
    // Spectator verisine bağlanmadı (backlog #8) — bağlanınca satırı aç.
    // { id: "live", label: L.liveGame },
  ];

  return (
    <main
      style={{
        maxWidth: 1120,
        margin: "0 auto",
        padding: "34px 24px 80px",
        width: "100%",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: 22,
            background: `#8A6B8F url('${profileIcon(summoner.profileIconId)}') center/cover`,
            boxShadow: "0 3px 12px var(--t10)",
            flex: "none",
          }}
        />
        <div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <h1
              style={{
                fontFamily: "var(--font-lora), serif",
                fontSize: 27,
                fontWeight: 600,
                letterSpacing: "-.01em",
                margin: 0,
              }}
            >
              {summoner.gameName}
            </h1>
            <span style={{ fontSize: 15, color: "var(--faint)", fontWeight: 600 }}>
              #{summoner.tagLine}
            </span>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: "3px 9px",
                borderRadius: 999,
                background: "var(--t07)",
                color: "var(--sub)",
              }}
            >
              Level {summoner.summonerLevel}
            </span>
          </div>
          <div style={{ marginTop: 5, fontSize: 13, color: "var(--faint)" }}>
            {region?.label ?? platform}
            {ladderRank &&
              (() => {
                const pct = (ladderRank.position / Math.max(1, ladderRank.total)) * 100;
                const pctTxt =
                  pct < 0.1 ? pct.toFixed(2) : pct < 10 ? pct.toFixed(1) : String(Math.round(pct));
                const pos = ladderRank.position.toLocaleString(lang === "tr" ? "tr-TR" : "en-US");
                return lang === "tr"
                  ? ` · Sıralama ${pos} · ilk %${pctTxt}`
                  : ` · Ladder rank ${pos} · top ${pctTxt}%`;
              })()}
            {" · "}
            {lang === "tr" ? "Son güncelleme" : "Last updated"}{" "}
            {timeAgo(Date.parse(summoner.updatedAt), lang)}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 10 }}>
          <div
            onClick={onUpdate}
            title={upd === "cooldown" ? L.cooldownTip : undefined}
            className={upd === "idle" ? "hover-brightness" : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 20px",
              borderRadius: 12,
              background: updStyles[upd].bg,
              color: updStyles[upd].fg,
              fontWeight: 700,
              fontSize: 14,
              cursor: updStyles[upd].cursor,
              transition: "background .25s",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {upd === "busy" && (
              <div
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: "50%",
                  border: "2px solid rgba(251,249,244,.35)",
                  borderTopColor: "#FBF9F4",
                  animation: "rlspin .7s linear infinite",
                }}
              />
            )}
            {updLabel}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div
        style={{
          marginTop: 22,
          display: "flex",
          gap: 2,
          borderBottom: "1px solid var(--t08)",
        }}
      >
        {tabs.map((t) => (
          <div
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              padding: "9px 16px 11px",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
              color: tab === t.id ? "var(--ink)" : "var(--faint)",
              borderBottom: `2px solid ${tab === t.id ? "#BC5A3C" : "transparent"}`,
              marginBottom: -1,
            }}
          >
            {t.label}
          </div>
        ))}
      </div>

      {/* Live tab: empty state (Spectator wiring comes with the live screen) */}
      {tab === "live" && (
        <div style={{ marginTop: 20 }}>
          <EmptyState
            emoji="🌙"
            title={L.liveOffTitle}
            body={L.liveOffBody.replace("{name}", summoner.gameName)}
            dashed
          />
        </div>
      )}

      {/* Champions tab: sezonluk kariyer, player_champion_stats agregatından */}
      {tab === "champions" && riotId && (
        <ChampionsTab name={riotId.name} tag={riotId.tag} platform={platform} L={L} lang={lang} />
      )}

      {/* LP Gains tab */}
      {tab === "lp" && riotId && (
        <LpGainsTab name={riotId.name} tag={riotId.tag} platform={platform} L={L} lang={lang} />
      )}

      {/* Overview */}
      {tab === "overview" && (
        <div
          style={{
            marginTop: 20,
            display: "flex",
            gap: 18,
            alignItems: "flex-start",
            flexWrap: "wrap",
          }}
        >
          {/* Sidebar */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 16,
              flex: "0 0 300px",
              minWidth: 250,
            }}
          >
            <RankedCard solo={solo} flex={flex} L={L} />
            {riotId && (
              <InsightCards
                name={riotId.name}
                tag={riotId.tag}
                platform={platform}
                L={L}
                lang={lang}
              />
            )}
            {riotId && (
              <FingerprintCard name={riotId.name} tag={riotId.tag} platform={platform} L={L} lang={lang} />
            )}
            <WeekCard matches={all.items} puuid={summoner.puuid} L={L} lang={lang} />
            <PoolCard matches={all.items} puuid={summoner.puuid} L={L} />
          </div>

          {/* Main column */}
          <div style={{ flex: "1 1 0", minWidth: 300 }}>
            <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
              <QueuePill
                label={L.qAll}
                active={queueFilter === null}
                onClick={() => selectQueue(null)}
              />
              {queueIds.map((q) => (
                <QueuePill
                  key={q}
                  label={queueNameLocal(q, lang)}
                  active={queueFilter === q}
                  onClick={() => selectQueue(q)}
                />
              ))}
              <div
                style={{
                  marginLeft: "auto",
                  fontSize: 12.5,
                  color: "var(--faint)",
                  alignSelf: "center",
                }}
              >
                {list.items.length}
                {list.hasNext ? "+" : ""} {L.matches}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filterBusy ? (
                <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: "50%",
                      border: "3px solid var(--t08)",
                      borderTopColor: "#BC5A3C",
                      animation: "rlspin .7s linear infinite",
                    }}
                  />
                </div>
              ) : (
                <>
                  {shownMatches.map((m) => (
                    <MatchCard
                      key={m.matchId}
                      match={m}
                      puuid={summoner.puuid}
                      platform={platform}
                    />
                  ))}
                  {list.items.length === 0 && (
                    <EmptyState emoji="🍃" title={L.noMatchesTitle} body={L.noMatchesBody} />
                  )}
                </>
              )}
            </div>

            {/* Load earlier games (dashed card with W/L dot preview) */}
            {!filterBusy && (nextBatch.length > 0 || list.hasNext) && (
              <div
                onClick={onLoadMore}
                onMouseEnter={() => prefetchNext(visible + PAGE_SIZE)}
                className="load-more"
                style={{
                  marginTop: 12,
                  border: "1.5px dashed var(--t22)",
                  borderRadius: 16,
                  padding: "16px 20px",
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  cursor: "pointer",
                  background: "transparent",
                  transition: "all .15s",
                }}
              >
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    background: "var(--t06)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 16,
                    color: "var(--mut)",
                    flex: "none",
                  }}
                >
                  ↓
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "var(--ink)" }}>
                    {L.loadTitle.replace(
                      "{n}",
                      String(nextBatch.length > 0 ? nextBatch.length : PAGE_SIZE),
                    )}
                  </div>
                  {nextBatch.length > 0 && (
                    <div style={{ marginTop: 2, fontSize: 12, color: "var(--faint)" }}>
                      {L.loadSub
                        .replace("{w}", String(nextWins))
                        .replace("{l}", String(nextBatch.length - nextWins))}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 4, alignItems: "center", flex: "none" }}>
                  {nextBatch.slice(0, 8).map((m) => {
                    const win = meIn(m, summoner.puuid)?.win;
                    return (
                      <div
                        key={m.matchId}
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          background: win ? "#7FA98E" : "#CC9285",
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* All caught up */}
            {!filterBusy && nextBatch.length === 0 && !list.hasNext && shownMatches.length > 0 && (
              <div
                style={{
                  marginTop: 16,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 8,
                  padding: "18px 0 4px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                  <div style={{ flex: 1, height: 1, background: "var(--t10)" }} />
                  <span style={{ fontSize: 12, color: "var(--faint)", fontWeight: 600 }}>
                    {L.caughtUp}
                  </span>
                  <div style={{ flex: 1, height: 1, background: "var(--t10)" }} />
                </div>
                <div
                  onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                  className="hover-accent-pill"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: "#BC5A3C",
                    cursor: "pointer",
                    padding: "6px 14px",
                    borderRadius: 999,
                  }}
                >
                  ↑ {L.backToTop}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

// --- helpers & sub-cards ---

import { queueName as queueNameLocal } from "@/lib/ddragon";
import type { Strings } from "@/lib/i18n";

function QueuePill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      style={{
        padding: "7px 14px",
        borderRadius: 999,
        fontSize: 13,
        fontWeight: 700,
        cursor: "pointer",
        background: active ? "var(--ink)" : "var(--card)",
        color: active ? "var(--bg)" : "var(--sub)",
        border: `1px solid ${active ? "var(--ink)" : "var(--t12)"}`,
      }}
    >
      {label}
    </div>
  );
}

function RankedCard({
  solo,
  flex,
  L,
}: {
  solo?: LeagueEntry;
  flex?: LeagueEntry;
  L: Strings;
}) {
  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--t08)",
        borderRadius: 16,
        padding: 20,
      }}
    >
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: ".06em",
          color: "var(--faint)",
          textTransform: "uppercase",
        }}
      >
        {L.rankedSolo}
      </div>
      {!solo ? (
        <div
          style={{
            marginTop: 14,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            padding: "14px 8px 8px",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              background: "var(--t05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 19,
            }}
          >
            🌱
          </div>
          <div
            style={{
              marginTop: 11,
              fontFamily: "var(--font-lora), serif",
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            {L.noRankTitle}
          </div>
          <div
            style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.55, color: "var(--mut)" }}
          >
            {L.noRankBody}
          </div>
        </div>
      ) : (
        <>
          <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                background:
                  "radial-gradient(circle at 35% 30%, rgba(127,169,142,.22), rgba(78,122,98,.14))",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flex: "none",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={rankCrest(solo.tier)}
                alt={solo.tier}
                style={{ width: 56, height: 56, display: "block", transform: "scale(1.5)" }}
              />
            </div>
            <div>
              <div
                style={{
                  fontFamily: "var(--font-lora), serif",
                  fontWeight: 600,
                  fontSize: 19,
                }}
              >
                {tierLabel(solo.tier, solo.rank)}
              </div>
              <div style={{ fontSize: 13, color: "var(--mut)", marginTop: 2 }}>
                {solo.leaguePoints} LP · {solo.wins}W {solo.losses}L
              </div>
            </div>
            <div style={{ marginLeft: "auto", textAlign: "right" }}>
              <div style={{ fontWeight: 700, fontSize: 17, color: "var(--win)" }}>
                {((solo.wins / Math.max(1, solo.wins + solo.losses)) * 100).toFixed(1)}%
              </div>
              <div style={{ fontSize: 11.5, color: "var(--faint)" }}>{L.winrate}</div>
            </div>
          </div>
          <div
            style={{
              marginTop: 14,
              height: 7,
              borderRadius: 999,
              background: "var(--t08)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${(solo.wins / Math.max(1, solo.wins + solo.losses)) * 100}%`,
                height: "100%",
                background: "var(--win)",
                borderRadius: 999,
              }}
            />
          </div>
          {flex && (
            <div
              style={{
                marginTop: 16,
                paddingTop: 14,
                borderTop: "1px dashed var(--t10)",
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                color: "var(--mut)",
              }}
            >
              <span>{L.rankedFlex}</span>
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  fontWeight: 700,
                  color: "var(--sub)",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={rankCrest(flex.tier)}
                  alt={flex.tier}
                  style={{ width: 20, height: 20, display: "block", transform: "scale(1.6)" }}
                />
                {tierLabel(flex.tier, flex.rank)} · {flex.wins}W {flex.losses}L
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function WeekCard({
  matches,
  puuid,
  L,
  lang,
}: {
  matches: Match[];
  puuid: string;
  L: Strings;
  lang: string;
}) {
  const DAY = 86400000;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const weekStart = todayStart.getTime() - 6 * DAY; // bugün dahil son 7 gün
  const prevStart = weekStart - 7 * DAY;

  const rows = matches
    .map((m) => {
      const me = meIn(m, puuid);
      if (!me) return null;
      return {
        ts: m.gameEndTs,
        win: me.win,
        k: me.kills,
        d: me.deaths,
        a: me.assists,
        vis: me.visionScore,
        cspm: me.cspm ?? me.cs / Math.max(1, m.gameDurationSec / 60),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const week = rows.filter((r) => r.ts >= weekStart);
  const prev = rows.filter((r) => r.ts >= prevStart && r.ts < weekStart);

  // Günlük ortalama CS/dk barları (en eski solda, bugün sağda)
  const days: { label: string; val: number | null }[] = [];
  for (let i = 6; i >= 0; i--) {
    const start = todayStart.getTime() - i * DAY;
    const games = week.filter((r) => r.ts >= start && r.ts < start + DAY);
    days.push({
      label: new Date(start).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US", {
        weekday: "narrow",
      }),
      val: games.length
        ? games.reduce((s, r) => s + r.cspm, 0) / games.length
        : null,
    });
  }
  const present = days.filter((d) => d.val !== null).map((d) => d.val as number);
  const lo = Math.min(...present);
  const hi = Math.max(...present);
  const barH = (v: number) =>
    hi === lo ? 72 : Math.round(24 + ((v - lo) / (hi - lo)) * 72);

  const agg = (rs: typeof rows) => ({
    cs: rs.reduce((s, r) => s + r.cspm, 0) / Math.max(1, rs.length),
    wr: (rs.filter((r) => r.win).length / Math.max(1, rs.length)) * 100,
    kda:
      rs.reduce((s, r) => s + r.k + r.a, 0) /
      Math.max(1, rs.reduce((s, r) => s + r.d, 0)),
    vis: rs.reduce((s, r) => s + r.vis, 0) / Math.max(1, rs.length),
  });
  const cur = agg(week);
  const before = prev.length > 0 ? agg(prev) : null;

  const fmtDelta = (d: number, digits: number, suffix = "") =>
    `${d >= 0 ? "+" : "-"}${Math.abs(d).toFixed(digits)}${suffix}`;
  const stats = [
    {
      label: L.wsCs,
      val: cur.cs.toFixed(1),
      delta: before ? fmtDelta(cur.cs - before.cs, 1) : "",
      up: !before || cur.cs >= before.cs,
    },
    {
      label: L.wsWr,
      val: `${Math.round(cur.wr)}%`,
      delta: before ? fmtDelta(cur.wr - before.wr, 0, "%") : "",
      up: !before || cur.wr >= before.wr,
    },
    {
      label: L.wsKda,
      val: cur.kda.toFixed(1),
      delta: before ? fmtDelta(cur.kda - before.kda, 1) : "",
      up: !before || cur.kda >= before.kda,
    },
    {
      label: L.wsVis,
      val: String(Math.round(cur.vis)),
      delta: before ? fmtDelta(cur.vis - before.vis, 0) : "",
      up: !before || cur.vis >= before.vis,
    },
  ];
  const improving = before !== null && cur.cs > before.cs;

  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--t08)",
        borderRadius: 16,
        padding: 20,
      }}
    >
      <div
        style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}
      >
        <div
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: ".06em",
            color: "var(--faint)",
            textTransform: "uppercase",
          }}
        >
          {L.thisWeek}
        </div>
        {week.length > 0 && improving && (
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--win)" }}>
            {L.improving}
          </div>
        )}
      </div>
      {week.length === 0 ? (
        <div
          style={{
            marginTop: 14,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            padding: "14px 8px 8px",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              background: "var(--t05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 19,
            }}
          >
            🪶
          </div>
          <div
            style={{
              marginTop: 11,
              fontFamily: "var(--font-lora), serif",
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            {L.noWeekTitle}
          </div>
          <div
            style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.55, color: "var(--mut)" }}
          >
            {L.noWeekBody}
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              marginTop: 14,
              display: "flex",
              alignItems: "flex-end",
              gap: 6,
              height: 64,
            }}
          >
            {days.map((d, i) => (
              <div
                key={i}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 5,
                  height: "100%",
                  justifyContent: "flex-end",
                }}
              >
                <div
                  style={{
                    width: "100%",
                    height: `${d.val === null ? 4 : barH(d.val)}%`,
                    borderRadius: "6px 6px 3px 3px",
                    background:
                      d.val === null
                        ? "var(--t08)"
                        : i === 6
                          ? "#BC5A3C"
                          : "var(--bar)",
                  }}
                />
                <div style={{ fontSize: 10, color: "var(--faint)", fontWeight: 600 }}>
                  {d.label}
                </div>
              </div>
            ))}
          </div>
          <div
            style={{ marginTop: 6, fontSize: 11, color: "var(--faint)", textAlign: "center" }}
          >
            {L.csCaption}
          </div>
          <div
            style={{
              marginTop: 14,
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
            }}
          >
            {stats.map((s) => (
              <div
                key={s.label}
                style={{ background: "var(--t04)", borderRadius: 10, padding: "9px 11px" }}
              >
                <div style={{ fontSize: 11, color: "var(--faint)", fontWeight: 600 }}>
                  {s.label}
                </div>
                <div
                  style={{ marginTop: 2, display: "flex", alignItems: "baseline", gap: 6 }}
                >
                  <span style={{ fontWeight: 700, fontSize: 15 }}>{s.val}</span>
                  {s.delta && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: s.up ? "var(--win)" : "var(--loss)",
                      }}
                    >
                      {s.delta}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function PoolCard({
  matches,
  puuid,
  L,
}: {
  matches: Match[];
  puuid: string;
  L: Strings;
}) {
  const byChamp = new Map<
    string,
    { games: number; wins: number; k: number; d: number; a: number }
  >();
  for (const m of matches) {
    const me = meIn(m, puuid);
    if (!me) continue;
    const s = byChamp.get(me.championName) ?? { games: 0, wins: 0, k: 0, d: 0, a: 0 };
    s.games++;
    if (me.win) s.wins++;
    s.k += me.kills;
    s.d += me.deaths;
    s.a += me.assists;
    byChamp.set(me.championName, s);
  }
  const pool = [...byChamp.entries()]
    .sort((a, b) => b[1].games - a[1].games)
    .slice(0, 5);

  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--t08)",
        borderRadius: 16,
        padding: 20,
      }}
    >
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: ".06em",
          color: "var(--faint)",
          textTransform: "uppercase",
        }}
      >
        {L.pool}
      </div>
      {pool.length === 0 ? (
        <div
          style={{
            marginTop: 14,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            padding: "14px 8px 8px",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              background: "var(--t05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 19,
            }}
          >
            🐣
          </div>
          <div
            style={{
              marginTop: 11,
              fontFamily: "var(--font-lora), serif",
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            {L.noPoolTitle}
          </div>
          <div
            style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.55, color: "var(--mut)" }}
          >
            {L.noPoolBody}
          </div>
        </div>
      ) : (
        <div
          style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 11 }}
        >
          {pool.map(([name, s]) => {
            const wr = Math.round((s.wins / s.games) * 100);
            const kda = s.d === 0 ? "Perfect" : ((s.k + s.a) / s.d).toFixed(1);
            return (
              <div
                key={name}
                className="hover-t05"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 11,
                  borderRadius: 10,
                  padding: "4px 6px",
                  margin: "-4px -6px",
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: "50%",
                    background: `${nameColor(name)} url('${championIcon(name)}') center/cover`,
                    flex: "none",
                    overflow: "hidden",
                  }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
                    {s.games} {L.games} · {kda} KDA
                  </div>
                </div>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 13.5,
                    color: wr >= 50 ? "var(--win)" : "var(--loss)",
                  }}
                >
                  {wr}%
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

