/** Oyuncu profili — web'deki /lol/<bölge>/<Ad-Tag> ekranının masaüstü hali. */
import { useState } from "react";
import * as ops from "../lib/ops";
import type { MatchRow, Participant } from "../lib/ops";
import { useQuery } from "../lib/useQuery";
import { champName } from "../lib/dd";
import { dec, duration, num, pct, queueShort, ROLE_NAMES, timeAgo, tierLabel, wr } from "../lib/format";
import { regionCode } from "../lib/regions";
import { useNav } from "../lib/router";
import {
  Card,
  ChampIcon,
  Empty,
  ErrorNote,
  ItemIcon,
  Loading,
  PerkIcon,
  ProfileIcon,
  RankEmblem,
  SectionLabel,
  SpellIcon,
  WinRate,
  WrBar,
} from "../components/ui";

const QUEUE_LABEL: Record<string, string> = {
  RANKED_SOLO_5x5: "Tekli/İkili",
  RANKED_FLEX_SR: "Esnek",
  RANKED_PREMADE_5x5: "Takım",
};

function RankCard({ e }: { e: ops.LeagueEntry }) {
  const total = e.wins + e.losses;
  return (
    <div className="rowline" style={{ gap: 11, padding: "9px 0" }}>
      <RankEmblem tier={e.tier} size={42} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11.5, color: "var(--mut)", fontWeight: 700 }}>
          {QUEUE_LABEL[e.queueType] ?? e.queueType}
        </div>
        <div className="serif" style={{ fontSize: 15 }}>
          {tierLabel(e.tier, e.rank)}
        </div>
        <div style={{ fontSize: 12, color: "var(--mut)" }} className="num">
          {num(e.leaguePoints)} LP · {e.wins}G {e.losses}M ·{" "}
          <span style={{ color: "var(--sub)" }}>{pct(wr(e.wins, total), 0)}</span>
        </div>
      </div>
    </div>
  );
}

function MatchRowView({ m, puuid }: { m: MatchRow; puuid: string }) {
  const [open, setOpen] = useState(false);
  const me: Participant | null = m.subject ?? m.participants.find((p) => p.puuid === puuid) ?? null;
  if (!me) return null;
  const win = me.win;
  const score = me.phaseScore?.total ?? me.mvpScore ?? null;

  return (
    <div
      className="card"
      style={{
        padding: 0,
        overflow: "hidden",
        borderLeft: `3px solid ${win ? "var(--win)" : "var(--loss)"}`,
        background: win ? "var(--win-pill)" : "var(--coach-bg)",
      }}
    >
      <div
        className="rowline"
        style={{ gap: 11, padding: "11px 13px", cursor: "pointer" }}
        onClick={() => setOpen((v) => !v)}
      >
        <div style={{ width: 104, flex: "none" }}>
          <div style={{ fontWeight: 700, fontSize: 12.5, color: win ? "var(--win)" : "var(--loss)" }}>
            {win ? "Galibiyet" : "Mağlubiyet"}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--mut)", whiteSpace: "nowrap" }}>
            {queueShort(m.queueId)}
          </div>
          <div className="num" style={{ fontSize: 11.5, color: "var(--faint)", whiteSpace: "nowrap" }}>
            {duration(m.gameDurationSec)} · {timeAgo(m.gameEndTs)}
          </div>
        </div>

        <div className="rowline" style={{ gap: 7, flex: "none" }}>
          <div style={{ position: "relative" }}>
            <ChampIcon id={me.championName} size={42} />
            <span
              className="num"
              style={{
                position: "absolute",
                right: -3,
                bottom: -3,
                background: "var(--bg)",
                borderRadius: "50%",
                width: 18,
                height: 18,
                fontSize: 10.5,
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {me.champLevel}
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <SpellIcon id={me.spell1Id} size={19} />
            <SpellIcon id={me.spell2Id} size={19} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <PerkIcon id={me.keystoneId} size={19} />
            <PerkIcon id={me.subStyleId} size={19} />
          </div>
        </div>

        <div style={{ width: 100, flex: "none" }}>
          <div className="num serif" style={{ fontSize: 15, whiteSpace: "nowrap" }}>
            {me.kills} / <span style={{ color: "var(--loss)" }}>{me.deaths}</span> / {me.assists}
          </div>
          <div className="num" style={{ fontSize: 11.5, color: "var(--mut)" }}>
            {dec(me.deaths === 0 ? me.kills + me.assists : (me.kills + me.assists) / me.deaths)} KDA
          </div>
        </div>

        <div style={{ width: 88, flex: "none", fontSize: 11, color: "var(--mut)" }} className="num">
          <div>{me.cs} CS ({dec(me.cspm, 1)}/dk)</div>
          <div>{num(me.damageToChampions)} hasar</div>
          <div>{me.visionScore} görüş</div>
        </div>

        <div style={{ display: "flex", gap: 3, flex: "none" }}>
          {Array.from({ length: 7 }, (_, i) => (
            <ItemIcon key={i} id={me.items[i] ?? 0} size={22} />
          ))}
        </div>

        <div style={{ marginLeft: "auto", textAlign: "right", flex: "none" }}>
          {score !== null && (
            <div className="serif num" style={{ fontSize: 18 }}>
              {dec(score, 1)}
              <span style={{ fontSize: 10.5, color: "var(--faint)" }}>/10</span>
            </div>
          )}
          {me.lp && (
            <div
              className="num"
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: (me.lp.diff ?? 0) >= 0 ? "var(--win)" : "var(--loss)",
              }}
            >
              {me.lp.diff !== null ? `${me.lp.diff > 0 ? "+" : ""}${me.lp.diff} LP` : me.lp.promoted ? "Yükseldi" : "Düştü"}
            </div>
          )}
          {me.teamPosition && (
            <div style={{ fontSize: 11, color: "var(--faint)" }}>
              {ROLE_NAMES[me.teamPosition] ?? me.teamPosition}
            </div>
          )}
        </div>
      </div>

      {open && (
        <div style={{ background: "var(--card)", padding: "10px 14px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          {[100, 200].map((teamId) => (
            <div key={teamId}>
              <div className="section-label" style={{ marginBottom: 5 }}>
                {teamId === 100 ? "Mavi takım" : "Kırmızı takım"}
              </div>
              {m.participants
                .filter((p) => p.teamId === teamId)
                .map((p) => (
                  <div
                    key={p.puuid}
                    className="rowline"
                    style={{
                      gap: 7,
                      padding: "3px 5px",
                      borderRadius: 7,
                      background: p.puuid === puuid ? "var(--t07)" : undefined,
                    }}
                  >
                    <ChampIcon id={p.championName} size={20} />
                    <span
                      style={{
                        fontSize: 12,
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {p.gameName || "—"}
                    </span>
                    <span className="num" style={{ fontSize: 11.5, color: "var(--mut)" }}>
                      {p.kills}/{p.deaths}/{p.assists}
                    </span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Player({
  gameName,
  tagLine,
  region,
}: {
  gameName: string;
  tagLine: string;
  region: string;
}) {
  const { go } = useNav();
  const [count, setCount] = useState(10);
  const [queueFilter, setQueueFilter] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const q = useQuery(
    () => ops.fetchPlayer({ gameName, tagLine, region, top: count, skip: 0, queueId: queueFilter }),
    [gameName, tagLine, region, count, queueFilter],
  );

  const res = q.data?.player;
  const p = res?.player ?? null;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await ops.updateSummoner(gameName, tagLine, region);
    } catch {
      // Cooldown/ağ hatası — kullanıcıyı engellemez, tabloyu yine tazeleriz.
    }
    setRefreshing(false);
    q.reload();
  };

  if (q.loading && !p) return <Loading label={`${gameName}#${tagLine} yükleniyor…`} />;
  if (q.error) return <ErrorNote error={q.error} retry={q.reload} />;
  if (res?.error) {
    return (
      <Empty
        title={res.error.code === "PLAYER_NOT_FOUND" ? "Oyuncu bulunamadı" : res.error.message}
        hint={
          <>
            {gameName}#{tagLine} · {regionCode(region)} — bölgeyi doğru seçtiğinden emin ol.
          </>
        }
      />
    );
  }
  if (!p) return <Empty title="Veri yok" />;

  const solo = p.profile.leagueEntries.find((e) => e.queueType === "RANKED_SOLO_5x5");
  const topChamps = [...p.championStats].sort((a, b) => b.games - a.games).slice(0, 8);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Card>
        <div className="rowline" style={{ gap: 15 }}>
          <ProfileIcon id={p.profile.profileIconId} size={64} />
          <div style={{ minWidth: 0 }}>
            <h1 className="page-title" style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
              {p.profile.gameName}
              <span style={{ color: "var(--faint)", fontSize: 17, fontWeight: 400 }}>#{p.profile.tagLine}</span>
            </h1>
            <div className="rowline" style={{ gap: 8, marginTop: 5, flexWrap: "wrap" }}>
              <span className="pill">{regionCode(p.profile.region)}</span>
              <span className="pill">Seviye {p.profile.summonerLevel}</span>
              {p.ladderRank && (
                <span className="pill accent">
                  Ladder #{num(p.ladderRank.position)} / {num(p.ladderRank.total)}
                </span>
              )}
              {solo && <span className="pill">{tierLabel(solo.tier, solo.rank)}</span>}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 5 }}>
              Son güncelleme: {timeAgo(Date.parse(p.profile.updatedAt))}
            </div>
          </div>
          <button className="btn sm" style={{ marginLeft: "auto" }} onClick={refresh} disabled={refreshing}>
            {refreshing && <span className="spin" />}
            Yenile
          </button>
        </div>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "276px 1fr", gap: 14, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Card>
            <SectionLabel>Dereceler</SectionLabel>
            {p.profile.leagueEntries.length === 0 && (
              <span style={{ color: "var(--mut)" }}>Bu sezon dereceli oynanmamış.</span>
            )}
            {p.profile.leagueEntries.map((e, i) => (
              <div key={e.queueType}>
                {i > 0 && <div className="divider" />}
                <RankCard e={e} />
              </div>
            ))}
          </Card>

          <Card>
            <SectionLabel>Sezon şampiyonları</SectionLabel>
            {topChamps.length === 0 && <span style={{ color: "var(--mut)" }}>Veri yok.</span>}
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {topChamps.map((c) => (
                <button
                  key={`${c.champion}-${c.role}`}
                  className="rowline"
                  style={{ gap: 9, width: "100%", textAlign: "left" }}
                  onClick={() => go({ k: "champion", name: c.champion, role: c.role || null })}
                >
                  <ChampIcon id={c.champion} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {champName(c.champion)}
                    </div>
                    <div className="num" style={{ fontSize: 11.5, color: "var(--mut)" }}>
                      {c.games} maç · KDA {dec(c.kda)}
                      {c.role ? ` · ${ROLE_NAMES[c.role] ?? c.role}` : ""}
                    </div>
                    <WrBar value={c.winrate} />
                  </div>
                  <WinRate value={c.winrate} />
                </button>
              ))}
            </div>
          </Card>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="rowline" style={{ justifyContent: "space-between" }}>
            <SectionLabel style={{ marginBottom: 0 }}>Maç geçmişi</SectionLabel>
            <div className="seg">
              {[
                { v: null, l: "Tümü" },
                { v: 420, l: "Tekli/İkili" },
                { v: 440, l: "Esnek" },
                { v: 450, l: "ARAM" },
              ].map((o) => (
                <button
                  key={String(o.v)}
                  className={queueFilter === o.v ? "on" : ""}
                  onClick={() => setQueueFilter(o.v)}
                >
                  {o.l}
                </button>
              ))}
            </div>
          </div>

          {p.matches.items.length === 0 && (
            <Empty title="Kayıtlı maç yok" hint="Profili yenile — maçlar arka planda indirilir." />
          )}
          {p.matches.items.map((m) => (
            <MatchRowView key={m.matchId} m={m} puuid={p.profile.puuid} />
          ))}

          {p.matches.hasNext && (
            <button className="btn" onClick={() => setCount((c) => c + 10)} disabled={q.loading}>
              {q.loading && <span className="spin" />}
              Daha fazla
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
