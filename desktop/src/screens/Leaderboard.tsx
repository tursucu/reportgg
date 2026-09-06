/** Bölge liderlik tablosu (Challenger → Master). İsim yalnız profili
 *  görülmüş oyuncularda dolu — ladder puuid bazlı, bunu ekranda söylüyoruz. */
import { useState } from "react";
import * as ops from "../lib/ops";
import { useQuery } from "../lib/useQuery";
import { num, pct, wr } from "../lib/format";
import { REGIONS } from "../lib/regions";
import { useNav } from "../lib/router";
import { Card, ErrorNote, Loading, TierPill, WinRate } from "../components/ui";
import type { Prefs } from "../lib/prefs";

export default function Leaderboard({ prefs, setPrefs }: { prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }) {
  const { go } = useNav();
  const [queue, setQueue] = useState("RANKED_SOLO_5x5");
  const region = prefs.playerRegion;

  const q = useQuery(() => ops.fetchLeaderboard(region, queue, 100), [region, queue]);
  const rows = q.data?.leaderboard ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="rowline" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 className="page-title">Liderlik tablosu</h1>
          <div style={{ color: "var(--mut)", fontSize: 13, marginTop: 3 }}>
            Takip edilen ladder'ın en yüksek LP'li oyuncuları.
          </div>
        </div>
        <div className="rowline" style={{ gap: 8 }}>
          <select value={queue} onChange={(e) => setQueue(e.target.value)} style={{ width: 150 }}>
            <option value="RANKED_SOLO_5x5">Tekli/İkili</option>
            <option value="RANKED_FLEX_SR">Esnek</option>
          </select>
          <select
            value={region}
            onChange={(e) => setPrefs({ playerRegion: e.target.value })}
            style={{ width: 190 }}
          >
            {REGIONS.map((r) => (
              <option key={r.platform} value={r.platform}>
                {r.code} — {r.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <Card pad={0} style={{ overflow: "hidden" }}>
        {q.loading && <Loading />}
        {q.error && (
          <div style={{ padding: 16 }}>
            <ErrorNote error={q.error} retry={q.reload} />
          </div>
        )}
        {!q.loading && !q.error && (
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 52 }}>#</th>
                <th className="left">Oyuncu</th>
                <th style={{ width: 150 }}>Kademe</th>
                <th style={{ width: 84 }}>LP</th>
                <th style={{ width: 110 }}>G / M</th>
                <th style={{ width: 92 }}>Kazanma</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const known = !!r.gameName;
                return (
                  <tr
                    key={r.puuid}
                    className={known ? "click" : undefined}
                    onClick={() =>
                      known &&
                      go({ k: "player", gameName: r.gameName!, tagLine: r.tagLine ?? "", region })
                    }
                  >
                    <td style={{ color: "var(--faint)" }} className="num">
                      {r.position}
                    </td>
                    <td className="left">
                      {known ? (
                        <span style={{ fontWeight: 600 }}>
                          {r.gameName}
                          <span style={{ color: "var(--faint)", fontWeight: 400 }}>#{r.tagLine}</span>
                        </span>
                      ) : (
                        <span style={{ color: "var(--faint3)" }} title="Bu oyuncunun kimliği henüz çözülmedi">
                          İsim çözülmedi
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <TierPill tier={r.tier} rank={r.division} />
                    </td>
                    <td className="num">{num(r.leaguePoints)}</td>
                    <td className="num" style={{ color: "var(--mut)" }}>
                      {r.wins} / {r.losses}
                    </td>
                    <td>
                      <WinRate value={wr(r.wins, r.wins + r.losses)} />
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--mut)", padding: 30 }}>
                    Bu bölge için ladder verisi henüz yok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
        {rows.length > 0 && `${rows.length} satır · ortalama kazanma ${pct(
          rows.reduce((s, r) => s + wr(r.wins, r.wins + r.losses), 0) / rows.length,
        )}`}
      </div>
    </div>
  );
}
