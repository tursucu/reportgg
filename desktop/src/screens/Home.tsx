/** Ana sayfa: arama, canlı istemci durumu, bağlı hesap ve meta özeti. */
import { useMemo } from "react";
import * as ops from "../lib/ops";
import { useQuery } from "../lib/useQuery";
import { champName } from "../lib/dd";
import { num, pct, ROLE_NAMES, TIER_LABELS, timeAgo } from "../lib/format";
import { regionCode } from "../lib/regions";
import { useNav } from "../lib/router";
import { useSession } from "../lib/session";
import SearchBox from "../components/SearchBox";
import { Card, ChampIcon, Loading, SectionLabel, WinRate } from "../components/ui";
import type { Prefs } from "../lib/prefs";
import type { DesktopState } from "../types";

function MetaList({
  title,
  rows,
  metric,
}: {
  title: string;
  rows: ops.ChampionStat[];
  metric: (c: ops.ChampionStat) => React.ReactNode;
}) {
  const { go } = useNav();
  return (
    <Card>
      <SectionLabel>{title}</SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {rows.map((c, i) => (
          <button
            key={`${c.champion}-${c.role}`}
            className="rowline"
            style={{ gap: 9, padding: "5px 6px", borderRadius: 9, width: "100%", textAlign: "left" }}
            onClick={() => go({ k: "champion", name: c.champion, role: c.role })}
          >
            <span style={{ width: 14, color: "var(--faint3)", fontSize: 12 }} className="num">
              {i + 1}
            </span>
            <ChampIcon id={c.champion} size={28} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {champName(c.champion)}
              </div>
              <div style={{ fontSize: 11, color: "var(--faint)" }}>{ROLE_NAMES[c.role] ?? c.role}</div>
            </span>
            {metric(c)}
          </button>
        ))}
      </div>
    </Card>
  );
}

export default function Home({ prefs, live }: { prefs: Prefs; live: DesktopState | null }) {
  const { go } = useNav();
  const { me } = useSession();

  const q = useQuery(
    () => ops.fetchChampionStats({ queue: prefs.queue, tier: prefs.tier, region: prefs.region, role: null }),
    [prefs.queue, prefs.tier, prefs.region],
  );
  const page = q.data?.championStats;

  const { popular, winning, banned } = useMemo(() => {
    const items = page?.items ?? [];
    const sample = items.filter((c) => c.games >= 30);
    return {
      popular: [...items].sort((a, b) => b.pickrate - a.pickrate).slice(0, 5),
      winning: [...sample].sort((a, b) => b.winrate - a.winrate).slice(0, 5),
      // banrate şampiyon düzeyinde bir sayı; championStats satırları rol
      // bazlı olduğu için aynı şampiyon 5 kez düşerdi — tekilleştiriyoruz.
      banned: Object.values(
        items.reduce<Record<string, ops.ChampionStat>>((acc, c) => {
          const cur = acc[c.champion];
          if (!cur || c.games > cur.games) acc[c.champion] = c;
          return acc;
        }, {}),
      )
        .sort((a, b) => b.banrate - a.banrate)
        .slice(0, 5),
    };
  }, [page]);

  const connected = live?.connection === "connected";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ maxWidth: 620, margin: "10px auto 4px", width: "100%", textAlign: "center" }}>
        <h1 className="serif" style={{ fontSize: 28, margin: "0 0 4px" }}>
          Ne aramıştın?
        </h1>
        <p style={{ color: "var(--mut)", margin: "0 0 14px", fontSize: 13.5 }}>
          Oyuncu profili, şampiyon istatistikleri, build ve rünler — hepsi burada.
        </p>
        <div style={{ display: "flex" }}>
          <SearchBox region={prefs.playerRegion} big autoFocus />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Card>
          <SectionLabel>League Client</SectionLabel>
          {connected ? (
            live?.champion ? (
              <div className="rowline" style={{ gap: 12 }}>
                <ChampIcon id={live.champion} size={44} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>
                    {champName(live.champion)}
                    <span className="pill" style={{ marginLeft: 8 }}>
                      {live.locked ? "kilitli" : "seçiliyor"}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                    {live.role ? (ROLE_NAMES[live.role] ?? live.role) : "rol bilinmiyor"}
                    {live.plan ? " · build hazır" : " · build alınıyor…"}
                  </div>
                </div>
                <button className="btn primary sm" onClick={() => go({ k: "live" })}>
                  Aç
                </button>
              </div>
            ) : (
              <div className="rowline" style={{ gap: 12 }}>
                <span
                  style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--win)", flex: "none" }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{live?.summoner ?? "Bağlı"}</div>
                  <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                    Faz: {live?.phase || "None"} — şampiyon seçimi bekleniyor.
                  </div>
                </div>
                <button className="btn sm" onClick={() => go({ k: "live" })}>
                  Oyun ekranı
                </button>
              </div>
            )
          ) : (
            <div className="rowline" style={{ gap: 12 }}>
              <span
                style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--faint2)", flex: "none" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: "var(--sub)" }}>İstemci bekleniyor</div>
                <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                  League Client açıldığında rün aktarımı kendiliğinden devreye girer.
                </div>
              </div>
              <button className="btn sm" onClick={() => go({ k: "live" })}>
                Tanılama
              </button>
            </div>
          )}
        </Card>

        <Card>
          <SectionLabel>Hesabım</SectionLabel>
          {me?.account ? (
            <div className="rowline" style={{ gap: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>
                  {me.account.gameName}
                  <span style={{ color: "var(--faint)", fontWeight: 400 }}>#{me.account.tagLine}</span>
                </div>
                <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                  {regionCode(me.account.region)} · doğrulanmış hesap
                </div>
              </div>
              <button
                className="btn sm"
                onClick={() =>
                  go({
                    k: "player",
                    gameName: me.account!.gameName,
                    tagLine: me.account!.tagLine,
                    region: me.account!.region,
                  })
                }
              >
                Profilim
              </button>
            </div>
          ) : (
            <div className="rowline" style={{ gap: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: "var(--sub)" }}>Riot hesabın bağlı değil</div>
                <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                  Profil simgesiyle doğrula — şifre istenmez, tek tık uzağa gelsin.
                </div>
              </div>
              <button className="btn sm" onClick={() => go({ k: "account" })}>
                Bağla
              </button>
            </div>
          )}
        </Card>
      </div>

      <div className="rowline" style={{ justifyContent: "space-between" }}>
        <SectionLabel style={{ marginBottom: 0 }}>
          Meta özeti
          {page && (
            <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--sub)", marginLeft: 8 }}>
              yama {page.patch} · {TIER_LABELS[page.tier] ?? page.tier} · {num(page.totalMatches)} maç
              {page.updatedAt ? ` · ${timeAgo(Date.parse(page.updatedAt))}` : ""}
            </span>
          )}
        </SectionLabel>
        <button className="btn ghost sm" onClick={() => go({ k: "champions" })}>
          Tüm şampiyonlar →
        </button>
      </div>

      {q.loading && <Loading />}
      {!q.loading && page && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
          <MetaList
            title="En çok seçilen"
            rows={popular}
            metric={(c) => <span className="num" style={{ fontWeight: 700 }}>{pct(c.pickrate)}</span>}
          />
          <MetaList title="En yüksek kazanma (30+ maç)" rows={winning} metric={(c) => <WinRate value={c.winrate} />} />
          <MetaList
            title="En çok yasaklanan"
            rows={banned}
            metric={(c) => <span className="num" style={{ fontWeight: 700 }}>{pct(c.banrate)}</span>}
          />
        </div>
      )}
    </div>
  );
}
