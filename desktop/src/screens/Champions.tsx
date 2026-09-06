/** Şampiyonlar dizini — web'deki /lol/champions tablosunun masaüstü hali:
 *  rol filtresi, sıralanabilir kolonlar, "zayıf olduğu" eşleşmeler. */
import { useMemo, useState } from "react";
import * as ops from "../lib/ops";
import type { ChampionStat } from "../lib/ops";
import { useQuery } from "../lib/useQuery";
import { champName } from "../lib/dd";
import { ROLE_NAMES, ROLE_ORDER, TIER_LABELS, dec, num, pct, timeAgo } from "../lib/format";
import { useNav } from "../lib/router";
import { Card, ChampIcon, ErrorNote, Loading, WinRate, WrBar } from "../components/ui";
import type { Prefs } from "../lib/prefs";

type SortKey = "pickrate" | "winrate" | "banrate" | "kda" | "games" | "cspm" | "damagePerMin";

const COLS: { key: SortKey; label: string; render: (c: ChampionStat) => React.ReactNode }[] = [
  { key: "winrate", label: "Kazanma", render: (c) => <WinRate value={c.winrate} /> },
  { key: "pickrate", label: "Seçilme", render: (c) => <span className="num">{pct(c.pickrate)}</span> },
  { key: "banrate", label: "Yasak", render: (c) => <span className="num">{pct(c.banrate)}</span> },
  { key: "kda", label: "KDA", render: (c) => <span className="num">{dec(c.kda)}</span> },
  { key: "cspm", label: "CS/dk", render: (c) => <span className="num">{dec(c.cspm, 1)}</span> },
  {
    key: "damagePerMin",
    label: "Hasar/dk",
    render: (c) => <span className="num">{num(Math.round(c.damagePerMin))}</span>,
  },
  { key: "games", label: "Maç", render: (c) => <span className="num">{num(c.games)}</span> },
];

export default function Champions({ prefs, setPrefs }: { prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }) {
  const { go } = useNav();
  const [role, setRole] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("pickrate");
  const [filter, setFilter] = useState("");

  const q = useQuery(
    () => ops.fetchChampionStats({ queue: prefs.queue, tier: prefs.tier, region: prefs.region, role }),
    [prefs.queue, prefs.tier, prefs.region, role],
  );

  const page = q.data?.championStats;

  const rows = useMemo(() => {
    if (!page) return [];
    const needle = filter.trim().toLocaleLowerCase("tr");
    const out = page.items.filter((c) => {
      if (!needle) return true;
      return (
        champName(c.champion).toLocaleLowerCase("tr").includes(needle) ||
        c.champion.toLowerCase().includes(needle.toLowerCase())
      );
    });
    return [...out].sort((a, b) => b[sort] - a[sort]);
  }, [page, sort, filter]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="rowline" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 className="page-title">Şampiyonlar</h1>
          <div style={{ color: "var(--mut)", fontSize: 13, marginTop: 3 }}>
            {page ? (
              <>
                Yama <b>{page.patch}</b> · {TIER_LABELS[page.tier] ?? page.tier} ·{" "}
                {num(page.totalMatches)} maç örneklemi
                {page.updatedAt && ` · güncellendi ${timeAgo(Date.parse(page.updatedAt))}`}
              </>
            ) : (
              "Yükleniyor…"
            )}
          </div>
        </div>
        <div className="rowline" style={{ gap: 8 }}>
          <select
            value={prefs.queue}
            onChange={(e) => setPrefs({ queue: Number(e.target.value) })}
            style={{ width: 168 }}
          >
            <option value={420}>Dereceli Tekli/İkili</option>
            <option value={440}>Dereceli Esnek</option>
          </select>
          <select value={prefs.tier} onChange={(e) => setPrefs({ tier: e.target.value })} style={{ width: 140 }}>
            {Object.entries(TIER_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <select value={prefs.region} onChange={(e) => setPrefs({ region: e.target.value })} style={{ width: 116 }}>
            <option value="GLOBAL">Tüm bölgeler</option>
            <option value="tr1">TR</option>
            <option value="euw1">EUW</option>
            <option value="eun1">EUNE</option>
            <option value="kr">KR</option>
            <option value="na1">NA</option>
          </select>
        </div>
      </div>

      <div className="rowline" style={{ gap: 10 }}>
        <div className="seg">
          <button className={role === null ? "on" : ""} onClick={() => setRole(null)}>
            Tüm roller
          </button>
          {ROLE_ORDER.map((r) => (
            <button key={r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
              {ROLE_NAMES[r]}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={filter}
          placeholder="Tabloda ara"
          onChange={(e) => setFilter(e.target.value)}
          style={{ maxWidth: 200 }}
        />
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
                <th style={{ width: 40 }}>#</th>
                <th className="left">Şampiyon</th>
                {role === null && <th style={{ width: 74 }}>Rol</th>}
                {COLS.map((c) => (
                  <th
                    key={c.key}
                    className="sortable"
                    onClick={() => setSort(c.key)}
                    style={{ color: sort === c.key ? "var(--ink)" : undefined, width: 92 }}
                  >
                    {c.label}
                    {sort === c.key ? " ↓" : ""}
                  </th>
                ))}
                <th style={{ width: 150 }}>Zayıf olduğu</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c, i) => (
                <tr
                  key={`${c.champion}-${c.role}`}
                  className="click"
                  onClick={() => go({ k: "champion", name: c.champion, role: c.role })}
                >
                  <td style={{ color: "var(--faint)" }}>{i + 1}</td>
                  <td className="left">
                    <div className="champ-cell">
                      <ChampIcon id={c.champion} size={30} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{champName(c.champion)}</div>
                        <WrBar value={c.winrate} />
                      </div>
                    </div>
                  </td>
                  {role === null && (
                    <td style={{ color: "var(--mut)", fontSize: 12.5 }}>{ROLE_NAMES[c.role] ?? c.role}</td>
                  )}
                  {COLS.map((col) => (
                    <td key={col.key}>{col.render(c)}</td>
                  ))}
                  <td>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                      {c.counters.slice(0, 3).map((m) => (
                        <span key={m.opponent} title={`${champName(m.opponent)} — ${pct(m.winrate)} (${m.games} maç)`}>
                          <ChampIcon id={m.opponent} size={22} />
                        </span>
                      ))}
                      {c.counters.length === 0 && <span style={{ color: "var(--faint3)" }}>—</span>}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} style={{ textAlign: "center", color: "var(--mut)", padding: 30 }}>
                    Eşleşen şampiyon yok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
