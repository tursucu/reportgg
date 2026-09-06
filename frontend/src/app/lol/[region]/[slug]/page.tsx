import { cache } from "react";
import { notFound } from "next/navigation";
import { OG_BRAND } from "@/lib/site";
import type { Metadata } from "next";
import ProfileClient from "@/components/profile/ProfileClient";
import type { PlayerResult } from "@/lib/graphql";
import { GQL_OPS } from "@/lib/gqlOps.server";
import { riotIdFromSlug } from "@/lib/riotid";
import { serverOp } from "@/lib/serverGql";
import { regionByPlatform } from "@/lib/regions";
import { seoAlternates } from "@/lib/i18nServer";

/**
 * Profil rotasının SUNUCU bileşeni (SEO): profil + ilk maç sayfası sunucuda
 * çekilir ve HTML'in içinde gelir — botlar dolu sayfa görür, view-source'ta
 * içerik vardır. Etkileşim (sekmeler, daha fazla yükle, güncelle) hydrate
 * olan ProfileClient'ta kalır ve /api/gql op proxy'siyle çalışır.
 */

const BACKEND = process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query";
const PAGE_SIZE = 10;

/**
 * Yükleme sonucu ÜÇ durumlu.
 *
 * Neden: eskiden "veri yok" ile "backend cevap vermedi" aynı `null`du ve sayfa
 * her iki halde de HTTP 200 + gövdede "Sihirdar bulunamadı" dönüyordu
 * (yumuşak-404; üstelik head'de noindex bile yoktu, uydurulan her Ad-TAG
 * kombinasyonu indekslenebilir bir sayfaydı). Artık:
 *   "missing" → gerçek 404  (backend "PLAYER_NOT_FOUND"/"UNKNOWN_REGION" dedi)
 *   "error"   → 200 + noindex (arıza/zaman aşımı; istemci telafi eder,
 *                var olan bir profili 404 damgalamayız)
 *   "ok"      → normal sayfa
 */
type LoadState = "ok" | "missing" | "error";
interface Loaded {
  state: LoadState;
  data: PlayerResult | null;
}

const MISSING_CODES = new Set(["PLAYER_NOT_FOUND", "UNKNOWN_REGION", "INVALID_RIOT_ID"]);

// cache(): aynı render içinde generateMetadata + Page tek fetch paylaşır.
const fetchPlayer = cache(
  async (region: string, slug: string): Promise<Loaded> => {
    const id = riotIdFromSlug(slug);
    if (!id) return { state: "missing", data: null };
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
      const result = json.data?.player ?? null;
      if (result?.player?.profile) return { state: "ok", data: result };
      const code = result?.error?.code ?? "";
      if (MISSING_CODES.has(code)) return { state: "missing", data: result };
      // Bilinmeyen hata / boş yanıt: 404 damgalamak yerine istemciye bırak.
      return { state: result ? "error" : "error", data: result };
    } catch {
      return { state: "error", data: null }; // backend kapalıysa istemci telafi eder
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
//
// ⚠️ Satırlar KORİDOR bazlı gelir (anahtar: puuid|queue|sezon|champ|ROL). Ham
// listeyi maça göre sıralayıp ilk 3'ü almak, çok rol oynanan bir şampiyonda
// aynı ismi üç kez basıyordu — canlıda ölçüldü: "Riven 80G, Riven 29G,
// Riven 25G" (2026-08-05 denetim bulgusu). Snippet'te şampiyon ÇEŞİTLİLİĞİ
// gerekiyor, o yüzden roller şampiyon bazında toplanır: maçlar/galibiyetler
// eklenir, WR ve KDA toplamlardan yeniden hesaplanır (oran ortalaması
// alınmaz — 3 maçlık satır 100 maçlıkla eşit ağırlık kazanırdı).
const fetchCareer = cache(async (region: string, slug: string): Promise<CareerRow[]> => {
  const id = riotIdFromSlug(slug);
  if (!id) return [];
  const d = await serverOp<{ player: { player: { championStats: CareerRow[] } | null } }>(
    "playerChampionStats",
    { g: id.name, t: id.tag, r: region, q: 420 },
  ).catch(() => null);
  const rows = d?.player?.player?.championStats ?? [];

  const byChamp = new Map<string, { games: number; wins: number; kdaSum: number }>();
  for (const r of rows) {
    const acc = byChamp.get(r.champion) ?? { games: 0, wins: 0, kdaSum: 0 };
    acc.games += r.games;
    acc.wins += r.wins;
    acc.kdaSum += r.kda * r.games; // maç sayısıyla ağırlıklı
    byChamp.set(r.champion, acc);
  }
  return [...byChamp].map(([champion, a]) => ({
    champion,
    games: a.games,
    wins: a.wins,
    winrate: a.games > 0 ? (a.wins / a.games) * 100 : 0,
    kda: a.games > 0 ? a.kdaSum / a.games : 0,
  }));
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ region: string; slug: string }>;
}): Promise<Metadata> {
  const { region, slug } = await params;
  const id = riotIdFromSlug(slug);
  if (!id || !regionByPlatform(region)) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const { state, data } = await fetchPlayer(region, slug);
  const p = data?.player?.profile;
  if (state !== "ok" || !p) {
    // Bulunamayan oyuncu artık gerçek 404 (aşağıda notFound); arıza halinde
    // sayfa ayakta kalır ama HİÇBİR durumda indekslenmez.
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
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
    alternates: await seoAlternates(path),
    openGraph: { title, description, url: path, type: "profile", images: [OG_BRAND] },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ region: string; slug: string }>;
}) {
  const { region, slug } = await params;
  // Ucuz ön kontroller (ağ yok): geçersiz bölge kodu ya da tag'siz slug
  // ("/lol/xx/Foo-BAR", "/lol/kr/noTagHere") hiç var olmayan URL'lerdir.
  if (!regionByPlatform(region) || !riotIdFromSlug(slug)) notFound();
  const { state, data } = await fetchPlayer(region, slug);
  if (state === "missing") notFound();
  // key: slug değişince istemci durumu sıfırdan kurulsun (bayat state kalmasın)
  return (
    <ProfileClient key={`${region}/${slug}`} region={region} slug={slug} initial={data} />
  );
}
