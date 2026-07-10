import { cache } from "react";
import type { Metadata } from "next";
import ProfileClient from "@/components/profile/ProfileClient";
import type { PlayerResult } from "@/lib/graphql";
import { GQL_OPS } from "@/lib/gqlOps.server";
import { riotIdFromSlug } from "@/lib/riotid";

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
  const rank = solo
    ? `${solo.tier.charAt(0) + solo.tier.slice(1).toLowerCase()} ${solo.rank} · ${solo.leaguePoints} LP · ${solo.wins}W ${solo.losses}L`
    : `Seviye ${p.summonerLevel}`;
  const title = `${p.gameName}#${p.tagLine} — ${rank} | report.gg`;
  const description = `${p.gameName}#${p.tagLine} (${region.toUpperCase()}) LoL profili: maç geçmişi, şampiyon istatistikleri, LP grafiği ve sezonluk analiz.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "profile" },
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
