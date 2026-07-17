"use client";

import Link from "next/link";
import { usePrefs } from "@/lib/prefs";
import { tpl } from "@/lib/i18n";
import { championDisplayName, championIcon, laneLabel, nameColor } from "@/lib/ddragon";
import { wrColor, type ChampionStat, type LaneId, type MatchupStat } from "@/lib/champstats";
import { LaneIcon } from "@/components/champions/controls";

// "X vs Y" matchup sayfası (SEO yüzeyi — "ahri vs lux" tarzı aramalar).
// Veri championDetail.matchups'tan gelir; sayfa /counters sekmesinin tersine
// TEK eşleşmeye odaklanır ve veri-tabanlı dürüst bir hüküm verir.

const ROLE_LANE: Record<string, LaneId> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "adc",
  UTILITY: "support",
};

function Portrait({ champ, size }: { champ: string; size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: `${nameColor(champ)} url('${championIcon(champ)}') center/cover`,
        flex: "none",
      }}
    />
  );
}

export default function VsClient({
  name,
  opponent,
  patch,
  rows,
  champStat,
  oppStat,
  otherMatchups,
}: {
  name: string;
  opponent: string;
  patch: string;
  /** Bu şampiyonun rakibe karşı rol kırılımlı satırları (games desc). */
  rows: MatchupStat[];
  champStat: ChampionStat | null;
  oppStat: ChampionStat | null;
  /** İç link envanteri: şampiyonun diğer yüksek örneklemli rakipleri. */
  otherMatchups: MatchupStat[];
}) {
  const { L, lang } = usePrefs();
  const nf = lang === "tr" ? "tr-TR" : "en-US";
  const dName = championDisplayName(name);
  const dOpp = championDisplayName(opponent);

  const total = rows.reduce((s, r) => s + r.games, 0);
  const wins = rows.reduce((s, r) => s + r.wins, 0);
  const wr = total > 0 ? (wins / total) * 100 : 0;
  const main = rows[0];

  const verdict =
    wr >= 51.5
      ? tpl(L.vsVerdictWin, { name: dName })
      : wr <= 48.5
        ? tpl(L.vsVerdictWin, { name: dOpp })
        : L.vsVerdictEven;
  const verdictColor = wr >= 51.5 ? "var(--win)" : wr <= 48.5 ? "var(--loss)" : "var(--sub)";

  const tipKey = wr >= 53 ? L.vsTipFav : wr <= 47 ? L.vsTipUnfav : L.vsTipEven;
  const tip = main
    ? tpl(tipKey, {
        name: dName,
        opp: dOpp,
        wr: wr.toFixed(1),
        games: total.toLocaleString(nf),
        role: laneLabel(main.role, lang),
      })
    : "";

  const statLine = (st: ChampionStat | null) =>
    st
      ? tpl(L.vsSeasonRow, {
          wr: st.winrate.toFixed(1),
          pr: st.pickrate.toFixed(1),
          games: st.games.toLocaleString(nf),
        })
      : "";

  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      {/* back link */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
        <Link
          href={`/lol/champions/${name}`}
          className="hover-accent-pill"
          style={{
            display: "inline-flex",
            fontSize: 13,
            fontWeight: 700,
            color: "var(--faint)",
            padding: "4px 8px",
            borderRadius: 8,
            marginLeft: -8,
            textDecoration: "none",
          }}
        >
          ← {dName}
        </Link>
      </div>

      {/* header: iki portre + h1 */}
      <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Portrait champ={name} size={72} />
          <span className="serif" style={{ fontSize: 26, color: "var(--faint)" }}>
            vs
          </span>
          <Portrait champ={opponent} size={72} />
        </div>
        <div>
          <h1
            className="serif"
            style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}
          >
            {dName} vs {dOpp}
          </h1>
          <div style={{ marginTop: 6, fontSize: 13.5, color: "var(--mut)" }}>
            {tpl(L.vsSubtitle, { patch })}
            {total > 0 && ` · ${total.toLocaleString(nf)} ${L.gamesAnalyzed}`}
          </div>
        </div>
        {total > 0 && (
          <div style={{ marginLeft: "auto", textAlign: "right" }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 26,
                color: wrColor(wr),
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {wr.toFixed(1)}%
            </div>
            <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 1 }}>
              {dName} {tpl(L.vsWinrateVs, { opp: dOpp })}
            </div>
          </div>
        )}
      </div>

      {/* hüküm + ipucu */}
      <div
        style={{
          marginTop: 20,
          padding: "16px 18px",
          borderRadius: 14,
          background: "var(--card)",
          border: "1px solid var(--t08)",
        }}
      >
        <div style={{ fontWeight: 800, fontSize: 15, color: verdictColor }}>{verdict}</div>
        {tip && (
          <p style={{ margin: "8px 0 0", fontSize: 13.5, lineHeight: 1.6, color: "var(--mut)", maxWidth: 780 }}>
            ✦ {tip}
          </p>
        )}
      </div>

      {/* rol kırılımı */}
      {rows.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--faint)", margin: "0 0 10px" }}>
            {L.vsByRole}
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 640 }}>
            {rows.map((r) => (
              <div
                key={r.role}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "10px 14px",
                  borderRadius: 12,
                  background: "var(--card)",
                  border: "1px solid var(--t08)",
                }}
              >
                <LaneIcon lane={ROLE_LANE[r.role] ?? "mid"} size={14} />
                <span style={{ fontSize: 13, fontWeight: 700, width: 90 }}>
                  {laneLabel(r.role, lang)}
                </span>
                <div style={{ flex: 1, height: 6, borderRadius: 999, background: "var(--t07)", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${r.winrate}%`,
                      height: "100%",
                      borderRadius: 999,
                      background: wrColor(r.winrate),
                    }}
                  />
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, color: wrColor(r.winrate), width: 52, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  {r.winrate.toFixed(1)}%
                </span>
                <span style={{ fontSize: 12, color: "var(--faint)", width: 86, textAlign: "right" }}>
                  {r.games.toLocaleString(nf)} {L.games}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* iki şampiyonun yama özeti + derin linkler */}
      <section style={{ marginTop: 26, display: "flex", gap: 14, flexWrap: "wrap" }}>
        {[
          { champ: name, disp: dName, st: champStat },
          { champ: opponent, disp: dOpp, st: oppStat },
        ].map((c) => (
          <div
            key={c.champ}
            style={{
              flex: "1 1 300px",
              padding: "14px 16px",
              borderRadius: 14,
              background: "var(--card)",
              border: "1px solid var(--t08)",
              display: "flex",
              gap: 12,
              alignItems: "center",
            }}
          >
            <Portrait champ={c.champ} size={44} />
            <div style={{ minWidth: 0 }}>
              <Link
                href={`/lol/champions/${c.champ}`}
                className="hover-accent"
                style={{ fontWeight: 700, fontSize: 14.5, color: "var(--ink)", textDecoration: "none" }}
              >
                {c.disp}
              </Link>
              <div style={{ fontSize: 12.5, color: "var(--mut)", marginTop: 3 }}>{statLine(c.st)}</div>
              <div style={{ display: "flex", gap: 12, marginTop: 6, flexWrap: "wrap" }}>
                <Link
                  href={`/lol/champions/${c.champ}`}
                  style={{ fontSize: 12, fontWeight: 700, color: "#BC5A3C", textDecoration: "none" }}
                >
                  {tpl(L.vsFullBuild, { name: c.disp })} →
                </Link>
                <Link
                  href={`/lol/champions/${c.champ}/counters`}
                  style={{ fontSize: 12, fontWeight: 700, color: "#BC5A3C", textDecoration: "none" }}
                >
                  {tpl(L.vsCountersLink, { name: c.disp })} →
                </Link>
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* diğer eşleşmeler (iç link ağı) */}
      {otherMatchups.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--faint)", margin: "0 0 10px" }}>
            {tpl(L.vsOther, { name: dName })}
          </h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {otherMatchups.map((m) => (
              <Link
                key={m.opponent}
                href={`/lol/champions/${name}/vs/${m.opponent}`}
                className="hover-accent-pill"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 12px 6px 6px",
                  borderRadius: 999,
                  background: "var(--card)",
                  border: "1px solid var(--t08)",
                  textDecoration: "none",
                  color: "var(--ink)",
                }}
              >
                <Portrait champ={m.opponent} size={24} />
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                  vs {championDisplayName(m.opponent)}
                </span>
                <span style={{ fontSize: 12, fontWeight: 700, color: wrColor(m.winrate) }}>
                  {m.winrate.toFixed(0)}%
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
