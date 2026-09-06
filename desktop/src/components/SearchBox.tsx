/**
 * Akıllı arama — web'deki SmartSearch'ün masaüstü karşılığı.
 *
 * Aynı kutuda üç sonuç türü: şampiyonlar (DDragon sözlüğünden, yerel ve anlık),
 * oyuncular (backend `searchPlayers`; Riot'a istek atmaz) ve serbest "Ad#Tag"
 * girdisi (bilinmeyen oyuncu — profil ekranı çözer).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { allChampions, championIcon, profileIcon } from "../lib/dd";
import { parseRiotId, tierLabel, TIER_COLORS } from "../lib/format";
import { regionCode } from "../lib/regions";
import * as ops from "../lib/ops";
import type { PlayerSuggestion } from "../lib/ops";
import { useNav } from "../lib/router";

interface Props {
  region: string;
  autoFocus?: boolean;
  placeholder?: string;
  big?: boolean;
}

export default function SearchBox({ region, autoFocus, placeholder, big }: Props) {
  const { go } = useNav();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<PlayerSuggestion[]>([]);
  const [cursor, setCursor] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const champs = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr");
    if (s.length < 1) return [];
    return allChampions()
      .filter(
        (c) =>
          c.name.toLocaleLowerCase("tr").includes(s) || c.id.toLowerCase().includes(s.toLowerCase()),
      )
      .sort((a, b) => {
        const ap = a.name.toLocaleLowerCase("tr").startsWith(s) ? 0 : 1;
        const bp = b.name.toLocaleLowerCase("tr").startsWith(s) ? 0 : 1;
        return ap - bp || a.name.localeCompare(b.name, "tr");
      })
      .slice(0, 5);
  }, [q]);

  // Oyuncu önerileri gecikmeli — her tuşta sorgu atmayalım.
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) {
      setPlayers([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      const name = s.includes("#") ? s.slice(0, s.lastIndexOf("#")) : s;
      ops
        .searchPlayers(name, null, 6)
        .then((d) => alive && setPlayers(d.searchPlayers))
        .catch(() => alive && setPlayers([]));
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const riotId = parseRiotId(q);
  type Row =
    | { kind: "champ"; id: string; name: string }
    | { kind: "player"; p: PlayerSuggestion }
    | { kind: "raw"; gameName: string; tagLine: string };

  const rows: Row[] = useMemo(() => {
    const out: Row[] = champs.map((c) => ({ kind: "champ" as const, id: c.id, name: c.name }));
    for (const p of players) out.push({ kind: "player", p });
    if (riotId && !players.some((p) => `${p.gameName}#${p.tagLine}` === `${riotId.gameName}#${riotId.tagLine}`)) {
      out.push({ kind: "raw", gameName: riotId.gameName, tagLine: riotId.tagLine });
    }
    return out;
  }, [champs, players, riotId]);

  useEffect(() => setCursor(0), [q]);

  const pick = (row: Row) => {
    setOpen(false);
    setQ("");
    if (row.kind === "champ") go({ k: "champion", name: row.id });
    else if (row.kind === "player")
      go({ k: "player", gameName: row.p.gameName, tagLine: row.p.tagLine, region: row.p.region });
    else go({ k: "player", gameName: row.gameName, tagLine: row.tagLine, region });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      if (rows[cursor]) pick(rows[cursor]);
      else if (riotId) go({ k: "player", ...riotId, region });
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={boxRef} style={{ position: "relative", flex: 1, minWidth: 0 }}>
      <input
        ref={inputRef}
        type="text"
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder ?? "Oyuncu (Ad#Tag) ya da şampiyon ara"}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        style={big ? { fontSize: 16, padding: "13px 16px", borderRadius: 13 } : undefined}
      />
      {open && rows.length > 0 && (
        <div className="suggest">
          {rows.map((row, i) => {
            const on = i === cursor;
            if (row.kind === "champ") {
              return (
                <button
                  key={`c-${row.id}`}
                  className={`row${on ? " cursor" : ""}`}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(row)}
                >
                  <img
                    src={championIcon(row.id)}
                    width={26}
                    height={26}
                    style={{ borderRadius: 8 }}
                    alt=""
                  />
                  <span style={{ fontWeight: 600 }}>{row.name}</span>
                  <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--faint)" }}>
                    Şampiyon
                  </span>
                </button>
              );
            }
            if (row.kind === "player") {
              const p = row.p;
              return (
                <button
                  key={`p-${p.puuid}`}
                  className={`row${on ? " cursor" : ""}`}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(row)}
                >
                  <img
                    src={profileIcon(p.profileIconId)}
                    width={26}
                    height={26}
                    style={{ borderRadius: "50%" }}
                    alt=""
                  />
                  <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {p.gameName}
                    <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{p.tagLine}</span>
                  </span>
                  <span style={{ marginLeft: "auto", display: "flex", gap: 7, alignItems: "center", flex: "none" }}>
                    {p.tier && (
                      <span style={{ fontSize: 11.5, color: TIER_COLORS[p.tier] ?? "var(--faint)", fontWeight: 700 }}>
                        {tierLabel(p.tier, p.division)}
                      </span>
                    )}
                    <span style={{ fontSize: 11.5, color: "var(--faint)" }}>{regionCode(p.region)}</span>
                  </span>
                </button>
              );
            }
            return (
              <button
                key="raw"
                className={`row${on ? " cursor" : ""}`}
                onMouseEnter={() => setCursor(i)}
                onClick={() => pick(row)}
              >
                <span style={{ width: 26, textAlign: "center", color: "var(--faint)" }}>↵</span>
                <span style={{ fontWeight: 600 }}>
                  {row.gameName}
                  <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{row.tagLine}</span>
                </span>
                <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--faint)" }}>
                  {regionCode(region)} · profili aç
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
