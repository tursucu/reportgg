"use client";

import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  op,
  type Match,
  type Participant,
  type ParticipantRank,
  type PhaseScore,
} from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import {
  championIcon,
  fmtDuration,
  itemIcon,
  keystoneIcon,
  keystoneName,
  LANE_PATHS,
  laneLabel,
  miniCrest,
  nameColor,
  queueName,
  runeStyleIcon,
  runeStyleName,
  spellIcon,
  spellName,
  tierLabel,
  timeAgo,
} from "@/lib/ddragon";
import { riotIdToSlug } from "@/lib/riotid";
import { hideTips, itemTipProps, showTextTip } from "@/lib/tooltip";
import type { TeamObjectives } from "@/lib/graphql";

function kdaRatio(p: Participant): string {
  const r = (p.kills + p.assists) / Math.max(1, p.deaths);
  return p.deaths === 0 ? "Perfect" : r.toFixed(2);
}

// Skor v2 rozet rengi: 1-10 ölçeğinde bantlar (accent = olağanüstü maç).
function scoreColor(v: number): string {
  if (v >= 8) return "#BC5A3C";
  if (v >= 6) return "var(--win)";
  if (v >= 4) return "var(--sub)";
  return "var(--loss)";
}

// Faz kırılımı tooltip metni — şeffaflık farkımız: puanın NEDEN o olduğu
// fazlarıyla gösterilir ("Laning 7.2 · Mid 5.8 · Late 8.1").
function phaseBreakdown(ps: PhaseScore, L: Record<string, string>): string {
  const parts: string[] = [];
  if (ps.laning != null) parts.push(`${L.scoreLaning} ${ps.laning.toFixed(1)}`);
  if (ps.mid != null) parts.push(`${L.scoreMid} ${ps.mid.toFixed(1)}`);
  if (ps.late != null) parts.push(`${L.scoreLate} ${ps.late.toFixed(1)}`);
  if (ps.comeback) parts.push(`${L.scoreComeback} +${ps.comeback.toFixed(1)}`);
  return parts.join(" · ");
}

// Objective glyphs from the prototype (stroke paths, 16x16 viewBox).
const OBJ_ICONS = {
  kills: "M2.5 13.5L13.5 2.5M2.5 2.5L13.5 13.5",
  gold: "M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12M8 5.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  tower: "M4 14h8M6 14V6M10 14V6M4 6h8M5 6V3h2v1.5h2V3h2v3",
  inhib: "M8 2.5l5.5 5.5L8 13.5L2.5 8zM8 5.5L10.5 8L8 10.5L5.5 8z",
  baron: "M3 12.5l1.5-6L8 9.5l3.5-3l1.5 6zM5 12.5h6",
  dragon: "M8 2c2.8 3.2 4.5 5 4.5 7.5a4.5 4.5 0 0 1-9 0C3.5 7 5.2 5.2 8 2z",
  herald:
    "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3",
} as const;

function ObjIcon({ path, size = 13 }: { path: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

function tipHandlers(text: string) {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) =>
      showTextTip(e.currentTarget, text),
    onMouseLeave: hideTips,
  };
}

// --- genişletilmiş maç sekmeleri (2026-08-02) ---
//
// İkisi de maç payload'ından çizilir (items/spells/rün id'leri + hasar/altın
// alanları zaten katılımcıda). Yeni sorgu ya da Riot çağrısı YOK.

type TeamBlock = {
  label: string;
  win: boolean;
  players: Participant[];
  objs?: TeamObjectives;
};

/** Build sekmesi: 10 oyuncunun final eşyaları + spell/rün seçimi. */
function BuildTab({
  teams,
  lang,
  L,
}: {
  teams: TeamBlock[];
  lang: string;
  L: Record<string, string>;
}) {
  const slot = (id: number, trinket = false) =>
    id ? (
      <div
        key={id}
        {...itemTipProps(id, lang)}
        style={{
          width: 26,
          height: 26,
          borderRadius: 6,
          background: `${trinket ? "rgba(158,140,79,.18)" : "var(--t05)"} url('${itemIcon(id)}') center/cover`,
        }}
      />
    ) : (
      <div key={`e${Math.random()}`} style={{
        width: 26, height: 26, borderRadius: 6, background: "var(--t05)",
      }} />
    );

  return (
    <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
      {teams.map((t, ti) => (
        <div key={ti} style={{
          background: "var(--card)", border: "1px solid var(--t08)",
          borderRadius: 12, overflow: "hidden",
        }}>
          <div style={{
            padding: "9px 14px", borderBottom: "1px solid var(--t08)",
            fontSize: 12, fontWeight: 800,
            color: t.win ? "var(--win)" : "var(--loss)",
          }}>{t.label}</div>
          {t.players.map((p) => (
            <div key={p.puuid} style={{
              display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
              padding: "10px 14px", borderTop: "1px solid var(--t05)",
            }}>
              <div style={{
                width: 28, height: 28, borderRadius: 7, flexShrink: 0,
                background: `var(--t05) url('${championIcon(p.championName)}') center/cover`,
              }} />
              <div style={{ width: 96, fontSize: 12, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {p.gameName || p.championName}
              </div>
              {/* spell + rün kolonu */}
              <div style={{ display: "flex", gap: 3 }}>
                {[p.spell1Id, p.spell2Id].map((s, i) =>
                  s && spellIcon(s) ? (
                    <div key={i}
                      {...tipHandlers(spellName(s))}
                      style={{
                        width: 20, height: 20, borderRadius: 5,
                        background: `var(--t05) url('${spellIcon(s)}') center/cover`,
                      }} />
                  ) : null,
                )}
                {p.keystoneId && keystoneIcon(p.keystoneId) && (
                  <div {...tipHandlers(keystoneName(p.keystoneId))}
                    style={{
                      width: 20, height: 20, borderRadius: 10,
                      background: `var(--t08) url('${keystoneIcon(p.keystoneId)}') center/cover`,
                    }} />
                )}
                {p.subStyleId && runeStyleIcon(p.subStyleId) && (
                  <div {...tipHandlers(runeStyleName(p.subStyleId))}
                    style={{
                      width: 20, height: 20, borderRadius: 10,
                      background: `var(--t05) url('${runeStyleIcon(p.subStyleId)}') center/cover`,
                    }} />
                )}
              </div>
              {/* eşyalar */}
              <div style={{ display: "flex", gap: 3, marginLeft: "auto" }}>
                {p.items.slice(0, 6).map((id, i) => (
                  <div key={i} {...(id ? itemTipProps(id, lang) : {})} style={{
                    width: 26, height: 26, borderRadius: 6,
                    background: id
                      ? `var(--t05) url('${itemIcon(id)}') center/cover`
                      : "var(--t05)",
                  }} />
                ))}
                <div style={{ width: 6 }} />
                {p.items[6] ? slot(p.items[6], true) : (
                  <div style={{ width: 26, height: 26, borderRadius: 6, background: "var(--t05)" }} />
                )}
              </div>
              <div style={{ width: 62, textAlign: "right", fontSize: 11.5, color: "var(--faint)" }}>
                {(p.goldEarned / 1000).toFixed(1)}k
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Takım analizi: iki takımın toplamları + oyuncu bazlı hasar payı. */
function TeamTab({
  teams,
  objsFor,
  L,
}: {
  teams: TeamBlock[];
  objsFor: (teamId: number) => TeamObjectives | undefined;
  L: Record<string, string>;
}) {
  const sum = (ps: Participant[], f: (p: Participant) => number) =>
    ps.reduce((s, p) => s + f(p), 0);

  const k = (v: number) => `${(v / 1000).toFixed(1)}k`;
  const rows: { label: string; get: (ps: Participant[]) => number; fmt: (v: number) => string }[] = [
    { label: L.objKills, get: (ps) => sum(ps, (p) => p.kills), fmt: String },
    { label: L.objGold, get: (ps) => sum(ps, (p) => p.goldEarned), fmt: k },
    { label: L.sbDamage, get: (ps) => sum(ps, (p) => p.damageToChampions), fmt: k },
    { label: L.taken, get: (ps) => sum(ps, (p) => p.damageTaken ?? 0), fmt: k },
    { label: L.vision, get: (ps) => sum(ps, (p) => p.visionScore), fmt: String },
    { label: L.sbCs, get: (ps) => sum(ps, (p) => p.cs), fmt: String },
  ];

  const objRows: { label: string; key: keyof TeamObjectives }[] = [
    { label: L.objTower, key: "towerKills" },
    { label: L.objDragon, key: "dragonKills" },
    { label: L.objBaron, key: "baronKills" },
    { label: L.objHerald, key: "heraldKills" },
  ];
  const objs = [objsFor(100), objsFor(200)];
  const hasObjs = objs.every(Boolean);

  const maxDmg = Math.max(
    ...teams.flatMap((t) => t.players.map((p) => p.damageToChampions)),
    1,
  );

  return (
    <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
      {/* karşılaştırma tablosu */}
      <div style={{
        background: "var(--card)", border: "1px solid var(--t08)",
        borderRadius: 12, padding: "14px 16px",
      }}>
        {rows.map((r) => {
          const a = r.get(teams[0].players);
          const b = r.get(teams[1].players);
          const total = Math.max(1, a + b);
          return (
            <div key={r.label} style={{ marginBottom: 10 }}>
              <div style={{
                display: "flex", justifyContent: "space-between", fontSize: 11.5,
                color: "var(--faint)", marginBottom: 4,
              }}>
                <span style={{ color: a >= b ? "var(--ink)" : "var(--faint)", fontWeight: 700 }}>{r.fmt(a)}</span>
                <span style={{
                  fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase",
                }}>{r.label}</span>
                <span style={{ color: b >= a ? "var(--ink)" : "var(--faint)", fontWeight: 700 }}>{r.fmt(b)}</span>
              </div>
              <div style={{ display: "flex", height: 5, borderRadius: 3, overflow: "hidden", background: "var(--t05)" }}>
                <div style={{ width: `${(a / total) * 100}%`, background: teams[0].win ? "var(--win)" : "var(--loss)" }} />
                <div style={{ width: `${(b / total) * 100}%`, background: teams[1].win ? "var(--win)" : "var(--loss)" }} />
              </div>
            </div>
          );
        })}
        {hasObjs && (
          <div style={{
            marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--t08)",
            display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8,
          }}>
            {objRows.map((o) => (
              <div key={o.key} style={{ textAlign: "center" }}>
                <div style={{
                  fontSize: 10.5, fontWeight: 800, letterSpacing: ".04em",
                  textTransform: "uppercase", color: "var(--faint)",
                }}>{o.label}</div>
                <div style={{ marginTop: 3, fontSize: 13, fontWeight: 700 }}>
                  {objs[0]?.[o.key] ?? 0} <span style={{ color: "var(--faint)" }}>–</span> {objs[1]?.[o.key] ?? 0}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* oyuncu bazlı hasar payı */}
      {teams.map((t, ti) => (
        <div key={ti} style={{
          background: "var(--card)", border: "1px solid var(--t08)",
          borderRadius: 12, overflow: "hidden",
        }}>
          <div style={{
            padding: "9px 14px", borderBottom: "1px solid var(--t08)",
            fontSize: 12, fontWeight: 800,
            color: t.win ? "var(--win)" : "var(--loss)",
          }}>{t.label} · {L.sbDamage}</div>
          {t.players.map((p) => (
            <div key={p.puuid} style={{
              display: "flex", alignItems: "center", gap: 10,
              padding: "8px 14px", borderTop: "1px solid var(--t05)",
            }}>
              <div style={{
                width: 24, height: 24, borderRadius: 6, flexShrink: 0,
                background: `var(--t05) url('${championIcon(p.championName)}') center/cover`,
              }} />
              <div style={{ flex: 1 }}>
                <div style={{
                  height: 6, borderRadius: 3, background: "var(--t05)", overflow: "hidden",
                }}>
                  <div style={{
                    width: `${(p.damageToChampions / maxDmg) * 100}%`, height: "100%",
                    background: t.win ? "var(--win)" : "var(--loss)",
                  }} />
                </div>
              </div>
              <div style={{ width: 56, textAlign: "right", fontSize: 12, fontWeight: 700 }}>
                {(p.damageToChampions / 1000).toFixed(1)}k
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function ChampPortrait({
  name,
  size,
  ring,
}: {
  name: string;
  size: number;
  ring?: string;
}) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: `${nameColor(name)} url('${championIcon(name)}') center/cover`,
        border: ring ? `2px solid ${ring}` : undefined,
        flex: "none",
        overflow: "hidden",
      }}
    />
  );
}

export default function MatchCard({
  match,
  puuid,
  platform,
}: {
  match: Match;
  puuid: string;
  platform: string;
}) {
  const { L, lang } = usePrefs();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"board" | "build" | "team">("board");

  // Maç anındaki rank'ler: ilk açılışta bir kez çekilir (backend maça gömer).
  const [ranks, setRanks] = useState<Map<string, ParticipantRank> | null>(null);
  useEffect(() => {
    if (!open || ranks !== null) return;
    let alive = true;
    op<{ matchRanks: ParticipantRank[] }>("matchRanks", { id: match.matchId })
      .then((d) => {
        if (alive) setRanks(new Map(d.matchRanks.map((r) => [r.puuid, r])));
      })
      .catch(() => {
        if (alive) setRanks(new Map());
      });
    return () => {
      alive = false;
    };
  }, [open, ranks, match.matchId]);

  // v2 player.matches yolunda subject dolu gelir; v1 yedeği participants'tan bul
  const me = match.subject ?? match.participants.find((p) => p.puuid === puuid);
  if (!me) return null;

  const durMin = Math.max(1, match.gameDurationSec / 60);
  const cspm = (me.cspm ?? me.cs / durMin).toFixed(1);

  // LP etkisi: aynı kademede +/-N LP; terfi/düşüşte etiket (diff null gelir)
  const lp = me.lp;
  const lpText = lp
    ? lp.promoted
      ? `${L.promoted} ↑`
      : lp.demoted
        ? `${L.demoted} ↓`
        : lp.diff != null && lp.diff !== 0
          ? `${lp.diff > 0 ? "+" : ""}${lp.diff} LP`
          : null
    : null;
  const lpColor = lp?.promoted
    ? "var(--win)"
    : lp?.demoted
      ? "var(--loss)"
      : (lp?.diff ?? 0) > 0
        ? "var(--win)"
        : "var(--loss)";
  const teamA = match.participants.filter((p) => p.teamId === 100);
  const teamB = match.participants.filter((p) => p.teamId === 200);

  const goPlayer = (p: Participant) => {
    if (p.gameName)
      router.push(
        `/lol/${platform}/${riotIdToSlug({ name: p.gameName, tag: p.tagLine })}`,
      );
  };

  const objsFor = (teamId: number): TeamObjectives | undefined =>
    match.teams.find((t) => t.teamId === teamId);

  const scoreTeams = [
    {
      label: teamA[0]?.win ? L.victory : L.defeat,
      win: !!teamA[0]?.win,
      players: teamA,
      objs: objsFor(100),
    },
    {
      label: teamB[0]?.win ? L.victory : L.defeat,
      win: !!teamB[0]?.win,
      players: teamB,
      objs: objsFor(200),
    },
  ];
  const maxDmg = Math.max(...match.participants.map((p) => p.damageToChampions), 1);
  const maxTaken = Math.max(...match.participants.map((p) => p.damageTaken ?? 0), 1);

  // Objectives only make sense on Summoner's Rift maps (Arena/ARAM lack them).
  const hasObjectives = scoreTeams.every((t) => t.objs) && ![1700, 1750, 450].includes(match.queueId);

  const goldOf = (ps: Participant[]) => ps.reduce((s, p) => s + p.goldEarned, 0);
  const killsOf = (ps: Participant[]) => ps.reduce((s, p) => s + p.kills, 0);

  // Kill / gold karşılaştırma barları — iki takım tablosunun ARASINDA durur
  const compareBars = (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--t08)",
        borderRadius: 12,
        padding: "14px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 9,
      }}
    >
      {(
        [
          [L.objKills, killsOf(teamA), killsOf(teamB), OBJ_ICONS.kills, false],
          [L.objGold, goldOf(teamA), goldOf(teamB), OBJ_ICONS.gold, true],
        ] as [string, number, number, string, boolean][]
      ).map(([label, a, b, icon, isGold], ci) => {
        const tot = a + b;
        const aw = tot === 0 ? 50 : Math.round((a / tot) * 100);
        const barA = scoreTeams[0].win ? "#7FA98E" : "#CC9285";
        const barB = scoreTeams[1].win ? "#7FA98E" : "#CC9285";
        const fmt = (v: number) => (isGold ? `${(v / 1000).toFixed(1)}k` : String(v));
        return (
          <div
            key={ci}
            style={{
              display: "grid",
              gridTemplateColumns: "48px 1fr 48px",
              gap: 10,
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 800,
                textAlign: "right",
                color: a > 0 ? "var(--ink)" : "var(--faint2)",
              }}
            >
              {fmt(a)}
            </span>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <div
                style={{
                  display: "flex",
                  height: 18,
                  borderRadius: 999,
                  overflow: "hidden",
                  background: "var(--t08)",
                  flex: 1,
                }}
              >
                <div
                  style={{
                    width: `${aw}%`,
                    background: tot === 0 ? "var(--t08)" : barA,
                    transition: "width .3s",
                  }}
                />
                <div
                  style={{
                    width: `${100 - aw}%`,
                    background: tot === 0 ? "var(--t08)" : barB,
                    transition: "width .3s",
                  }}
                />
              </div>
              <div
                style={{
                  position: "absolute",
                  left: "50%",
                  transform: "translateX(-50%)",
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  color: "rgba(45,37,29,.68)",
                  lineHeight: 1,
                }}
              >
                <ObjIcon path={icon} size={11} />
                <span
                  style={{
                    fontSize: 9,
                    fontWeight: 800,
                    letterSpacing: ".08em",
                    textTransform: "uppercase",
                    whiteSpace: "nowrap",
                  }}
                >
                  {label}
                </span>
              </div>
            </div>
            <span
              style={{
                fontSize: 12,
                fontWeight: 800,
                color: b > 0 ? "var(--ink)" : "var(--faint2)",
              }}
            >
              {fmt(b)}
            </span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--t08)",
        borderRadius: 16,
        overflow: "hidden",
      }}
    >
      {/* Collapsed row */}
      <div
        onClick={() => setOpen(!open)}
        className="hover-t025"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          padding: "14px 18px",
          cursor: "pointer",
          borderLeft: `4px solid ${me.win ? "var(--win)" : "var(--loss)"}`,
        }}
      >
        <div style={{ position: "relative", flex: "none" }}>
          <ChampPortrait name={me.championName} size={46} />
          {LANE_PATHS[me.teamPosition] && (
            <div
              {...tipHandlers(laneLabel(me.teamPosition, lang))}
              style={{
                position: "absolute",
                right: -3,
                bottom: -3,
                width: 19,
                height: 19,
                borderRadius: "50%",
                background: "var(--ink)",
                border: "2px solid var(--card)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--bg)",
              }}
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                <path d={LANE_PATHS[me.teamPosition][0]} />
                {LANE_PATHS[me.teamPosition][1] && (
                  <path d={LANE_PATHS[me.teamPosition][1]} opacity=".4" />
                )}
              </svg>
            </div>
          )}
        </div>
        {me.spell1Id != null && (
          <div style={{ display: "flex", gap: 3, flex: "none" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {[me.spell1Id, me.spell2Id ?? 0].map((sid, i) => (
                <div
                  key={i}
                  {...tipHandlers(spellName(sid))}
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 5,
                    background: spellIcon(sid)
                      ? `var(--t08) url('${spellIcon(sid)}') center/cover`
                      : "var(--t08)",
                    border: "1px solid var(--t08)",
                    cursor: "default",
                  }}
                />
              ))}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {(
                [
                  [keystoneIcon(me.keystoneId ?? 0), keystoneName(me.keystoneId ?? 0), 18],
                  [runeStyleIcon(me.subStyleId ?? 0), runeStyleName(me.subStyleId ?? 0), 12],
                ] as [string | null, string, number][]
              ).map(([icon, name, sz], i) => (
                <div
                  key={i}
                  {...tipHandlers(name)}
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    background: "var(--t06)",
                    border: "1px solid var(--t08)",
                    cursor: "default",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      width: sz,
                      height: sz,
                      background: icon ? `url('${icon}') center/contain no-repeat` : "none",
                      backgroundSize: "contain",
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ width: 118, flex: "none" }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: 14,
              color: me.win ? "var(--win)" : "var(--loss)",
              display: "flex",
              alignItems: "baseline",
              gap: 6,
            }}
          >
            {me.win ? L.victory : L.defeat}
            {lpText && (
              <span style={{ fontSize: 11, fontWeight: 800, color: lpColor }}>
                {lpText}
              </span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 2 }}>
            {queueName(match.queueId, lang)}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
            {timeAgo(match.gameEndTs, lang)} · {fmtDuration(match.gameDurationSec)}
          </div>
        </div>
        <div style={{ width: 110, flex: "none" }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            {me.kills} / <span style={{ color: "var(--loss)" }}>{me.deaths}</span> /{" "}
            {me.assists}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 2 }}>
            {kdaRatio(me)} KDA
          </div>
          {/* Skor v2: faz kırılımlı şeffaf puan — kırılım hover'da. Timeline
              türevi inmemiş eski maçta rozet çıkmaz (mvpScore'a düşmüyoruz:
              iki farklı ölçeği aynı rozette karıştırmamak bilinçli karar). */}
          {me.phaseScore && (
            <div
              {...tipHandlers(phaseBreakdown(me.phaseScore, L))}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                marginTop: 4,
                padding: "1px 7px",
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: ".02em",
                cursor: "default",
                color: scoreColor(me.phaseScore.total),
                background: "var(--t05)",
                border: `1px solid ${scoreColor(me.phaseScore.total)}44`,
              }}
            >
              {me.phaseScore.total.toFixed(1)}
              <span style={{ fontWeight: 600, color: "var(--faint)" }}>
                {L.scoreLabel}
              </span>
            </div>
          )}
        </div>
        <div
          className="match-sub"
          style={{ width: 96, flex: "none", display: "flex", flexDirection: "column" }}
        >
          <div style={{ fontSize: 12.5, color: "var(--sub)", fontWeight: 600 }}>
            {me.cs} CS ({cspm})
          </div>
          <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 2 }}>
            {me.visionScore} {L.vision}
          </div>
        </div>

        {/* Items + rosters */}
        <div
          className="match-sub"
          style={{
            display: "flex",
            gap: 16,
            flex: 1,
            minWidth: 0,
            justifyContent: "flex-end",
            alignItems: "center",
            flexWrap: "wrap",
            overflow: "hidden",
          }}
        >
          <div style={{ display: "flex", gap: 4, alignItems: "center", flex: "none" }}>
            <div
              style={{ display: "grid", gridTemplateColumns: "repeat(3, 22px)", gap: 3 }}
            >
              {me.items.slice(0, 6).map((id, i) => (
                <div
                  key={i}
                  {...(id ? itemTipProps(id, lang) : {})}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: id
                      ? `var(--t05) url('${itemIcon(id)}') center/cover`
                      : "var(--t05)",
                    border: "1px solid var(--t07)",
                  }}
                />
              ))}
            </div>
            {me.items[6] ? (
              <div
                {...itemTipProps(me.items[6], lang)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  background: `rgba(158,140,79,.18) url('${itemIcon(me.items[6])}') center/cover`,
                  border: "1px solid rgba(154,122,79,.3)",
                }}
              />
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7, flex: "none" }}>
            {[teamA, teamB].map((team, ti) => (
              <div
                key={ti}
                style={{ display: "flex", flexDirection: "column", alignItems: "center" }}
              >
                {team.map((pl, i) => (
                  <div
                    key={pl.puuid || i}
                    {...tipHandlers(
                      pl.gameName ? `${pl.gameName}#${pl.tagLine}` : pl.championName,
                    )}
                    onClick={(e) => {
                      e.stopPropagation();
                      goPlayer(pl);
                    }}
                    style={{
                      marginTop: i === 0 ? 0 : -6,
                      position: "relative",
                      zIndex: 5 - i,
                      cursor: "pointer",
                    }}
                  >
                    <ChampPortrait
                      name={pl.championName}
                      size={22}
                      ring={pl.puuid === puuid ? "#BC5A3C" : "var(--card)"}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div
          style={{
            marginLeft: "auto",
            color: "var(--faint)",
            fontSize: 13,
            transform: `rotate(${open ? 180 : 0}deg)`,
            transition: "transform .18s",
          }}
        >
          ▾
        </div>
      </div>

      {/* Expanded scoreboard */}
      {open && (
        <div style={{ borderTop: "1px solid var(--t08)", background: "var(--t017)" }}>
          {/* Sekmeler (2026-08-02): skorbord tek görünümdü; build ve takım
              analizi maç payload'ında ZATEN olan alanlardan çizilir — ek
              istek yok. Altın grafiği timeline gerektirdiğinden ayrı iş. */}
          <div style={{ display: "flex", gap: 4, padding: "12px 20px 0" }}>
            {([
              ["board", L.tabBoard],
              ["build", L.tabBuild],
              ["team", L.tabTeam],
            ] as const).map(([id, label]) => (
              <div
                key={id}
                onClick={() => setTab(id)}
                style={{
                  padding: "7px 14px",
                  borderRadius: "10px 10px 0 0",
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  color: tab === id ? "var(--ink)" : "var(--faint)",
                  background: tab === id ? "var(--card)" : "transparent",
                  border: "1px solid",
                  borderColor: tab === id ? "var(--t08)" : "transparent",
                  borderBottom: "none",
                }}
              >
                {label}
              </div>
            ))}
          </div>
          {tab === "build" && <BuildTab teams={scoreTeams} lang={lang} L={L} />}
          {tab === "team" && (
            <TeamTab teams={scoreTeams} objsFor={objsFor} L={L} />
          )}
          <div
            style={{
              padding: "18px 20px",
              display: tab === "board" ? "flex" : "none",
              flexDirection: "column",
              gap: 16,
            }}
          >
            {scoreTeams.map((t, ti) => (
              <Fragment key={ti}>
              <div
                style={{
                  background: "var(--card)",
                  border: "1px solid var(--t08)",
                  borderRadius: 12,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 14px",
                    borderBottom: "1px solid var(--t08)",
                  }}
                >
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 800,
                      letterSpacing: ".05em",
                      textTransform: "uppercase",
                      color: t.win ? "var(--win)" : "var(--loss)",
                    }}
                  >
                    {t.label}
                  </span>
                  {hasObjectives && t.objs ? (
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      {(
                        [
                          [OBJ_ICONS.tower, L.objTower, t.objs.towerKills],
                          [OBJ_ICONS.inhib, L.objInhib, t.objs.inhibitorKills],
                          [OBJ_ICONS.baron, L.objBaron, t.objs.baronKills],
                          [OBJ_ICONS.dragon, L.objDragon, t.objs.dragonKills],
                          [OBJ_ICONS.herald, L.objHerald, t.objs.heraldKills],
                        ] as [string, string, number][]
                      ).map(([icon, tip, n], oi) => (
                        <div
                          key={oi}
                          {...tipHandlers(tip)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            cursor: "default",
                            color:
                              n > 0
                                ? t.win
                                  ? "var(--win)"
                                  : "var(--loss)"
                                : "var(--faint2)",
                          }}
                        >
                          <ObjIcon path={icon} />
                          <span style={{ fontSize: 11.5, fontWeight: 800 }}>{n}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span
                      style={{ fontSize: 11.5, color: "var(--faint)", fontWeight: 600 }}
                    >
                      {killsOf(t.players)} kills · {(goldOf(t.players) / 1000).toFixed(1)}k
                      gold
                    </span>
                  )}
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "minmax(110px,1.4fr) 44px minmax(78px,1fr) minmax(58px,.8fr) 44px minmax(44px,.6fr) minmax(96px,1.2fr)",
                    gap: 6,
                    padding: "7px 12px",
                    fontSize: 9.5,
                    fontWeight: 800,
                    letterSpacing: ".05em",
                    textTransform: "uppercase",
                    color: "var(--faint2)",
                    borderBottom: "1px solid var(--t05)",
                  }}
                >
                  <span></span>
                  <span style={{ textAlign: "center" }}>{L.sbScore}</span>
                  <span>{L.sbKda}</span>
                  <span>{L.sbDamage}</span>
                  <span>{L.sbWards}</span>
                  <span>{L.sbCs}</span>
                  <span>{L.sbItems}</span>
                </div>
                {t.players.map((pl) => (
                  <div
                    key={pl.puuid || pl.championName}
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(110px,1.4fr) 44px minmax(78px,1fr) minmax(58px,.8fr) 44px minmax(44px,.6fr) minmax(96px,1.2fr)",
                      gap: 6,
                      padding: "7px 12px",
                      alignItems: "center",
                      background: pl.puuid === puuid ? "var(--t05)" : "transparent",
                      borderBottom: "1px solid var(--t04)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        minWidth: 0,
                      }}
                    >
                      <ChampPortrait name={pl.championName} size={28} />
                      <div style={{ minWidth: 0 }}>
                        <div
                          onClick={() => goPlayer(pl)}
                          {...tipHandlers(`${pl.gameName}#${pl.tagLine}`)}
                          style={{
                            fontSize: 12,
                            fontWeight: pl.puuid === puuid ? 800 : 600,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            cursor: "pointer",
                          }}
                        >
                          {pl.gameName || pl.championName}
                        </div>
                        {(() => {
                          const r = ranks?.get(pl.puuid);
                          if (r) {
                            const name = tierLabel(r.tier, r.division);
                            return (
                              <div
                                {...tipHandlers(`${name} · ${r.leaguePoints} LP`)}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 4,
                                  marginTop: 1,
                                  cursor: "default",
                                }}
                              >
                                <div
                                  style={{
                                    width: 14,
                                    height: 14,
                                    flex: "none",
                                    background: `url('${miniCrest(r.tier)}') center/contain no-repeat`,
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: "var(--faint)",
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {name}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <div
                              {...tipHandlers(L.unrankedGame)}
                              style={{ fontSize: 10, color: "var(--faint)", marginTop: 1, cursor: "default" }}
                            >
                              {pl.summonerLevel
                                ? `${L.levelWord} ${pl.summonerLevel}`
                                : `Lv ${pl.champLevel}`}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                    <div
                      style={{
                        textAlign: "center",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "var(--sub)",
                      }}
                    >
                      {pl.kills}/{pl.deaths}/{pl.assists}
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--sub)" }}>
                      {kdaRatio(pl)}
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--sub)" }}>
                        {(pl.damageToChampions / 1000).toFixed(1)}k
                      </div>
                      <div
                        style={{
                          marginTop: 3,
                          height: 4,
                          borderRadius: 999,
                          background: "var(--t08)",
                          maxWidth: 52,
                        }}
                      >
                        <div
                          style={{
                            width: `${(pl.damageToChampions / maxDmg) * 100}%`,
                            height: "100%",
                            borderRadius: 999,
                            background: "var(--loss)",
                          }}
                        />
                      </div>
                      {pl.damageTaken != null && (
                        <>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 10,
                              color: "var(--faint)",
                            }}
                          >
                            {(pl.damageTaken / 1000).toFixed(1)}k {L.taken}
                          </div>
                          <div
                            style={{
                              marginTop: 2,
                              height: 4,
                              borderRadius: 999,
                              background: "var(--t08)",
                              maxWidth: 52,
                            }}
                          >
                            <div
                              style={{
                                width: `${(pl.damageTaken / maxTaken) * 100}%`,
                                height: "100%",
                                borderRadius: 999,
                                background: "var(--faint2)",
                              }}
                            />
                          </div>
                        </>
                      )}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--sub)" }}>
                      {pl.visionScore}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--sub)" }}>
                      {pl.cs}
                    </div>
                    <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
                      {pl.items.slice(0, 6).map((id, i) => (
                        <div
                          key={i}
                          {...(id ? itemTipProps(id, lang) : {})}
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: 4,
                            background: id
                              ? `var(--t05) url('${itemIcon(id)}') center/cover`
                              : "var(--t05)",
                            border: "1px solid var(--t07)",
                          }}
                        />
                      ))}
                      {pl.items[6] ? (
                        <div
                          {...itemTipProps(pl.items[6], lang)}
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: "50%",
                            background: `rgba(158,140,79,.18) url('${itemIcon(pl.items[6])}') center/cover`,
                            border: "1px solid rgba(154,122,79,.3)",
                            marginLeft: 2,
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
              {ti === 0 && compareBars}
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
