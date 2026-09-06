/**
 * Şampiyon detayı — web'deki build workbench'in masaüstü karşılığı.
 *
 * Not: `starterItems` satırlarında `wins` her zaman 0 gelir (backend yalnız
 * alım sayısı tutuyor); o kolonda kazanma oranı GÖSTERİLMEZ — uydurma sayı
 * basmaktansa maç sayısını yazarız.
 */
import { useMemo, useState } from "react";
import * as ops from "../lib/ops";
import type { ChampionDetail as Detail } from "../lib/ops";
import { useQuery } from "../lib/useQuery";
import { champMeta, champName, championLoading } from "../lib/dd";
import { ROLE_NAMES, dec, num, pct, wr } from "../lib/format";
import { useNav } from "../lib/router";
import {
  Card,
  ChampIcon,
  ErrorNote,
  ItemIcon,
  Loading,
  PerkIcon,
  SectionLabel,
  ShardIcon,
  SpellIcon,
  TierPill,
  WinRate,
} from "../components/ui";
import type { Prefs } from "../lib/prefs";

const SKILL_LETTERS = ["", "Q", "W", "E", "R"];

function SkillOrder({ detail }: { detail: Detail }) {
  // Her seviyede en çok basılan yetenek — beraberlikte düşük slot kazanır.
  const perLevel = new Map<number, { slot: number; games: number }>();
  for (const s of detail.skillLevels) {
    const cur = perLevel.get(s.level);
    if (!cur || s.games > cur.games) perLevel.set(s.level, { slot: s.slot, games: s.games });
  }
  const levels = Array.from({ length: 18 }, (_, i) => i + 1);
  const maxOrder = detail.maxOrders[0];

  return (
    <div>
      <SectionLabel>
        Yetenek sırası
        {maxOrder && (
          <span style={{ marginLeft: 8, color: "var(--sub)", textTransform: "none", letterSpacing: 0 }}>
            {maxOrder.slots.map((s) => SKILL_LETTERS[s]).join(" › ")} ({maxOrder.games} maç)
          </span>
        )}
      </SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(18, 1fr)", gap: 3 }}>
        {levels.map((lv) => {
          const hit = perLevel.get(lv);
          return (
            <div key={lv} style={{ textAlign: "center" }}>
              <div style={{ fontSize: 9.5, color: "var(--faint2)", marginBottom: 2 }}>{lv}</div>
              <div
                title={hit ? `${hit.games} maç` : "veri yok"}
                style={{
                  height: 22,
                  borderRadius: 6,
                  background: hit ? (hit.slot === 4 ? "var(--accent)" : "var(--t10)") : "var(--t04)",
                  color: hit ? (hit.slot === 4 ? "#fbf9f4" : "var(--ink)") : "var(--faint3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                {hit ? SKILL_LETTERS[hit.slot] : "·"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RunePage({ detail }: { detail: Detail }) {
  const page = detail.runePages[0];
  const shards = detail.statShards[0];
  if (!page) return <div style={{ color: "var(--mut)" }}>Bu kesitte rün verisi yok.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="rowline" style={{ justifyContent: "space-between" }}>
        <SectionLabel style={{ marginBottom: 0 }}>En popüler rün sayfası</SectionLabel>
        <WinRate value={wr(page.wins, page.games)} games={page.games} />
      </div>
      <div className="rowline" style={{ gap: 12, alignItems: "flex-start" }}>
        <PerkIcon id={page.primaryStyle} size={22} />
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          {page.primary.map((p, i) => (
            <PerkIcon key={`${p}-${i}`} id={p} size={i === 0 ? 38 : 27} />
          ))}
        </div>
      </div>
      <div className="rowline" style={{ gap: 12 }}>
        <PerkIcon id={page.subStyle} size={22} />
        <div style={{ display: "flex", gap: 7 }}>
          {page.secondary.map((p, i) => (
            <PerkIcon key={`${p}-${i}`} id={p} size={27} />
          ))}
        </div>
      </div>
      {shards && (
        <div className="rowline" style={{ gap: 12 }}>
          <span style={{ width: 22, textAlign: "center", color: "var(--faint)", fontSize: 11 }}>±</span>
          <div style={{ display: "flex", gap: 7 }}>
            <ShardIcon id={shards.offense} />
            <ShardIcon id={shards.flex} />
            <ShardIcon id={shards.defense} />
          </div>
          <span style={{ color: "var(--faint)", fontSize: 12 }}>{shards.games} maç</span>
        </div>
      )}

      {detail.runePages.length > 1 && (
        <>
          <div className="divider" />
          <SectionLabel style={{ marginBottom: 4 }}>Diğer sayfalar</SectionLabel>
          {detail.runePages.slice(1, 4).map((p, i) => (
            <div key={i} className="rowline" style={{ gap: 8 }}>
              <PerkIcon id={p.primary[0]} size={24} />
              <PerkIcon id={p.subStyle} size={17} />
              <span style={{ marginLeft: "auto" }}>
                <WinRate value={wr(p.wins, p.games)} games={p.games} />
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function BuildBlock({ detail }: { detail: Detail }) {
  const core = detail.buildOrders[0];
  const slot4 = detail.itemSlots.filter((s) => s.slot === 4).slice(0, 4);
  const slot5 = detail.itemSlots.filter((s) => s.slot === 5).slice(0, 4);
  const slot6 = detail.itemSlots.filter((s) => s.slot === 6).slice(0, 4);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <SectionLabel>Başlangıç</SectionLabel>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {detail.starterItems.slice(0, 5).map((it) => (
            <div key={it.itemId} style={{ textAlign: "center" }}>
              <ItemIcon id={it.itemId} size={30} />
              <div style={{ fontSize: 10.5, color: "var(--faint)" }}>{num(it.games)}</div>
            </div>
          ))}
          {detail.starterItems.length === 0 && <span style={{ color: "var(--mut)" }}>Veri yok</span>}
        </div>
      </div>

      <div>
        <SectionLabel>
          Çekirdek sıralama
          {core && (
            <span style={{ marginLeft: 8, textTransform: "none", letterSpacing: 0, color: "var(--sub)" }}>
              {pct(wr(core.wins, core.games))} · {core.games} maç
            </span>
          )}
        </SectionLabel>
        {core ? (
          <div className="rowline" style={{ gap: 6 }}>
            {core.items.map((id, i) => (
              <span key={`${id}-${i}`} className="rowline" style={{ gap: 6 }}>
                {i > 0 && <span style={{ color: "var(--faint3)" }}>›</span>}
                <ItemIcon id={id} size={34} />
              </span>
            ))}
          </div>
        ) : (
          <span style={{ color: "var(--mut)" }}>Timeline verisi henüz yok.</span>
        )}
      </div>

      {[
        { label: "4. eşya", rows: slot4 },
        { label: "5. eşya", rows: slot5 },
        { label: "6. eşya", rows: slot6 },
      ]
        .filter((g) => g.rows.length > 0)
        .map((g) => (
          <div key={g.label}>
            <SectionLabel>{g.label}</SectionLabel>
            <div style={{ display: "flex", gap: 10 }}>
              {g.rows.map((s) => (
                <div key={s.itemId} style={{ textAlign: "center" }}>
                  <ItemIcon id={s.itemId} size={30} />
                  <div style={{ fontSize: 10.5, color: "var(--faint)" }}>{pct(wr(s.wins, s.games), 0)}</div>
                </div>
              ))}
            </div>
          </div>
        ))}

      {detail.buildOrders.length > 1 && (
        <div>
          <SectionLabel>Diğer sıralamalar</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {detail.buildOrders.slice(1, 4).map((b, i) => (
              <div key={i} className="rowline" style={{ gap: 5 }}>
                {b.items.map((id, k) => (
                  <ItemIcon key={`${id}-${k}`} id={id} size={24} />
                ))}
                <span style={{ marginLeft: "auto" }}>
                  <WinRate value={wr(b.wins, b.games)} games={b.games} />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChampionDetail({
  name,
  initialRole,
  prefs,
}: {
  name: string;
  initialRole?: string | null;
  prefs: Prefs;
}) {
  const { go } = useNav();
  const [role, setRole] = useState<string | null>(initialRole ?? null);

  const q = useQuery(
    () =>
      ops.fetchChampionDetail({
        champion: name,
        queue: prefs.queue,
        tier: prefs.tier,
        region: prefs.region,
        role,
      }),
    [name, prefs.queue, prefs.tier, prefs.region, role],
  );

  const detail = q.data?.championDetail;
  const meta = champMeta(name);

  const { best, worst } = useMemo(() => {
    const rows = (detail?.matchups ?? []).filter((m) => m.games >= 10);
    const sorted = [...rows].sort((a, b) => b.winrate - a.winrate);
    return { best: sorted.slice(0, 6), worst: sorted.slice(-6).reverse() };
  }, [detail]);

  const activeRole = detail?.roles.find((r) => r.role === role) ?? detail?.roles[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Card pad={0} style={{ overflow: "hidden" }}>
        <div style={{ position: "relative", height: 132 }}>
          <img
            src={championLoading(name)}
            alt=""
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center 22%",
              opacity: 0.34,
            }}
            onError={(e) => (e.currentTarget.style.display = "none")}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(90deg, var(--card) 22%, transparent 90%)",
            }}
          />
          <div
            style={{
              position: "relative",
              padding: "20px 22px",
              display: "flex",
              gap: 15,
              alignItems: "center",
              height: "100%",
            }}
          >
            <ChampIcon id={name} size={62} />
            <div>
              <h1 className="page-title">{champName(name)}</h1>
              <div style={{ color: "var(--mut)", fontSize: 13 }}>
                {meta?.title ?? ""}
                {meta?.tags?.length ? ` · ${meta.tags.join(", ")}` : ""}
              </div>
              {detail && (
                <div className="rowline" style={{ gap: 8, marginTop: 7 }}>
                  <TierPill tier={detail.tier.replace("+", "")} />
                  <span className="pill">Yama {detail.patch}</span>
                  {activeRole && (
                    <span className="pill">
                      {pct(activeRole.winrate)} WR · {num(activeRole.games)} maç
                    </span>
                  )}
                  <span className="pill">{num(detail.timelineGames)} timeline</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {detail && detail.roles.length > 0 && (
          <div style={{ padding: "10px 22px", borderTop: "1px solid var(--t06)" }}>
            <div className="seg">
              <button className={role === null ? "on" : ""} onClick={() => setRole(null)}>
                Tüm roller
              </button>
              {detail.roles.map((r) => (
                <button key={r.role} className={role === r.role ? "on" : ""} onClick={() => setRole(r.role)}>
                  {ROLE_NAMES[r.role] ?? r.role}
                  <span style={{ color: "var(--faint)", marginLeft: 6, fontSize: 11.5 }}>
                    {pct(r.pickrate, 1)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {q.loading && <Loading />}
      {q.error && <ErrorNote error={q.error} retry={q.reload} />}

      {detail && !q.loading && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(230px, 0.85fr) 1.15fr 1fr", gap: 14, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Card>
              <RunePage detail={detail} />
            </Card>
            <Card>
              <SectionLabel>Sihirdar büyüleri</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {detail.spells.slice(0, 3).map((s, i) => (
                  <div key={i} className="rowline">
                    <SpellIcon id={s.spell1} size={26} />
                    <SpellIcon id={s.spell2} size={26} />
                    <span style={{ marginLeft: "auto" }}>
                      <WinRate value={wr(s.wins, s.games)} games={s.games} />
                    </span>
                  </div>
                ))}
                {detail.spells.length === 0 && <span style={{ color: "var(--mut)" }}>Veri yok</span>}
              </div>
            </Card>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Card>
              <BuildBlock detail={detail} />
            </Card>
            <Card>
              <SkillOrder detail={detail} />
            </Card>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Card>
              <SectionLabel>Eşleşmeler (min 10 maç)</SectionLabel>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div>
                  <div style={{ fontSize: 11.5, color: "var(--win)", fontWeight: 700, marginBottom: 6 }}>
                    Güçlü
                  </div>
                  {best.map((m) => (
                    <button
                      key={`b-${m.opponent}`}
                      className="rowline"
                      style={{ gap: 7, padding: "3px 0", width: "100%" }}
                      onClick={() => go({ k: "champion", name: m.opponent })}
                    >
                      <ChampIcon id={m.opponent} size={22} />
                      <span style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {champName(m.opponent)}
                      </span>
                      <span className="num" style={{ marginLeft: "auto", color: "var(--win)", fontSize: 12 }}>
                        {pct(m.winrate, 0)}
                      </span>
                    </button>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 11.5, color: "var(--loss)", fontWeight: 700, marginBottom: 6 }}>
                    Zayıf
                  </div>
                  {worst.map((m) => (
                    <button
                      key={`w-${m.opponent}`}
                      className="rowline"
                      style={{ gap: 7, padding: "3px 0", width: "100%" }}
                      onClick={() => go({ k: "champion", name: m.opponent })}
                    >
                      <ChampIcon id={m.opponent} size={22} />
                      <span style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {champName(m.opponent)}
                      </span>
                      <span className="num" style={{ marginLeft: "auto", color: "var(--loss)", fontSize: 12 }}>
                        {pct(m.winrate, 0)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              {best.length === 0 && <span style={{ color: "var(--mut)" }}>Yeterli eşleşme örneklemi yok.</span>}
            </Card>

            <Card>
              <SectionLabel>En iyi oyuncular</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {detail.topPlayers.map((p) => (
                  <button
                    key={p.puuid}
                    className="rowline"
                    style={{ gap: 9, padding: "5px 6px", borderRadius: 9, width: "100%", textAlign: "left" }}
                    onClick={() =>
                      go({ k: "player", gameName: p.gameName, tagLine: p.tagLine, region: p.region })
                    }
                  >
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{p.gameName}</span>
                      <span style={{ color: "var(--faint)", fontSize: 12 }}>#{p.tagLine}</span>
                      <div style={{ fontSize: 11.5, color: "var(--mut)" }}>
                        {num(p.games)} maç · KDA {dec(p.kda)}
                      </div>
                    </span>
                    <WinRate value={p.winrate} />
                  </button>
                ))}
                {detail.topPlayers.length === 0 && (
                  <span style={{ color: "var(--mut)" }}>Henüz oyuncu verisi yok.</span>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
