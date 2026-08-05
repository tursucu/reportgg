import { cache } from "react";
import type { Metadata } from "next";
import ProfileClient from "@/components/profile/ProfileClient";
import type { PlayerResult } from "@/lib/graphql";
import { GQL_OPS } from "@/lib/gqlOps.server";
import { riotIdFromSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";
import { regionByPlatform } from "@/lib/regions";

/**
 * Profil rotasının SUNUCU bileşeni (SEO): profil + ilk maç sayfası sunucuda
 * çekilir ve HTML'in içinde gelir — botlar dolu sayfa görür, view-source'ta
 * içerik vardır. Etkileşim (sekmeler, daha fazla yükle, güncelle) hydrate
 * olan ProfileClient'ta kalır ve /api/gql op proxy'siyle çalışır.
 */

const BACKEND = process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";
const PAGE_SIZE = 10;

// cache(): aynı render içinde generateMetadata + Page tek fetch paylaşır.
const fetchPlayer = cache(
  async (region: string, slug: string): Promise<PlayerResult | null> => {
    const id = riotIdFromSlug(slug);
    if (!id) return null;
    try {
      const res = await fetch(BACKEND, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: GQL_OPS.playerBootstrap,
          variables: { g: id.name, t: id.tag, r: region, top: PAGE_SIZE * 2 },
        }),
        cache: "no-store",
        // 6sn tavan: yeni oyuncuda Riot yenilemesi uzarsa sayfayı bekletme —
        // initial=null döner, ProfileClient spinner'la devralır.
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json()) as { data?: { player: PlayerResult } };
      return json.data?.player ?? null;
    } catch {
      return null; // backend kapalıysa istemci telafi eder (ProfileClient fallback)
    }
  },
);

interface CareerRow {
  champion: string;
  games: number;
  wins: number;
  winrate: number;
  kda: number;
}

// Sezonluk karne — snippet'in "Rek'Sai 47G %71" kısmı için. cache(): aynı
// render içinde tek çağrı; player_champion_stats indeksli, ucuz bir okuma.
const fetchCareer = cache(async (region: string, slug: string): Promise<CareerRow[]> => {
  const id = riotIdFromSlug(slug);
  if (!id) return [];
  const d = await serverOp<{ player: { player: { championStats: CareerRow[] } | null } }>(
    "playerChampionStats",
    { g: id.name, t: id.tag, r: region, q: 420 },
  ).catch(() => null);
  return d?.player?.player?.championStats ?? [];
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ region: string; slug: string }>;
}): Promise<Metadata> {
  const { region, slug } = await params;
  const id = riotIdFromSlug(slug);
  const data = await fetchPlayer(region, slug);
  const p = data?.player?.profile;
  if (!id || !p) {
    return { title: "Sihirdar bulunamadı | report.gg" };
  }
  const solo = p.leagueEntries.find((e) => e.queueType === "RANKED_SOLO_5x5");
  const cap = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();
  const rank = solo
    ? `${cap(solo.tier)} ${solo.rank} · ${solo.leaguePoints} LP · ${solo.wins}W ${solo.losses}L`
    : `Level ${p.summonerLevel}`;
  const riotId = `${p.gameName}#${p.tagLine}`;
  const rg = regionByPlatform(region);
  const title = `${riotId} — ${rank} | report.gg`;

  // AÇIKLAMA CANLI VERİDEN (op.gg deseni; rakip analizinin ana bulgusu):
  // rank + LP + galibiyet/mağlubiyet + kazanma oranı + en çok oynanan üç
  // şampiyon maç/WR ile. Milyonlarca oyuncu kendi ya da rakibinin adını
  // arıyor; snippet'te gerçek sayı görmek tıklamayı belirliyor. Statik
  // "profili: maç geçmişi, şampiyon istatistikleri…" metni bunu yapmıyordu.
  const parts: string[] = [`${riotId} (${rg?.code ?? region.toUpperCase()})`];
  if (solo) {
    const total = solo.wins + solo.losses;
    const wr = total > 0 ? Math.round((solo.wins / total) * 100) : 0;
    parts.push(`${cap(solo.tier)} ${solo.rank} ${solo.leaguePoints} LP`);
    parts.push(`${solo.wins}W ${solo.losses}L ${wr}% WR`);
  } else {
    parts.push(`Level ${p.summonerLevel}`);
  }
  const career = await fetchCareer(region, slug);
  const top = [...career].sort((a, b) => b.games - a.games).slice(0, 3);
  if (top.length > 0) {
    parts.push(
      top
        .map((c) => `${c.champion} ${c.games}G ${Math.round(c.winrate)}% (${c.kda.toFixed(1)} KDA)`)
        .join(", "),
    );
  }
  parts.push("match history, LP graph and season analysis on report.gg");
  const description = parts.join(" / ");

  const path = `/lol/${region}/${slug}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, type: "profile" },
    twitter: { card: "summary", title, description },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ region: string; slug: string }>;
}) {
  const { region, slug } = await params;
  const initial = await fetchPlayer(region, slug);
  // key: slug değişince istemci durumu sıfırdan kurulsun (bayat state kalmasın)
  return (
    <ProfileClient key={`${region}/${slug}`} region={region} slug={slug} initial={initial} />
  );
}
