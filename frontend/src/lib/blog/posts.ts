// Blog içerik deposu — AdSense "düşük değerli içerik" reddinin (2026-07-28)
// doğrudan cevabı: site otomatik istatistik sayfalarından ibaretti, özgün
// editoryal içerik yoktu. Makaleler yapılandırılmış bloklar halinde tutulur
// (markdown parser bağımlılığı yok, XSS yüzeyi yok, tipli).

export type Block =
  | { t: "p"; x: string }
  | { t: "h2"; x: string }
  | { t: "h3"; x: string }
  | { t: "ul"; x: string[] }
  | { t: "quote"; x: string }
  | { t: "table"; head: string[]; rows: string[][] }
  // --- görsel bloklar (2026-08-02): metin duvarını kıran öğeler ---
  /** Tam genişlik görsel + isteğe bağlı alt yazı. src mutlak URL ya da DDragon yolu. */
  | { t: "image"; src: string; caption?: string; alt?: string }
  /** Şampiyon splash şeridi: DDragon'dan çizilir, ad/rol etiketiyle. */
  | { t: "champions"; names: string[]; caption?: string }
  /** Vurgu kutusu: bilgi/uyarı/ipucu tonlarıyla. */
  | { t: "callout"; x: string; tone?: "info" | "warn" | "tip"; title?: string }
  /** Sayı kartları şeridi — "%53.2 WR" gibi tek bakışta okunan veriler. */
  | { t: "stats"; items: { label: string; value: string; hint?: string }[] }
  /** Bölüm ayracı. */
  | { t: "divider" };

export interface Post {
  slug: string;
  title: string;
  description: string;
  /** ISO tarih — Article şeması + listede gösterim. */
  date: string;
  updated?: string;
  tags: string[];
  /** Okuma süresi (dk) — listede gösterilir. */
  minutes: number;
  /** Kapak görseli (mutlak URL ya da DDragon yolu); yoksa kapaksız kart. */
  cover?: string;
  blocks: Block[];
}

/**
 * Panelden gelen blok JSON'unu güvenli Block[]'e çevirir. Bilinmeyen tipler
 * ve bozuk alanlar SESSİZCE düşer: yazının tamamının kaybolmasındansa tek
 * bloğun görünmemesi yeğdir. (Backend zaten JSON geçerliliğini doğruluyor;
 * burada şekil doğrulaması yapılır — panel yeni bir blok tipini eski
 * frontend'e gönderirse sayfa çökmesin.)
 */
export function parseBlocks(json: string): Block[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown): v is string => typeof v === "string";
  const strArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(str);
  const out: Block[] = [];
  for (const b of raw) {
    if (!b || typeof b !== "object") continue;
    const o = b as Record<string, unknown>;
    switch (o.t) {
      case "p":
      case "h2":
      case "h3":
      case "quote":
        if (str(o.x)) out.push({ t: o.t, x: o.x } as Block);
        break;
      case "ul":
        if (strArr(o.x)) out.push({ t: "ul", x: o.x });
        break;
      case "table":
        if (strArr(o.head) && Array.isArray(o.rows) && o.rows.every(strArr)) {
          out.push({ t: "table", head: o.head, rows: o.rows as string[][] });
        }
        break;
      case "image":
        if (str(o.src)) {
          out.push({
            t: "image",
            src: o.src,
            caption: str(o.caption) ? o.caption : undefined,
            alt: str(o.alt) ? o.alt : undefined,
          });
        }
        break;
      case "champions":
        if (strArr(o.names) && o.names.length > 0) {
          out.push({
            t: "champions",
            names: o.names.slice(0, 6),
            caption: str(o.caption) ? o.caption : undefined,
          });
        }
        break;
      case "callout":
        if (str(o.x)) {
          const tone = o.tone === "warn" || o.tone === "tip" ? o.tone : "info";
          out.push({ t: "callout", x: o.x, tone, title: str(o.title) ? o.title : undefined });
        }
        break;
      case "stats":
        if (Array.isArray(o.items)) {
          const items = o.items
            .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
            .filter((i) => str(i.label) && str(i.value))
            .map((i) => ({
              label: i.label as string,
              value: i.value as string,
              hint: str(i.hint) ? i.hint : undefined,
            }));
          if (items.length) out.push({ t: "stats", items });
        }
        break;
      case "divider":
        out.push({ t: "divider" });
        break;
    }
  }
  return out;
}

export const POSTS: Post[] = [
  {
    slug: "how-we-score-matches",
    title: "How We Score Your Matches — And Why We Show the Math",
    description:
      "Most League sites give you a single opaque number after a game. We break the score into laning, mid game and late game — and publish the formula behind every phase.",
    date: "2026-07-28",
    tags: ["Analysis", "Product"],
    minutes: 7,
    blocks: [
      { t: "p", x: "Every League statistics site eventually ships a per-match rating. You finish a game, you get a number, and you are expected to trust it. What almost none of them tell you is how that number was produced — which inputs mattered, how your role changed the weighting, or why the same KDA can be worth 8.4 in one game and 5.1 in another." },
      { t: "p", x: "We think that is backwards. A rating you cannot interrogate is a rating you cannot learn from. So when we built the second version of our match score, we made a rule for ourselves: every component has to be explainable in one sentence, and the breakdown has to be visible in the interface. This article is that explanation, in full." },

      { t: "h2", x: "The problem with end-of-game statistics" },
      { t: "p", x: "The classic approach blends the post-game scoreboard: KDA, damage share, kill participation, vision score. It is easy to compute because the data arrives in a single payload when the match ends. It is also structurally blind to the thing that actually decides League games — when things happened." },
      { t: "p", x: "Consider two mid laners who both finish 6/3/8. The first won lane outright, hit a two-item spike, and spent the mid game converting that lead into towers. The second got flattened in lane, farmed a side wave for twenty minutes, and picked up kills in a chaotic late-game fight the team was already winning. The scoreboard cannot tell them apart. Anyone who watched the game can." },
      { t: "quote", x: "A score built only on final statistics measures the outcome of the game. A score built on the timeline measures your contribution to it." },

      { t: "h2", x: "Splitting the game into phases" },
      { t: "p", x: "Our score divides a match into three windows that correspond to how the game is actually played:" },
      { t: "ul", x: [
        "Laning — the first 14 minutes, when lanes are static and gold differences come from trades, waves and early skirmishes.",
        "Mid game — 14 to 25 minutes, when towers start falling, junglers and mid laners roam, and the first real objective fights happen.",
        "Late game — everything after 25 minutes, where single mistakes cost the entire game and teamfight positioning dominates.",
      ]},
      { t: "p", x: "Each phase gets its own score from 1 to 10. The total is a duration-weighted average, not a simple mean: if a game ends at 22 minutes, the late-game window never happened and contributes nothing. A dominant laning phase in a game that ended at 16 minutes counts for far more than the same laning phase in a 45-minute marathon." },

      { t: "h2", x: "What goes into each phase" },
      { t: "p", x: "Four components carry the weighting, and the mix changes by role:" },
      { t: "table", head: ["Component", "What it measures", "Where it matters most"], rows: [
        ["Lane differential", "Gold and experience against your direct lane opponent at 10 and 15 minutes", "Laning phase, laners"],
        ["Aggression", "Kills, assists and roams outside your own lane, scaled to what your role normally produces", "All phases"],
        ["Survival", "Deaths, weighted more heavily in the early game where a single death compounds", "All phases"],
        ["Objectives", "Presence — as killer or assist — on dragons, barons, towers and turret plates", "Junglers and supports especially"],
      ]},
      { t: "p", x: "Role normalisation is not cosmetic. A support with 40 vision score and 12 assists is playing well; a mid laner with the same line is probably not playing mid. We hold each role to the standard of that role, using distributions taken from high-elo games across every region we track." },

      { t: "h3", x: "The comeback bonus" },
      { t: "p", x: "One extra term exists: if your team was more than 3,000 gold behind at any point and you still won, the final phase receives a bonus of up to 1.5 points. Winning from behind is genuinely harder than protecting a lead, and no scoreboard-only rating can see it — the deficit exists only in the timeline." },

      { t: "h2", x: "Why the breakdown is public" },
      { t: "p", x: "On a match card you do not just see \"6.9\". You see Laning 6.1 · Mid game 8.7 · Late game 5.9. That distribution is the actionable part. A player who consistently posts 7+ in laning and 4s in the late game does not have a mechanics problem; they have a decision-making problem after minute 25, and no single aggregate number would ever have told them that." },
      { t: "p", x: "It also keeps us honest. When the formula is visible, a bad score is falsifiable — you can look at the phase split and tell us it is wrong. That feedback loop is worth more to us than the illusion of a proprietary black box." },

      { t: "h2", x: "What it is not" },
      { t: "p", x: "The score is a statistical estimate, not a verdict. It cannot see the shotcall that set up the play, the ward you placed that prevented a gank, or the champion matchup that made a passive laning phase correct. We publish the components precisely so you can weigh them against what you know happened." },
      { t: "p", x: "It also requires timeline data, which we fetch and fold per match. Games older than our timeline window carry the previous scoring model, and matches where the data never arrived simply show no score rather than a guess." },
    ],
  },

  {
    slug: "playstyle-dna-explained",
    title: "Playstyle DNA: Six Axes That Describe How You Actually Play",
    description:
      "A radar chart is only useful if you know what feeds it. Here is every axis in our Playstyle DNA, the data behind it, and how the evidence-based climbing tips are derived.",
    date: "2026-07-28",
    tags: ["Analysis", "Product"],
    minutes: 6,
    blocks: [
      { t: "p", x: "Win rate tells you whether you are winning. It does not tell you who you are as a player. Two Emerald mid laners with identical win rates can be completely different animals: one snowballs early and fades, the other survives lane and takes over teamfights. Coaching either of them the same way is a waste of everyone's time." },
      { t: "p", x: "Playstyle DNA is our attempt to describe that difference in a way you can act on. It reads your recent ranked games, extracts behaviour rather than outcomes, and places you on six axes — each one normalised for the role you play." },

      { t: "h2", x: "The six axes" },
      { t: "table", head: ["Axis", "What it is built from"], rows: [
        ["Aggression", "Early kills and assists, plus kills outside your own lane (roams), against the baseline for your role"],
        ["Tempo", "How quickly you reach your first core item, and how often your wins end before 28 minutes"],
        ["Objectives", "Your presence on dragons, barons, towers and plates, scaled to game length"],
        ["Discipline", "Deaths per minute and early-game deaths — the axis nobody enjoys reading"],
        ["Economy", "CS per minute and your gold differential at 10 minutes against your lane opponent"],
        ["Vision", "Vision score per minute, held to the standard of your role rather than the lobby"],
      ]},
      { t: "p", x: "Role normalisation matters more here than anywhere else on the site. A support at 2.2 vision score per minute is ordinary. A mid laner at the same number is exceptional. Comparing them on a raw scale would produce a chart that only ever says \"you played support\"." },

      { t: "h3", x: "Archetypes" },
      { t: "p", x: "Your two dominant axes produce a label — Rift Warden, Early Storm, Patient Scaler, and a dozen others. The label is a summary, not a judgement: there is no correct archetype, and the same profile can be a strength on one champion and a liability on another." },

      { t: "h2", x: "Climbing tips, with the receipts attached" },
      { t: "p", x: "Underneath the radar sit a handful of statements about your own games. Every one is a comparison between two buckets of your matches, with the sample size printed next to it. Examples of what the system looks for:" },
      { t: "ul", x: [
        "Game length — do you win short games and lose long ones, or the reverse? This is the single most common actionable pattern we find.",
        "Laning impact — how much does winning your lane actually change your win rate? For some players the answer is \"almost not at all\", which changes what they should practise.",
        "Session fatigue — win rate in the first two games of a session versus the fourth game onwards. When there is a real drop, it is usually the cheapest fix available.",
        "Champion pool — your best champion against the rest of your pool.",
      ]},
      { t: "p", x: "Every bucket requires at least eight games before we say anything. Below that threshold we stay silent rather than dress noise up as insight — a tip built on three games is a coin flip with a confident voice." },

      { t: "h2", x: "How to read it" },
      { t: "p", x: "Start with your two lowest axes and ask whether they are choices or leaks. Low Vision on a mid laner might be a genuine gap. Low Aggression on a scaling ADC in a passive meta might be correct play. The radar describes; you decide which parts to change." },
      { t: "p", x: "Then read the tips, because they are the ones with numbers attached. \"You win 72% of games under 28 minutes and 50% of long games\" is not a personality description — it is a specific instruction about how you should be closing out games." },
    ],
  },

  {
    slug: "lol-classic-season-3-guide",
    title: "LoL Classic: What Actually Changes When You Go Back to Season 3",
    description:
      "Masteries, tier-3 runes, Deathfire Grasp and no free vision. A practical guide to the systems modern League players have never had to think about.",
    date: "2026-07-29",
    tags: ["LoL Classic", "Guides"],
    minutes: 8,
    blocks: [
      { t: "p", x: "LoL Classic is not a nostalgia skin over the current game. It is a different game with the same champion names — the systems underneath were replaced wholesale over the last decade, and the ones returning have consequences most current players have never had to plan around." },
      { t: "p", x: "If you learned League after 2017, this is the shortlist of things that will catch you out, and what to do about them." },

      { t: "h2", x: "1. Runes are bought before the game, not chosen in champ select" },
      { t: "p", x: "There are no keystones. Instead you buy physical rune pages: marks, seals, glyphs and quintessences, each providing flat or scaling stats. Magic penetration marks, armour seals, magic resist glyphs and role-appropriate quints are the default spread for a reason — they are simply the best stats per slot for most champions." },
      { t: "p", x: "The important consequence is that your runes are locked before you know the matchup. There is no adapting after the enemy picks; you build a small set of pages and choose between them." },

      { t: "h2", x: "2. Masteries are a 30-point budget across three trees" },
      { t: "p", x: "Offense, Defense and Utility. The classic splits — 21/9/0 for carries, 9/21/0 for bruisers, 0/9/21 for supports — exist because the trees are shallow and the top-tier keystone talents are worth reaching. Utility in particular is a support's entire identity: gold generation, cooldown reduction and movement speed that no modern rune provides." },

      { t: "h2", x: "3. Vision costs gold, every time" },
      { t: "p", x: "This is the change that most affects how games are played. There are no free trinkets. Every ward is 75 gold out of someone's pocket, and that someone is usually the support, who has no farm. Oracle's Elixir — a consumable that reveals wards until you die — is a 400 gold gamble that entire team compositions were built around." },
      { t: "ul", x: [
        "Maps are darker. Ganks land more often, and jungle tracking is a real skill again.",
        "Supports are gold-starved. Kage's Lucky Pick and Philosopher's Stone are not optional; they are the income.",
        "Teemo, Shaco and Evelynn are meaningfully stronger, because the counterplay costs money.",
      ]},

      { t: "h2", x: "4. Items that no longer exist elsewhere" },
      { t: "table", head: ["Item", "Why it mattered"], rows: [
        ["Deathfire Grasp", "An active that dealt a percentage of the target's maximum health as magic damage. The core of every burst mage combo."],
        ["Atma's Impaler", "Converted maximum health into attack damage — the other half of the Warmog's bruiser build."],
        ["Wriggle's Lantern", "Jungle item with a free ward. In a mode where wards cost gold, that is enormous."],
        ["Malady", "On-hit magic damage and shred, the item that made hybrid Teemo and Kayle work."],
        ["Force of Nature", "Not present in Classic's shop; Spirit Visage covers the magic-resist-plus-regen role instead."],
      ]},

      { t: "h2", x: "5. Champions are their old kits" },
      { t: "p", x: "Sion is the ability-power shield bomb, not the wall-breaking juggernaut. Evelynn has permanent stealth that wards do not reveal. Zilean can double-bomb a target for burst that reads like an assassin's. If your knowledge of a champion comes from the modern game, assume it is wrong until you read the kit." },

      { t: "h2", x: "6. What this means for the first weeks" },
      { t: "p", x: "Early metas in a returning mode are decided by who remembers the systems, not who has the best mechanics. Practical advice for the opening days:" },
      { t: "ul", x: [
        "Buy a rune page for each role you play before you queue. You cannot fix it in champ select.",
        "Budget for vision. If you are the support, your first 800 gold is not an item.",
        "Respect the burst. Deathfire Grasp plus a mage ultimate deletes squishies at a threshold modern League does not have.",
        "Objectives are slower and fights around them last longer. Percent-health damage is rare, so tanks are genuinely tanky.",
      ]},
      { t: "p", x: "We maintain build guides for every launch champion with era-correct items, masteries and rune pages. When Riot exposes the mode in the match API, those pages will switch from hand-written Season 3 knowledge to live tracked statistics — same as the rest of the site." },
    ],
  },
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug) ?? null;
export const sortedPosts = () => [...POSTS].sort((a, b) => b.date.localeCompare(a.date));
