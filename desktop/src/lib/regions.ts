/** Bölge tablosu — frontend/src/lib/regions.ts ile birebir (backend
 *  riot.Platform ile aynı). Backend hem platform id'sini (euw1) hem slug'ı
 *  (euw) çözer; API çıktısı slug döndüğü için ikisini de tanımak şart. */

export interface Region {
  code: string;
  platform: string;
  slug: string;
  label: string;
  color: string;
}

export const REGIONS: Region[] = [
  { code: "EUW", platform: "euw1", slug: "euw", label: "Europe West", color: "#5C7A9E" },
  { code: "EUNE", platform: "eun1", slug: "eune", label: "Europe Nordic & East", color: "#6B8F71" },
  { code: "NA", platform: "na1", slug: "na", label: "North America", color: "#8A6B8F" },
  { code: "KR", platform: "kr", slug: "kr", label: "Korea", color: "#B0604F" },
  { code: "TR", platform: "tr1", slug: "tr", label: "Türkiye", color: "#BC5A3C" },
  { code: "JP", platform: "jp1", slug: "jp", label: "Japan", color: "#9A7A4F" },
  { code: "BR", platform: "br1", slug: "br", label: "Brazil", color: "#6F9A6B" },
  { code: "LAN", platform: "la1", slug: "lan", label: "Latin America North", color: "#A8785A" },
  { code: "LAS", platform: "la2", slug: "las", label: "Latin America South", color: "#7A6FA0" },
  { code: "OCE", platform: "oc1", slug: "oce", label: "Oceania", color: "#5A8FA8" },
  { code: "RU", platform: "ru", slug: "ru", label: "Russia", color: "#8F6B6B" },
  { code: "ME", platform: "me1", slug: "me", label: "Middle East", color: "#B08A4F" },
  { code: "SEA", platform: "sg2", slug: "sea", label: "Southeast Asia", color: "#6B8FA0" },
  { code: "TW", platform: "tw2", slug: "tw", label: "Taiwan", color: "#A05A6B" },
  { code: "VN", platform: "vn2", slug: "vn", label: "Vietnam", color: "#5A9A8F" },
];

export const regionOf = (id: string): Region | undefined =>
  REGIONS.find((r) => r.platform === id.toLowerCase() || r.slug === id.toLowerCase());

export const regionCode = (id: string): string => regionOf(id)?.code ?? id.toUpperCase();
