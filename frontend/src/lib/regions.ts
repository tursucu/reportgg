/** Region selector entries — platform ids must match the backend's riot.Platform. */

export interface Region {
  code: string; // short label shown in pills
  platform: string; // Riot platform routing id (yalnız iç referans)
  slug: string; // URL + API kodu (op.gg tarzı: euw, lan, sea) — backend Pretty() ile aynı
  label: string;
  color: string; // pill background from the prototype's region palette
}

// Backend'in 15 Riot platformunun tamamı (riot.Platform ile birebir) —
// leaderboard pilleri, sitemap bölge dosyaları ve profil URL'leri buradan.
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

// Eski URL'ler (tr1, euw1) ve API çıkışları (pretty) ikisi de çözülsün diye
// platform VEYA slug ile arar — geçiş dönemi güvenliği.
export const regionByPlatform = (id: string): Region | undefined =>
  REGIONS.find((r) => r.platform === id || r.slug === id);

export const regionBySlug = regionByPlatform;
