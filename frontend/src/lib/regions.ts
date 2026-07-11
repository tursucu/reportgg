/** Region selector entries — platform ids must match the backend's riot.Platform. */

export interface Region {
  code: string; // short label shown in pills
  platform: string; // Riot platform routing id, used in URLs + API
  label: string;
  color: string; // pill background from the prototype's region palette
}

// Backend'in 15 Riot platformunun tamamı (riot.Platform ile birebir) —
// leaderboard pilleri, sitemap bölge dosyaları ve profil URL'leri buradan.
export const REGIONS: Region[] = [
  { code: "EUW", platform: "euw1", label: "Europe West", color: "#5C7A9E" },
  { code: "EUNE", platform: "eun1", label: "Europe Nordic & East", color: "#6B8F71" },
  { code: "NA", platform: "na1", label: "North America", color: "#8A6B8F" },
  { code: "KR", platform: "kr", label: "Korea", color: "#B0604F" },
  { code: "TR", platform: "tr1", label: "Türkiye", color: "#BC5A3C" },
  { code: "JP", platform: "jp1", label: "Japan", color: "#9A7A4F" },
  { code: "BR", platform: "br1", label: "Brazil", color: "#6F9A6B" },
  { code: "LAN", platform: "la1", label: "Latin America North", color: "#A8785A" },
  { code: "LAS", platform: "la2", label: "Latin America South", color: "#7A6FA0" },
  { code: "OCE", platform: "oc1", label: "Oceania", color: "#5A8FA8" },
  { code: "RU", platform: "ru", label: "Russia", color: "#8F6B6B" },
  { code: "ME", platform: "me1", label: "Middle East", color: "#B08A4F" },
  { code: "SEA", platform: "sg2", label: "Southeast Asia", color: "#6B8FA0" },
  { code: "TW", platform: "tw2", label: "Taiwan", color: "#A05A6B" },
  { code: "VN", platform: "vn2", label: "Vietnam", color: "#5A9A8F" },
];

export const regionByPlatform = (platform: string): Region | undefined =>
  REGIONS.find((r) => r.platform === platform);
