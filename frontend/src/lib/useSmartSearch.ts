"use client";

// Anlık arama verisi — tek kaynak. Üç yüzey kullanıyor: 404 sayfası,
// nav kutusu ve ana sayfa hero'su. Mantığın tek yerde yaşaması, "ana sayfada
// öneri çıkıyor ama nav'da çıkmıyor" tarzı ayrışmaları engelliyor.
//
// İki kaynak, bilerek farklı yollardan:
//  - Şampiyonlar İSTEMCİDE eşleşir (DDragon champion.json locale-cache'li,
//    ilk tuşta bir kez iner). 170 satır için sunucuya gitmek saf gecikme.
//  - Sihirdarlar SUNUCUDAN gelir (searchPlayers → players.nameLc önek
//    indeksi). Riot'a istek ATILMAZ: tuş başına Riot çağrısı bütçeyi
//    saniyeler içinde yakardı. Bilmediğimiz oyuncu öneride çıkmaz; Ad#Tag
//    ile doğrudan profil sayfasına gidilir, kimlik orada çözülür.

import { useEffect, useMemo, useRef, useState } from "react";
import { op } from "@/lib/graphql";
import { parseRiotId } from "@/lib/riotid";
import { championDisplayName, loadChampionMeta, type ChampionMeta } from "@/lib/ddragon";

export interface PlayerHit {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  profileIconId: number;
  summonerLevel: number;
  tier: string | null;
  division: string | null;
  leaguePoints: number | null;
}

export interface ChampHit {
  id: string;
  name: string;
}

export function useSmartSearch(query: string, lang: string, champLimit = 4, playerLimit = 6) {
  // Şampiyon sözlüğü dil başına BİR kez iner; eşleşme her tuşta bellekte
  // hesaplanır (türetilmiş değer — state'e yazılmaz).
  const [meta, setMeta] = useState<Record<string, ChampionMeta> | null>(null);
  // Sunucu sonucu, hangi terime ait olduğuyla birlikte saklanır: "players"
  // ve "busy" bundan TÜRETİLİR — böylece kutu "abc" yazarken bir an "ab"nin
  // sonuçlarını göstermez.
  const [hits, setHits] = useState<{ term: string; rows: PlayerHit[] }>({ term: "", rows: [] });
  const seq = useRef(0);

  const parsed = parseRiotId(query);
  const nameTerm = (parsed?.name ?? query).trim();

  useEffect(() => {
    let alive = true;
    loadChampionMeta(lang)
      .then((m) => {
        if (alive) setMeta(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [lang]);

  const champs = useMemo<ChampHit[]>(() => {
    const term = query.trim().toLowerCase();
    if (!meta || !term || query.includes("#")) return [];
    return Object.entries(meta)
      .map(([id, m]) => {
        const keys = [id.toLowerCase(), m.name.toLowerCase(), championDisplayName(id).toLowerCase()];
        const starts = keys.some((k) => k.startsWith(term));
        if (!starts && !keys.some((k) => k.includes(term))) return null;
        return { id, name: m.name, rank: starts ? 0 : 1 };
      })
      .filter((x): x is ChampHit & { rank: number } => x !== null)
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
      .slice(0, champLimit)
      .map(({ id, name }) => ({ id, name }));
  }, [meta, query, champLimit]);

  // 180ms debounce + sıra numarası: hızlı yazarken geç dönen ESKİ yanıt
  // yenisini EZMEZ.
  useEffect(() => {
    if (nameTerm.length < 2) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      op<{ searchPlayers: PlayerHit[] }>("searchPlayers", {
        q: nameTerm,
        r: null,
        n: playerLimit,
      })
        .then((d) => {
          if (mine === seq.current) setHits({ term: nameTerm, rows: d.searchPlayers ?? [] });
        })
        .catch(() => {
          if (mine === seq.current) setHits({ term: nameTerm, rows: [] });
        });
    }, 180);
    return () => clearTimeout(t);
  }, [nameTerm, playerLimit]);

  const fresh = hits.term === nameTerm;
  return {
    champs,
    players: fresh ? hits.rows : [],
    busy: nameTerm.length >= 2 && !fresh,
    parsed,
  };
}
