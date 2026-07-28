import { championIds } from "@/lib/sitemapXml";

// URL'deki şampiyon adını kanonik DDragon id'sine çözer (2026-07-20 kullanıcı
// bulgusu: /lol/champions/locke elle yazılınca "veri yok" görünüyordu —
// id'ler büyük harfli, "locke" hiçbir agregat/ikonla eşleşmiyordu).
// Sayfalar farklı büyük/küçük yazımı kanonik URL'e 308'ler (tek SEO yüzeyi).
export async function canonicalChampion(raw: string): Promise<string | null> {
  const lower = decodeURIComponent(raw).toLowerCase();
  const ids = await championIds();
  return ids.find((id) => id.toLowerCase() === lower) ?? null;
}
