/** Region selector entries — platform ids must match the backend's riot.Platform. */

export interface Region {
  code: string; // short label shown in pills
  platform: string; // Riot platform routing id, used in URLs + API
  label: string;
  color: string; // pill background from the prototype's region palette
}

export const REGIONS: Region[] = [
  { code: "EUW", platform: "euw1", label: "Europe West", color: "#5C7A9E" },
  { code: "EUNE", platform: "eun1", label: "Europe Nordic & East", color: "#6B8F71" },
  { code: "NA", platform: "na1", label: "North America", color: "#8A6B8F" },
  { code: "KR", platform: "kr", label: "Korea", color: "#B0604F" },
  { code: "TR", platform: "tr1", label: "Türkiye", color: "#BC5A3C" },
  { code: "JP", platform: "jp1", label: "Japan", color: "#9A7A4F" },
];

export const regionByPlatform = (platform: string): Region | undefined =>
  REGIONS.find((r) => r.platform === platform);
