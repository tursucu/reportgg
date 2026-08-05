import { cache } from "react";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";

/**
 * Head şablonlarını besleyen CANLI sayılar: güncel yama, işlenen maç sayısı,
 * şampiyon sayısı.
 *
 * Neden: "LoL Tier List" başlığı ile "LoL 16.15 Tier List — 2.4M ranked games"
 * başlığı arama sonucunda aynı şey değil. Yama numarası tazelik sinyali,
 * örneklem sayısı da güven sinyali verir; ikisi de tıklama oranını yükseltir
 * ve ikisi de zaten elimizde duruyordu.
 *
 * Maliyeti sıfıra yakın: aynı sorgu sayfa gövdesinde de çağrılıyor ve
 * serverOp revalidate ile Next fetch önbelleğine düşüyor — cache() ile aynı
 * istekte tek çağrıya iniyor. Backend tarafında da 5dk memoize var.
 *
 * Veri gelmezse boş dönülür; çağıran taraf o zaman sayısız (statik) şablona
 * düşer — head'de asla "{patch}" gibi ham placeholder görünmez.
 */

export interface SeoFacts {
  patch: string;
  games: string;
  champs: string;
}

export const seoFacts = cache(async (lang: string): Promise<SeoFacts | null> => {
  const d = await serverOp<{ championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
    300,
  ).catch(() => null);
  const page = d?.championStats;
  if (!page?.patch || !page.totalMatches) return null;

  const loc = lang === "tr" ? "tr-TR" : "en-US";
  const champs = new Set(page.items.map((i) => i.champion)).size;
  return {
    patch: page.patch,
    games: page.totalMatches.toLocaleString(loc),
    champs: String(champs),
  };
});

/**
 * Şablonu doldurur; sayılar yoksa placeholder taşıyan parçaları temizleyip
 * okunabilir bir yedek üretir (çift boşluk ve sarkan ayraçlar toplanır).
 */
export function fillSeo(template: string, facts: SeoFacts | null): string {
  if (!template) return "";
  if (facts) {
    return template
      .replace(/\{patch\}/g, facts.patch)
      .replace(/\{games\}/g, facts.games)
      .replace(/\{champs\}/g, facts.champs);
  }
  return template
    .replace(/\{patch\}\s*/g, "")
    .replace(/\{games\}\s*/g, "")
    .replace(/\{champs\}\s*/g, "")
    .replace(/\s{2,}/g, " ")
    // Yalnız virgül/nokta öncesi boşluk toplanır — em dash'in ÖNÜNDEKİ boşluk
    // korunur ("Tier List — Best", "Tier List— Best" değil).
    .replace(/\s+([,.])/g, "$1")
    .trim();
}
