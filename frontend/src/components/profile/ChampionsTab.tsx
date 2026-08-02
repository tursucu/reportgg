"use client";

/**
 * Sezonluk şampiyon karnesi — player_champion_stats agregatından gelir
 * (yüklenmiş maçlardan DEĞİL: ham maçlar silinse de karne kalır).
 * Satıra tıklayınca o şampiyonun koridor rakiplerine karşı kırılımı açılır
 * (senin Yasuo'n vs Akali). Kuyruk pilleri: Tümü / Solo / Flex.
 */

import { useEffect, useState } from "react";
import { op } from "@/lib/graphql";
import { championIcon, nameColor, LANE_PATHS, laneLabel, queueName } from "@/lib/ddragon";
import EmptyState from "@/components/EmptyState";
import { textTipProps } from "@/lib/tooltip";

interface CareerRow {
  champion: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kda: number;
  cspm: number;
  goldPerMin: number;
  damagePerMin: number;
  visionPerGame: number;
  avgCsDiff10: number | null;
  avgKp: number | null;
  avgScore: number | null;
  doubleKills: number;
  tripleKills: number;
  quadraKills: number;
  pentaKills: number;
}

/** Rol satırları birleştirilince parçalar burada saklanır (kırılım paneli). */
type PoolRow = CareerRow & { parts: CareerRow[] };

interface MatchupRow {
  opponent: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kda: number;
  cspm: number;
  damagePerMin: number;
  visionPerGame: number;
  avgCsDiff10: number | null;
  avgScore: number | null;
  doubleKills: number;
  tripleKills: number;
  quadraKills: number;
  pentaKills: number;
}

// Sorgu gövdeleri istemcide DEĞİL: lib/gqlOps.server.ts kayıt defterinde
// yaşar, /api/gql proxy'si op adına göre sunucuda ekler.

type StatsResp = {
  player: { player: { championStats: CareerRow[] } | null };
};
type MatchupResp = {
  player: { player: { championMatchups: MatchupRow[] } | null };
};


// --- rol birleştirme ---
//
// player_champion_stats anahtarı puuid|queue|sezon|champ|ROL olduğundan aynı
// şampiyon her rol için AYRI satır döner. Havuz görünümünde bu bölünme yanlış
// okunuyordu (kullanıcı bildirimi): 105 maçlık Elise jungle'ın yanında 6 maçlık
// Elise support satırı eşit ağırlıkta duruyor, Seraphine üç kez listeleniyordu.
// Varsayılan görünüm artık ŞAMPİYON başına tek satır; rol kırılımı kartın
// içinde. Ortalamalar maç sayısıyla AĞIRLIKLI birleşir (basit ortalama, 6
// maçlık satırı 105 maçlıkla eşitler).
const LANES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

function wmean(parts: CareerRow[], pick: (r: CareerRow) => number): number {
  let sum = 0;
  let n = 0;
  for (const p of parts) {
    sum += pick(p) * p.games;
    n += p.games;
  }
  return n === 0 ? 0 : sum / n;
}

// Null taşıyan alanlar (laning/skor verisi olmayan maçlar) yalnız dolu
// satırlar üzerinden ağırlıklandırılır; hiçbiri yoksa null kalır.
function wmeanOpt(parts: CareerRow[], pick: (r: CareerRow) => number | null): number | null {
  const has = parts.filter((p) => pick(p) != null);
  if (has.length === 0) return null;
  return wmean(has, (r) => pick(r) as number);
}

function mergeByChampion(rows: CareerRow[]): PoolRow[] {
  const byChamp = new Map<string, CareerRow[]>();
  for (const r of rows) {
    const list = byChamp.get(r.champion);
    if (list) list.push(r);
    else byChamp.set(r.champion, [r]);
  }
  const out: PoolRow[] = [];
  for (const [champion, parts] of byChamp) {
    parts.sort((a, b) => b.games - a.games);
    const games = parts.reduce((n, p) => n + p.games, 0);
    const wins = parts.reduce((n, p) => n + p.wins, 0);
    const k = wmean(parts, (r) => r.avgKills);
    const d = wmean(parts, (r) => r.avgDeaths);
    const a = wmean(parts, (r) => r.avgAssists);
    out.push({
      champion,
      role: parts[0].role, // baskın rol (rozet)
      parts,
      games,
      wins,
      winrate: games === 0 ? 0 : (wins / games) * 100,
      avgKills: k,
      avgDeaths: d,
      avgAssists: a,
      kda: d === 0 ? k + a : (k + a) / d,
      cspm: wmean(parts, (r) => r.cspm),
      goldPerMin: wmean(parts, (r) => r.goldPerMin),
      damagePerMin: wmean(parts, (r) => r.damagePerMin),
      visionPerGame: wmean(parts, (r) => r.visionPerGame),
      avgCsDiff10: wmeanOpt(parts, (r) => r.avgCsDiff10),
      avgKp: wmeanOpt(parts, (r) => r.avgKp),
      avgScore: wmeanOpt(parts, (r) => r.avgScore),
      doubleKills: parts.reduce((n, p) => n + p.doubleKills, 0),
      tripleKills: parts.reduce((n, p) => n + p.tripleKills, 0),
      quadraKills: parts.reduce((n, p) => n + p.quadraKills, 0),
      pentaKills: parts.reduce((n, p) => n + p.pentaKills, 0),
    });
  }
  return out.sort((x, y) => y.games - x.games);
}

// L tipi i18n sözlüğünden gelir; bu sekmenin ekstra etiketleri kısa ve iki
// dilli olarak burada çözülür (prototipte birebir karşılıkları yok).
export default function ChampionsTab({
  name,
  tag,
  platform,
  L,
  lang,
}: {
  name: string;
  tag: string;
  platform: string;
  L: Record<string, string>;
  lang: string;
}) {
  const tr = lang === "tr";
  const [queue, setQueue] = useState<number | null>(null);
  const [lane, setLane] = useState<string>("ALL");
  const [rows, setRows] = useState<CareerRow[] | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState<string | null>(null); // "champ|role"
  const [matchups, setMatchups] = useState<Record<string, MatchupRow[]>>({});

  useEffect(() => {
    let live = true;
    setRows(null);
    setErr(false);
    setOpen(null);
    op<StatsResp>("playerChampionStats", { g: name, t: tag, r: platform, q: queue })
      .then((d) => live && setRows(d.player.player?.championStats ?? []))
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
  }, [name, tag, platform, queue]);

  const toggle = (champ: string, role: string) => {
    const key = champ + "|" + role;
    if (open === key) {
      setOpen(null);
      return;
    }
    setOpen(key);
    // Rakip listesi KORİDOR bazlı istenir: Shen TOP ile Shen MID artık ayrı
    // listeler (2026-08-02 kullanıcı bulgusu — ikisi de aynı listeyi
    // veriyordu). Bir koridor seçiliyken o rol, birleşik satırda rol
    // gönderilmez (tüm koridorların birleşimi doğru cevaptır).
    const askRole = activeLane === "ALL" ? "" : activeLane;
    const cacheKey = `${champ}|${queue}|${askRole}`;
    if (!matchups[cacheKey]) {
      op<MatchupResp>("playerChampionMatchups", {
        g: name,
        t: tag,
        r: platform,
        c: champ,
        q: queue,
        role: askRole || null,
      })
        .then((d) =>
          setMatchups((m) => ({
            ...m,
            [cacheKey]: d.player.player?.championMatchups ?? [],
          })),
        )
        .catch(() => {});
    }
  };

  // Lane özeti: hangi koridorda kaç maç, ne kazanma oranı. "lane lane ayırma"
  // isteğinin karşılığı — kırılım artık satırları bölmek yerine üstte özet.
  const laneStats = (rows ?? []).reduce<Record<string, { games: number; wins: number }>>(
    (acc, r) => {
      const a = (acc[r.role] ??= { games: 0, wins: 0 });
      a.games += r.games;
      a.wins += r.wins;
      return acc;
    },
    {},
  );
  const lanesPresent = LANES.filter((l) => laneStats[l]?.games);
  const totalGames = Object.values(laneStats).reduce((n, v) => n + v.games, 0);
  // Kuyruk değişince seçili koridorda maç kalmayabilir (Flex'te hiç support
  // oynamamış olabilir): boş tabloya düşmek yerine tümüne dön.
  const activeLane = lane !== "ALL" && !laneStats[lane]?.games ? "ALL" : lane;

  // ALL: şampiyon başına tek satır (roller birleşik). Bir lane seçiliyse o
  // koridorun kendi satırları — sayılar o koridora ait, karışmaz.
  const view: PoolRow[] =
    rows == null
      ? []
      : activeLane === "ALL"
        ? mergeByChampion(rows)
        : rows
            .filter((r) => r.role === activeLane)
            .map((r) => ({ ...r, parts: [r] }))
            .sort((a, b) => b.games - a.games);

  const pills: { label: string; q: number | null }[] = [
    { label: L.qAll ?? (tr ? "Tümü" : "All"), q: null },
    { label: queueName(420, lang), q: 420 },
    { label: queueName(440, lang), q: 440 },
  ];

  // Multikill kolonları her zaman açık (kullanıcı isteği — filtre yok).
  const cols =
    "30px minmax(150px,1.6fr) minmax(72px,.9fr) 56px minmax(88px,1fr) 62px 64px 70px 56px 56px 44px 44px 44px 44px";

  const csd = (v: number | null) =>
    v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}`;

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
        {pills.map((p) => (
          <button
            key={p.label}
            onClick={() => setQueue(p.q)}
            style={{
              padding: "7px 14px",
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
              border: "1px solid var(--t08)",
              background: queue === p.q ? "var(--ink)" : "var(--card)",
              color: queue === p.q ? "var(--bg)" : "var(--sub)",
            }}
          >
            {p.label}
          </button>
        ))}
        {/* Sezon filtresi: analiz yalnız güncel sezon — yeni sezon gelince
            burası dropdown olur (backend season parametresi hazır). */}
        <span
          {...textTipProps(tr ? "Analiz bu sezonun maçlarını kapsar" : "Analysis covers this season's games")}
          style={{
            marginLeft: "auto",
            padding: "6px 12px",
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 800,
            letterSpacing: ".04em",
            background: "var(--t08)",
            color: "var(--faint)",
          }}
        >
          S2026
        </span>
      </div>

      {/* Koridor kırılımı: pil = filtre, altındaki sayılar o koridorun karnesi.
          Tek koridor oynayan oyuncuda şerit hiç çizilmez (gürültü olurdu). */}
      {rows && lanesPresent.length > 1 && (
        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          {(["ALL", ...lanesPresent] as string[]).map((l) => {
            const st = l === "ALL" ? { games: totalGames, wins: (rows ?? []).reduce((n, r) => n + r.wins, 0) } : laneStats[l];
            const wr = st.games ? Math.round((st.wins / st.games) * 100) : 0;
            const on = activeLane === l;
            const share = totalGames ? Math.round((st.games / totalGames) * 100) : 0;
            return (
              <button
                key={l}
                onClick={() => {
                  setLane(l);
                  setOpen(null);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "8px 13px",
                  borderRadius: 12,
                  cursor: "pointer",
                  textAlign: "left",
                  border: `1px solid ${on ? "var(--t22)" : "var(--t08)"}`,
                  background: on ? "var(--t07)" : "var(--card)",
                }}
              >
                {l !== "ALL" && LANE_PATHS[l] && (
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" style={{ color: "var(--sub)", flex: "none" }}>
                    <path d={LANE_PATHS[l][0]} />
                    {LANE_PATHS[l][1] && <path d={LANE_PATHS[l][1]} opacity=".4" />}
                  </svg>
                )}
                <span>
                  <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: "var(--ink)" }}>
                    {l === "ALL" ? (tr ? "Tüm koridorlar" : "All lanes") : laneLabel(l, lang)}
                  </span>
                  <span style={{ display: "block", fontSize: 10.5, color: "var(--faint)", marginTop: 1 }}>
                    {st.games} {tr ? "maç" : "games"} ·{" "}
                    <span style={{ color: wr >= 50 ? "var(--win)" : "var(--loss)", fontWeight: 700 }}>{wr}%</span>
                    {l !== "ALL" && ` · %${share}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {err && (
        <EmptyState emoji="⚠️" title={tr ? "Veri alınamadı" : "Couldn't load"} body={tr ? "Biraz sonra tekrar dene." : "Try again shortly."} />
      )}
      {!err && rows && rows.length === 0 && (
        <EmptyState emoji="🐣" title={L.noPoolTitle} body={L.noPoolBody} />
      )}
      {!err && rows === null && (
        <div style={{ padding: 30, textAlign: "center", color: "var(--faint)", fontSize: 13 }}>
          …
        </div>
      )}

      {!err && rows && rows.length > 0 && (
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--t08)",
            borderRadius: 16,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: cols,
              gap: 8,
              padding: "12px 18px",
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: ".05em",
              textTransform: "uppercase",
              color: "var(--faint2)",
              borderBottom: "1px solid var(--t08)",
            }}
          >
            <span>#</span>
            <span>{L.profChampions}</span>
            <span>{L.games}</span>
            <span>{L.wsWr}</span>
            <span>KDA</span>
            <span>{tr ? "CS/dk" : "CS/min"}</span>
            <span {...textTipProps(tr ? "10. dakika CS farkı (laning)" : "CS diff at 10 (laning)")}>
              {tr ? "Fark@10" : "CSD@10"}
            </span>
            <span>{tr ? "DMG/dk" : "DMG/min"}</span>
            <span>{tr ? "Görüş" : "Vision"}</span>
            <span {...textTipProps(tr ? "Maç içi skor ortalaması (1-10)" : "Average in-game score (1-10)")}>
              {tr ? "Skor" : "Score"}
            </span>
            {(
              [
                ["2X", "Double"],
                ["3X", "Triple"],
                ["4X", "Quadra"],
                ["5X", "Penta"],
              ] as const
            ).map(([x, name]) => (
                <span key={x} {...textTipProps(`${name} kill`)}>
                  {x}
                  <span style={{ display: "block", fontSize: 8.5, letterSpacing: ".03em" }}>
                    {name}
                  </span>
                </span>
              ))}
          </div>

          {view.map((r, i) => {
            const key = r.champion + "|" + r.role;
            const wr = Math.round(r.winrate);
            const mus = matchups[`${r.champion}|${queue}|${activeLane === "ALL" ? "" : activeLane}`];
            // Rol kırılımı henüz kurulmamış eski satırlar `role` alanını boş
            // taşır: liste doğru ama TÜM koridorların birleşimi — söylüyoruz.
            const musUnscoped = activeLane !== "ALL" && !!mus?.length && !mus[0].role;
            return (
              <div key={key} style={{ borderBottom: "1px solid var(--t05)" }}>
                <div
                  className="hover-t03"
                  onClick={() => toggle(r.champion, r.role)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: cols,
                    gap: 8,
                    padding: "12px 18px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ fontWeight: 700, color: "var(--faint)", fontSize: 13 }}>
                    {i + 1}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <div style={{ position: "relative", flex: "none" }}>
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: "50%",
                          background: `${nameColor(r.champion)} url('${championIcon(r.champion)}') center/cover`,
                        }}
                      />
                      {LANE_PATHS[r.role] && (
                        <div
                          {...textTipProps(laneLabel(r.role, lang))}
                          style={{
                            position: "absolute",
                            right: -3,
                            bottom: -3,
                            width: 16,
                            height: 16,
                            borderRadius: "50%",
                            background: "var(--ink)",
                            border: "2px solid var(--card)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "var(--bg)",
                          }}
                        >
                          <svg width="8" height="8" viewBox="0 0 16 16" fill="currentColor">
                            <path d={LANE_PATHS[r.role][0]} />
                            {LANE_PATHS[r.role][1] && (
                              <path d={LANE_PATHS[r.role][1]} opacity=".4" />
                            )}
                          </svg>
                        </div>
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 13.5,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {r.champion}
                      </div>
                      {/* Birden çok koridorda oynanmışsa satır bunu söyler;
                          detay kartın içinde (rol kırılımı tablosu). */}
                      {r.parts.length > 1 && (
                        <div style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 1 }}>
                          {r.parts
                            .slice(0, 3)
                            .map((p) => `${laneLabel(p.role, lang)} ${p.games}`)
                            .join(" · ")}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <div
                      style={{
                        display: "flex",
                        height: 6,
                        borderRadius: 999,
                        overflow: "hidden",
                        background: "var(--t08)",
                        maxWidth: 84,
                      }}
                    >
                      <div style={{ width: `${wr}%`, background: "#7FA98E" }} />
                      <div style={{ flex: 1, background: "#CC9285" }} />
                    </div>
                    <div style={{ marginTop: 4, fontSize: 10.5, color: "var(--faint)" }}>
                      {r.wins}W {r.games - r.wins}L
                    </div>
                  </div>
                  <span
                    style={{
                      fontWeight: 800,
                      fontSize: 13.5,
                      color: wr >= 50 ? "var(--win)" : "var(--loss)",
                    }}
                  >
                    {wr}%
                  </span>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: "var(--sub)" }}>
                      {r.avgDeaths === 0 ? "Perfect" : r.kda.toFixed(2)}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--faint)" }}>
                      {r.avgKills.toFixed(1)} / {r.avgDeaths.toFixed(1)} / {r.avgAssists.toFixed(1)}
                    </div>
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--sub)" }}>
                    {r.cspm.toFixed(1)}
                  </span>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      color:
                        r.avgCsDiff10 == null
                          ? "var(--faint)"
                          : r.avgCsDiff10 >= 0
                            ? "var(--win)"
                            : "var(--loss)",
                    }}
                  >
                    {csd(r.avgCsDiff10)}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--sub)" }}>
                    {Math.round(r.damagePerMin)}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--sub)" }}>
                    {r.visionPerGame.toFixed(0)}
                  </span>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 800,
                      color: r.avgScore != null && r.avgScore >= 6 ? "#BC5A3C" : "var(--sub)",
                    }}
                  >
                    {r.avgScore == null ? "—" : r.avgScore.toFixed(1)}
                  </span>
                  {[r.doubleKills, r.tripleKills, r.quadraKills, r.pentaKills].map((n, mi) => (
                    <span
                      key={mi}
                      style={{
                        fontSize: 12.5,
                        fontWeight: mi === 3 && n > 0 ? 800 : 600,
                        color: mi === 3 && n > 0 ? "#BC5A3C" : n > 0 ? "var(--sub)" : "var(--faint2)",
                      }}
                    >
                      {n}
                    </span>
                  ))}
                </div>

                {open === key && (
                  <div style={{ background: "var(--t03)" }}>
                    {/* Rol kırılımı: birleşik satırın hangi koridordan ne kadar
                        beslendiği. Ortalamalar maç sayısıyla ağırlıklı
                        birleştiği için burada ham satırlar gösterilir. */}
                    {r.parts.length > 1 && (
                      <div style={{ padding: "10px 18px 4px" }}>
                        <div
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            letterSpacing: ".06em",
                            textTransform: "uppercase",
                            color: "var(--faint)",
                            marginBottom: 6,
                          }}
                        >
                          {tr ? "Koridor kırılımı" : "By lane"}
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {r.parts.map((p) => {
                            const pwr = Math.round(p.winrate);
                            return (
                              <div
                                key={p.role}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                  padding: "7px 11px",
                                  borderRadius: 10,
                                  background: "var(--card)",
                                  border: "1px solid var(--t08)",
                                }}
                              >
                                {LANE_PATHS[p.role] && (
                                  <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" style={{ color: "var(--faint)", flex: "none" }}>
                                    <path d={LANE_PATHS[p.role][0]} />
                                    {LANE_PATHS[p.role][1] && <path d={LANE_PATHS[p.role][1]} opacity=".4" />}
                                  </svg>
                                )}
                                <span style={{ fontSize: 11.5 }}>
                                  <span style={{ fontWeight: 700 }}>{laneLabel(p.role, lang)}</span>
                                  <span style={{ color: "var(--faint)" }}>
                                    {" "}
                                    {p.games} {tr ? "maç" : "games"} ·{" "}
                                  </span>
                                  <span style={{ fontWeight: 700, color: pwr >= 50 ? "var(--win)" : "var(--loss)" }}>
                                    {pwr}%
                                  </span>
                                  <span style={{ color: "var(--faint)" }}>
                                    {" "}
                                    · KDA {p.avgDeaths === 0 ? "∞" : p.kda.toFixed(2)} · CS/dk{" "}
                                    {p.cspm.toFixed(1)}
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {!mus && (
                      <div style={{ fontSize: 12, color: "var(--faint)", padding: 12 }}>…</div>
                    )}
                    {musUnscoped && (
                      <div
                        style={{
                          margin: "8px 18px 0",
                          padding: "7px 11px",
                          borderRadius: 9,
                          background: "var(--t05)",
                          fontSize: 11.5,
                          color: "var(--mut)",
                        }}
                      >
                        {tr
                          ? "Bu liste tüm koridorların birleşimi — koridor kırılımı bu oyuncunun eski maçları için henüz kurulmadı."
                          : "This list combines all lanes — the per-lane split hasn't been built for this player's older games yet."}
                      </div>
                    )}
                    {mus && mus.length === 0 && (
                      <div style={{ fontSize: 12, color: "var(--faint)", padding: 12 }}>
                        {tr ? "Koridor rakibi verisi yok" : "No lane-opponent data"}
                      </div>
                    )}
                    {/* Üst tablonun kolon düzeniyle birebir hizalı vs satırları:
                        rakip başına aynı veri seti (maç, kazanma, KDA, CS/dk,
                        Fark@10, DMG/dk, Görüş, Skor ve multikill kolonları). */}
                    {mus &&
                      mus.slice(0, 15).map((mu) => {
                        const mwr = Math.round(mu.winrate);
                        return (
                          <div
                            key={mu.opponent}
                            style={{
                              display: "grid",
                              gridTemplateColumns: cols,
                              gap: 8,
                              alignItems: "center",
                              padding: "8px 18px",
                              borderBottom: "1px solid var(--t05)",
                              fontSize: 12.5,
                            }}
                          >
                            <span style={{ color: "var(--faint)", fontSize: 11, fontWeight: 700 }}>
                              vs
                            </span>
                            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, paddingLeft: 20 }}>
                              <div
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: "50%",
                                  background: `${nameColor(mu.opponent)} url('${championIcon(mu.opponent)}') center/cover`,
                                  flex: "none",
                                }}
                              />
                              <span
                                style={{
                                  fontWeight: 700,
                                  fontSize: 12.5,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {mu.opponent}
                              </span>
                            </div>
                            <span style={{ color: "var(--faint)", fontSize: 11 }}>
                              {mu.wins}W {mu.games - mu.wins}L
                            </span>
                            <span
                              style={{
                                fontWeight: 800,
                                color: mwr >= 50 ? "var(--win)" : "var(--loss)",
                              }}
                            >
                              {mwr}%
                            </span>
                            <div>
                              <div style={{ fontWeight: 800, fontSize: 12.5, color: "var(--sub)" }}>
                                {mu.avgDeaths === 0 ? "Perfect" : mu.kda.toFixed(2)}
                              </div>
                              <div style={{ fontSize: 10, color: "var(--faint)" }}>
                                {mu.avgKills.toFixed(1)} / {mu.avgDeaths.toFixed(1)} /{" "}
                                {mu.avgAssists.toFixed(1)}
                              </div>
                            </div>
                            <span style={{ fontWeight: 600, color: "var(--sub)" }}>
                              {mu.cspm.toFixed(1)}
                            </span>
                            <span
                              style={{
                                fontWeight: 700,
                                color:
                                  mu.avgCsDiff10 == null
                                    ? "var(--faint)"
                                    : mu.avgCsDiff10 >= 0
                                      ? "var(--win)"
                                      : "var(--loss)",
                              }}
                            >
                              {csd(mu.avgCsDiff10)}
                            </span>
                            <span style={{ fontWeight: 600, color: "var(--sub)" }}>
                              {Math.round(mu.damagePerMin)}
                            </span>
                            <span style={{ fontWeight: 600, color: "var(--sub)" }}>
                              {mu.visionPerGame.toFixed(0)}
                            </span>
                            <span
                              style={{
                                fontWeight: 800,
                                color:
                                  mu.avgScore != null && mu.avgScore >= 6
                                    ? "#BC5A3C"
                                    : "var(--sub)",
                              }}
                            >
                              {mu.avgScore == null ? "—" : mu.avgScore.toFixed(1)}
                            </span>
                            {[mu.doubleKills, mu.tripleKills, mu.quadraKills, mu.pentaKills].map(
                              (n, mi) => (
                                  <span
                                    key={mi}
                                    style={{
                                      fontWeight: mi === 3 && n > 0 ? 800 : 600,
                                      color:
                                        mi === 3 && n > 0
                                          ? "#BC5A3C"
                                          : n > 0
                                            ? "var(--sub)"
                                            : "var(--faint2)",
                                    }}
                                  >
                                    {n}
                                  </span>
                                ),
                              )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
