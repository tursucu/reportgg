// LoL Classic (S3 tabanlı mod, çıkış 2026-07-29) rehber verisi.
// İçerik ÖZGÜN — Sezon 3 meta bilgisinden yazılır, rakip siteden kopyalanmaz.
// Eşya/rün/mastery İSİMLE referanslanır; classicData.ts 3.6.15 verisinden
// ikona çözer (id ezberi yok, isim uyuşmazlığı testte yakalanır).

export interface ClassicGuide {
  champ: string; // DDragon id (S3 ile aynı)
  name: string;  // görünen ad
  role: string;
  summoners: [string, string];
  /** Yetenek max sırası (R her fırsatta varsayılır). */
  skillOrder: [string, string, string];
  start: string[];
  core: string[];
  situational: string[];
  /** Mastery dağılımı + tek cümle gerekçe. */
  masteries: { split: string; note: string };
  runes: { marks: string; seals: string; glyphs: string; quints: string };
  /** 2-4 cümlelik özgün oynanış özeti (EN — SEO yüzeyi İngilizce). */
  play: string;
}

export const CLASSIC_LAUNCH = "July 29, 2026";

// Modun açılış kadrosu (Riot duyurusundaki 60 şampiyon).
export const CLASSIC_CHAMPS: string[] = [
  "Ahri","Alistar","Amumu","Anivia","Annie","Ashe","Blitzcrank","Brand","Chogath","Corki",
  "DrMundo","Evelynn","Ezreal","FiddleSticks","Gangplank","Garen","Gragas","Heimerdinger","Janna","JarvanIV",
  "Jax","Karthus","Kassadin","Katarina","Kayle","KogMaw","LeeSin","Leona","Lulu","Lux",
  "Malphite","Malzahar","MasterYi","MissFortune","Morgana","Nasus","Nidalee","Nunu","Olaf","Pantheon",
  "Rammus","Ryze","Shaco","Singed","Sion","Sivir","Skarner","Sona","Soraka","Taric",
  "Teemo","Tristana","Twitch","TwistedFate","Tryndamere","Vayne","Veigar","Warwick","MonkeyKing","Zilean",
];

export const CLASSIC_UPCOMING = ["Akali","Caitlyn","Fiora","Graves","Irelia","LeBlanc","Mordekaiser","Urgot"];

export const GUIDES: Record<string, ClassicGuide> = {
  Zilean: {
    champ: "Zilean", name: "Zilean", role: "Support / Mid",
    summoners: ["Flash", "Exhaust"],
    skillOrder: ["Q", "E", "W"],
    start: ["Faerie Charm", "Sight Ward", "Health Potion"],
    core: ["Sorcerer's Shoes", "Kage's Lucky Pick", "Shurelya's Reverie"],
    situational: ["Rylai's Crystal Scepter", "Zhonya's Hourglass", "Deathfire Grasp"],
    masteries: { split: "9/0/21", note: "Utility tree for cooldowns, mana and movement speed — everything a bomb-cycling support wants." },
    runes: { marks: "Greater Mark of Magic Penetration", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Ability Power" },
    play: "Season 3 Zilean is a double-bomb assassin-of-a-support: stack two Time Bombs on one target with W resets for surprising burst, then speed allies (or slow enemies) with E. Hold R for whoever the enemy dives — a well-timed Chronoshift wins fights on its own. Max Q first for damage, E second for the speed differential.",
  },
  Annie: {
    champ: "Annie", name: "Annie", role: "Mid",
    summoners: ["Flash", "Ignite"],
    skillOrder: ["Q", "W", "E"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Sorcerer's Shoes", "Rabadon's Deathcap", "Void Staff"],
    situational: ["Zhonya's Hourglass", "Rylai's Crystal Scepter", "Abyssal Scepter"],
    masteries: { split: "21/0/9", note: "Full offense — Annie's kit is pure burst and the utility points cover mana regen." },
    runes: { marks: "Greater Mark of Magic Penetration", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Ability Power" },
    play: "Farm safely with Q refunds until you hit 4 stacks and level 6, then look for the classic Flash-Tibbers onto the carry. Stun radius is your kill window: track your passive openly, opponents in Classic will too. Rabadon's spikes your one-shot threshold hard.",
  },
  Ashe: {
    champ: "Ashe", name: "Ashe", role: "AD Carry",
    summoners: ["Flash", "Barrier"],
    skillOrder: ["W", "Q", "E"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Berserker's Greaves", "Infinity Edge", "Phantom Dancer"],
    situational: ["Bloodthirster", "Last Whisper", "Guardian Angel"],
    masteries: { split: "21/9/0", note: "Standard S3 marksman page — offense tree with a dip into armor and health." },
    runes: { marks: "Greater Mark of Attack Damage", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Attack Damage" },
    play: "Ashe brings no escape, so play for range and vision: Volley to poke and keep Frost Shot slows rolling in trades. Enchanted Crystal Arrow is a fight-starter — fire it from fog at mid-range rather than cross-map hoping. IE into PD is the timeless S3 crit spike.",
  },
  MasterYi: {
    champ: "MasterYi", name: "Master Yi", role: "Jungle / Top",
    summoners: ["Flash", "Ignite"],
    skillOrder: ["Q", "E", "W"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Berserker's Greaves", "Zeal", "Infinity Edge"],
    situational: ["Bloodthirster", "Guardian Angel", "Last Whisper"],
    masteries: { split: "21/9/0", note: "Offense for the reset machine; a few defensive points keep early clears healthy." },
    runes: { marks: "Greater Mark of Attack Damage", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Attack Damage" },
    play: "Classic-era Yi is a cleanup hitter: stay out of the opening burst, then Alpha Strike in once key stuns are down and chain resets with Highlander. Wuju Style's active is real hidden damage — weave it before Alpha. If they stack armor, Last Whisper before more crit.",
  },
  Garen: {
    champ: "Garen", name: "Garen", role: "Top",
    summoners: ["Flash", "Ignite"],
    skillOrder: ["E", "Q", "W"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Ninja Tabi", "Sunfire Cape", "Atma's Impaler"],
    situational: ["Warmog's Armor", "Spirit Visage", "Frozen Mallet"],
    masteries: { split: "9/21/0", note: "Defense tree turns Garen into the unkillable lane bully the mode remembers." },
    runes: { marks: "Greater Mark of Attack Damage", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Health" },
    play: "Trade with Q silence into spin and walk out — your passive out-regens any poke war. The classic Warmog's + Atma's pairing converts health straight into damage. Demacian Justice executes on true damage: track it like an Ignite you can't miss with.",
  },
  Teemo: {
    champ: "Teemo", name: "Teemo", role: "Top",
    summoners: ["Flash", "Ignite"],
    skillOrder: ["E", "Q", "W"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Sorcerer's Shoes", "Malady", "Nashor's Tooth"],
    situational: ["Liandry's Torment", "Zhonya's Hourglass", "Frozen Mallet"],
    masteries: { split: "21/0/9", note: "Hybrid offense scales both the poison and the on-hit build path." },
    runes: { marks: "Greater Mark of Magic Penetration", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Ability Power" },
    play: "Blind the enemy's autoattack windows, kite with move-quints speed, and turn the river into a minefield the moment you hit 6. Classic shrooms have no counterplay without Oracle's — force that 400g tax on their support every death. Nashor's + Malady melts tanks per hit.",
  },
  LeeSin: {
    champ: "LeeSin", name: "Lee Sin", role: "Jungle",
    summoners: ["Flash", "Smite"],
    skillOrder: ["Q", "W", "E"],
    start: ["Hunter's Machete", "Health Potion"],
    core: ["Mercury's Treads", "Wriggle's Lantern", "Black Cleaver"],
    situational: ["Warmog's Armor", "Randuin's Omen", "Maw of Malmortius"],
    masteries: { split: "9/21/0", note: "Bruiser defense — Lee wants to start fights and live through them." },
    runes: { marks: "Greater Mark of Attack Damage", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Attack Damage" },
    play: "The original early-game king: level-2 ganks off Q into ward-hop outplays. Energy management is the skill test — never burn both Q casts to enter without an exit. InSec kicks into your team win fights; kicks that peel the carry win games.",
  },
  Ahri: {
    champ: "Ahri", name: "Ahri", role: "Mid",
    summoners: ["Flash", "Ignite"],
    skillOrder: ["Q", "W", "E"],
    start: ["Boots of Speed", "Health Potion"],
    core: ["Sorcerer's Shoes", "Deathfire Grasp", "Rabadon's Deathcap"],
    situational: ["Zhonya's Hourglass", "Void Staff", "Rylai's Crystal Scepter"],
    masteries: { split: "21/0/9", note: "Burst-mage offense; utility dip smooths early mana." },
    runes: { marks: "Greater Mark of Magic Penetration", seals: "Greater Seal of Armor", glyphs: "Greater Glyph of Magic Resist", quints: "Greater Quintessence of Ability Power" },
    play: "Season 3 Ahri revolves around DFG: Charm into DFG-Q-W deletes carries before they move. Push with Q's true-damage return and roam on charm hit — three dashes make you the safest assassin in the mode. Save one R cast to leave, always.",
  },
};

/** slug: "zilean-build-guide" → şampiyon id. */
export function champFromSlug(slug: string): string | null {
  const m = slug.toLowerCase().match(/^([a-z0-9]+)-build-guide$/);
  if (!m) return null;
  return CLASSIC_CHAMPS.find((c) => c.toLowerCase() === m[1]) ?? null;
}
export const slugOf = (champ: string) => `${champ.toLowerCase()}-build-guide`;
