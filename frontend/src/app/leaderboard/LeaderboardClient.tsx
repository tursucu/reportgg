"use client";

/**
 * Leaderboard — the tracked ladder's top players (design handoff "Leaderboard"
 * screen). Rows come from the crawler's ladder collection; names are only
 * known for players whose profile has been seen at least once — the rest show
 * a masked id until their identity resolves.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { op, type LeaderboardRow } from "@/lib/graphql";
import { usePrefs } from "@/lib/prefs";
import { REGIONS } from "@/lib/regions";
import { rankCrest, tierLabel } from "@/lib/ddragon";
import { riotIdToSlug } from "@/lib/riotid";

export default function LeaderboardClient({
  initial,
}: {
  initial: LeaderboardRow[] | null;
}) {
  const { L, lang } = usePrefs();
  const router = useRouter();
  const [platform, setPlatform] = useState("euw1");
  const [rows, setRows] = useState<LeaderboardRow[] | null>(initial);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    let alive = true;
    setRows(null);
    op<{ leaderboard: LeaderboardRow[] }>("leaderboardTop", { r: platform, n: 100 })
      .then((d) => {
        if (alive) setRows(d.leaderboard);
      })
      .catch(() => {
        if (alive) setRows([]);
      });
    return () => {
      alive = false;
    };
  }, [platform]);

  const grid = "56px 1fr 190px 90px 110px";
  const locale = lang === "tr" ? "tr-TR" : "en-US";

  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "34px 24px 80px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <span style={{ fontFamily: "var(--font-lora), serif", fontSize: 27, fontWeight: 600 }}>
          {L.leaderboard}
        </span>
        <span style={{ fontSize: 13, color: "var(--faint)" }}>
          {REGIONS.find((r) => r.platform === platform)?.code} · {L.boardSub}
        </span>
      </div>

      <div style={{ marginTop: 16, display: "flex", gap: 6, flexWrap: "wrap" }}>
        {REGIONS.map((r) => (
          <div
            key={r.platform}
            onClick={() => setPlatform(r.platform)}
            style={{
              padding: "6px 14px",
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 800,
              cursor: "pointer",
              background: platform === r.platform ? "var(--ink)" : "var(--card)",
              color: platform === r.platform ? "var(--bg)" : "var(--sub)",
              border: `1px solid ${platform === r.platform ? "var(--ink)" : "var(--t12)"}`,
            }}
          >
            {r.code}
          </div>
        ))}
      </div>

      <div
        style={{
          marginTop: 20,
          background: "var(--card)",
          border: "1px solid var(--t08)",
          borderRadius: 16,
          overflow: "hidden",
        }}
      >
        <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 640 }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: grid,
                gap: 8,
                padding: "12px 20px",
                fontSize: 11.5,
                fontWeight: 700,
                letterSpacing: ".05em",
                textTransform: "uppercase",
                color: "var(--faint)",
                borderBottom: "1px solid var(--t08)",
              }}
            >
              <span>#</span>
              <span>{L.hSummoner}</span>
              <span>{L.hTier}</span>
              <span>{L.hWin}</span>
              <span>{L.hRecord}</span>
            </div>

            {rows === null ? (
              <div style={{ padding: 32, textAlign: "center", color: "var(--mut)" }}>…</div>
            ) : rows.length === 0 ? (
              <div style={{ padding: 32, textAlign: "center", color: "var(--mut)" }}>—</div>
            ) : (
              rows.map((b) => {
                const games = b.wins + b.losses;
                const wr = games > 0 ? Math.round((b.wins / games) * 100) : 0;
                const known = !!b.gameName;
                const goProfile = () => {
                  if (known)
                    router.push(
                      `/summoners/${platform}/${riotIdToSlug({ name: b.gameName!, tag: b.tagLine ?? "" })}`,
                    );
                };
                return (
                  <div
                    key={b.puuid}
                    onClick={goProfile}
                    className={known ? "hover-t025" : undefined}
                    style={{
                      display: "grid",
                      gridTemplateColumns: grid,
                      gap: 8,
                      padding: "13px 20px",
                      alignItems: "center",
                      cursor: known ? "pointer" : "default",
                      borderBottom: "1px solid var(--t05)",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--font-lora), serif",
                        fontWeight: 600,
                        fontSize: 16,
                        color: b.position <= 3 ? "#BC5A3C" : "var(--sub)",
                      }}
                    >
                      {b.position}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                      <span
                        title={known ? undefined : L.boardUnknown}
                        style={{
                          fontWeight: 700,
                          fontSize: 14,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          color: known ? "var(--ink)" : "var(--faint2)",
                        }}
                      >
                        {known ? (
                          <>
                            {b.gameName}
                            <span style={{ color: "var(--faint)", fontWeight: 600 }}>
                              {" "}
                              #{b.tagLine}
                            </span>
                          </>
                        ) : (
                          `${b.puuid.slice(0, 10)}…`
                        )}
                      </span>
                    </div>
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 13,
                        fontWeight: 700,
                        color: "var(--sub)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={rankCrest(b.tier)}
                        alt={b.tier}
                        style={{
                          width: 20,
                          height: 20,
                          display: "block",
                          transform: "scale(1.2)",
                          flex: "none",
                        }}
                      />
                      {tierLabel(b.tier, b.division)} ·{" "}
                      {b.leaguePoints.toLocaleString(locale)} LP
                    </span>
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: 13.5,
                        color: wr >= 55 ? "var(--win)" : wr < 48 ? "var(--loss)" : "var(--sub)",
                      }}
                    >
                      {wr}%
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--sub)" }}>
                      {b.wins} — {b.losses}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
