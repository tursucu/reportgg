/** Biçimleme + etiket sözlükleri. Metinler Türkçe (web ile aynı dil hattı). */

export const TIER_COLORS: Record<string, string> = {
  CHALLENGER: "#B08D2E",
  GRANDMASTER: "#A34A3A",
  MASTER: "#8A5A9E",
  DIAMOND: "#5F7E8C",
  EMERALD: "#4E7A62",
  PLATINUM: "#4F8A83",
  GOLD: "#9A7A4F",
  SILVER: "#8B8578",
  BRONZE: "#8A6A50",
  IRON: "#6B6456",
};

const TIER_TR: Record<string, string> = {
  IRON: "Demir",
  BRONZE: "Bronz",
  SILVER: "Gümüş",
  GOLD: "Altın",
  PLATINUM: "Platin",
  EMERALD: "Zümrüt",
  DIAMOND: "Elmas",
  MASTER: "Usta",
  GRANDMASTER: "Büyük Usta",
  CHALLENGER: "Şampiyon Adayı",
};

const APEX = ["MASTER", "GRANDMASTER", "CHALLENGER"];

export function tierLabel(tier: string, rank?: string | null): string {
  const t = TIER_TR[tier] ?? tier;
  return APEX.includes(tier) || !rank ? t : `${t} ${rank}`;
}

export const ROLE_NAMES: Record<string, string> = {
  TOP: "Üst",
  JUNGLE: "Orman",
  MIDDLE: "Orta",
  BOTTOM: "Alt",
  UTILITY: "Destek",
};

export const ROLE_ORDER = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

export const QUEUE_NAMES: Record<number, string> = {
  420: "Dereceli Tekli/İkili",
  440: "Dereceli Esnek",
  400: "Normal Draft",
  430: "Normal Blind",
  450: "ARAM",
  490: "Hızlı Oyun",
  700: "Clash",
  1700: "Arena",
  1900: "URF",
  0: "Özel",
};

export const queueName = (id: number) => QUEUE_NAMES[id] ?? `Kuyruk ${id}`;

/** Maç satırı gibi dar yerlerde kısa kuyruk adı. */
export const QUEUE_SHORT: Record<number, string> = {
  420: "Tekli/İkili",
  440: "Esnek",
  400: "Normal",
  430: "Normal",
  450: "ARAM",
  490: "Hızlı",
  700: "Clash",
  1700: "Arena",
  1900: "URF",
};

export const queueShort = (id: number) => QUEUE_SHORT[id] ?? queueName(id);

export const TIERS = ["ALL", "PLATINUM+", "EMERALD+", "DIAMOND+", "MASTER+"];
export const TIER_LABELS: Record<string, string> = {
  ALL: "Tüm kademeler",
  "PLATINUM+": "Platin+",
  "EMERALD+": "Zümrüt+",
  "DIAMOND+": "Elmas+",
  "MASTER+": "Usta+",
};

export const pct = (v: number, digits = 1) => `${v.toFixed(digits)}%`;
export const num = (v: number) => v.toLocaleString("tr-TR");
export const dec = (v: number, d = 2) => v.toFixed(d);

export const wr = (wins: number, games: number) => (games > 0 ? (wins / games) * 100 : 0);

export function kdaText(k: number, d: number, a: number): string {
  return `${dec(k, 1)} / ${dec(d, 1)} / ${dec(a, 1)}`;
}

export function kdaRatio(k: number, d: number, a: number): number {
  return d === 0 ? k + a : (k + a) / d;
}

/** Kazanma oranına göre renk — web'deki win/loss jetonlarıyla aynı eşik. */
export function wrColor(v: number): string {
  if (v >= 52) return "var(--win)";
  if (v < 48) return "var(--loss)";
  return "var(--sub)";
}

export function duration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} sa önce`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} gün önce`;
  const mo = Math.floor(d / 30);
  return `${mo} ay önce`;
}

/** Backend AuthError kodları → Türkçe metin (backend'de kod, UI'da cümle). */
export const AUTH_ERRORS: Record<string, string> = {
  INVALID_EMAIL: "E-posta adresi geçersiz.",
  WEAK_PASSWORD: "Şifre çok zayıf — en az 8 karakter kullan.",
  EMAIL_TAKEN: "Bu e-posta zaten kayıtlı. Giriş yapmayı dene.",
  INVALID_CREDENTIALS: "E-posta veya şifre hatalı.",
  NO_PASSWORD: "Bu hesap Google ile açılmış; şifreyle giriş yok.",
  RATE_LIMITED: "Çok fazla deneme. Biraz bekleyip tekrar dene.",
  INVALID_TOKEN: "Bağlantı geçersiz ya da süresi dolmuş.",
  UNAUTHENTICATED: "Oturum düşmüş. Yeniden giriş yap.",
  ALREADY_CLAIMED: "Zaten bağlı bir hesabın var.",
  ACCOUNT_TAKEN: "Bu Riot hesabı başka bir kullanıcıya bağlı.",
  ICON_MISMATCH: "Profil simgesi henüz istenen simgeye dönmemiş.",
  NO_CLAIM: "Devam eden bir doğrulama yok.",
  PLAYER_NOT_FOUND: "Oyuncu bulunamadı.",
  UNKNOWN_REGION: "Bölge tanınmadı.",
  COOLDOWN: "Çok sık denendi, biraz bekle.",
  INTERNAL: "Sunucu tarafında bir sorun çıktı.",
};

export const authErrorText = (code: string, fallback: string) =>
  AUTH_ERRORS[code] ?? fallback ?? "Bilinmeyen hata.";

/** "Ad#Tag" ayrıştırıcı — arama kutusunun tek girdi biçimi. */
export function parseRiotId(input: string): { gameName: string; tagLine: string } | null {
  const raw = input.trim();
  if (!raw) return null;
  const i = raw.lastIndexOf("#");
  if (i <= 0 || i === raw.length - 1) return null;
  return { gameName: raw.slice(0, i).trim(), tagLine: raw.slice(i + 1).trim() };
}
