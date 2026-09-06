"use client";

import { usePathname } from "next/navigation";
import SummonerNotFound from "@/components/profile/SummonerNotFound";
import { riotIdFromSlug } from "@/lib/riotid";

/**
 * Aranan Riot ID'yi URL'den çözer. not-found dosyaları params ALMAZ ve
 * (error-boundary fallback'i olduğu için) async olamaz — Next'in önerdiği yol
 * istemcide usePathname (bkz. file-conventions/not-found.md).
 *
 * Yol locale önekli olabilir (/tr/lol/kr/Assaj-EUW): slug HER ZAMAN son
 * segmenttir, o yüzden indeks saymak yerine sondan okuyoruz.
 */
export default function ProfileNotFoundView() {
  const pathname = usePathname() ?? "";
  const segments = pathname.split("/").filter(Boolean);
  const slug = segments[segments.length - 1] ?? "";
  const name = slug ? (riotIdFromSlug(slug)?.name ?? decodeURIComponent(slug)) : undefined;
  return <SummonerNotFound name={name} />;
}
