import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import { requestLang, resolveStrings } from "@/lib/i18nServer";

// Oyun Tarzı DNA şeffaflık sayfası — vizyonun çekirdeği: rakiplerin kapalı
// kutu skorlarına karşı HESABI GÖSTERİLEN analiz. Eksen formülleri, arketip
// sözlüğü, benchmark ve reçete metodolojisi burada açıklanır (profildeki
// kartın "nasıl hesaplanıyor?" linki buraya gelir). Uzun metinler sayfa-yerel
// sözlükte (en+tr; diğer 12 dil EN görür) — global i18n şişmesin; eksen ve
// arketip ADLARI global sözlükten gelir (kartla birebir aynı terimler).

export const metadata: Metadata = {
  title: "Playstyle DNA — How Your Profile Is Calculated | report.gg",
  description:
    "Every formula behind the report.gg Playstyle DNA card: the six behaviour axes, role normalization, archetypes, tier benchmarks and evidence-based climbing recipes. No black boxes.",
  alternates: { canonical: "/lol/dna", languages: hreflangAlternates("/lol/dna") },
};

const AX_ORDER = ["aggression", "tempo", "objective", "discipline", "economy", "vision"] as const;

const ARCH_KEYS = [
  "arch_aggression_discipline", "arch_aggression_economy", "arch_aggression_objective",
  "arch_aggression_tempo", "arch_aggression_vision", "arch_discipline_economy",
  "arch_discipline_objective", "arch_discipline_tempo", "arch_discipline_vision",
  "arch_economy_objective", "arch_economy_tempo", "arch_economy_vision",
  "arch_objective_tempo", "arch_objective_vision", "arch_tempo_vision",
] as const;

type Prose = {
  intro: string[];
  sampleTitle: string;
  sample: string[];
  axesTitle: string;
  axesIntro: string[];
  ax: Record<(typeof AX_ORDER)[number], string>;
  archTitle: string;
  arch: string[];
  benchTitle: string;
  bench: string[];
  focusTitle: string;
  focus: string[];
  recipesTitle: string;
  recipesIntro: string[];
  recipeItems: string[];
  honestyTitle: string;
  honesty: string[];
};

const PROSE: Record<"en" | "tr", Prose> = {
  en: {
    intro: [
      "Playstyle DNA is the behaviour profile on your report.gg summoner page: six axes drawn from your own recent ranked games, an archetype named after your two strongest axes, and climbing recipes backed by your own win rates.",
      "Most sites give you a single opaque grade. Our position is the opposite: every number on the card can be explained, and this page is that explanation. Same open Riot data — the difference is that we show the math.",
    ],
    sampleTitle: "The sample",
    sample: [
      "The card reads your last 60 ranked solo queue games. Axes need timeline-derived features (minute-by-minute events), which we compute once when a game is ingested — so only games analyzed at that depth count toward the axes; the number of such games is printed right under the archetype. Recipes can use the whole sample.",
      "Remakes and games under 5 minutes are excluded. If there is no usable sample, the card simply does not appear — we do not fill gaps with guesses.",
    ],
    axesTitle: "The six axes",
    axesIntro: [
      "Each axis is a 0–100 score. For every game we compute a contribution between 0 and 1, then average the contributions across your sample. Raw inputs are normalized by role baselines (a support's CS/min is not judged like a mid laner's); the baseline constants were derived from Master+ aggregate averages and are fixed, not personalized.",
    ],
    ax: {
      aggression:
        "Aggression — laning-phase kills, assists (weighted 0.6) and roam kills outside your own lane (weighted 0.7), measured against your role's baseline; blended 75/25 with your kill participation across the game.",
      tempo:
        "Tempo — how early you reach your first core item versus the typical 14–17 minute band for your role (70%), blended with the share of your wins that finish before 28 minutes (30%). Closing early counts as tempo evidence.",
      objective:
        "Objectives — your killer or assist credit on epic monsters, towers and turret plates, normalized by game length so long games don't inflate the score.",
      discipline:
        "Discipline — starts from 1.0 and decays with laning-phase deaths (−0.45 each) and with your deaths per minute across the game. Dying rarely at the right times keeps it high.",
      economy:
        "Economy — half CS per minute against your role baseline, half your gold lead over your lane opponent at 10 minutes (from timeline snapshots; if no opponent could be resolved, the gold half stays neutral).",
      vision:
        "Vision — vision score per minute against your role baseline. Supports are expected to ward far more than laners; the baseline handles that.",
    },
    archTitle: "Archetypes",
    arch: [
      "Your archetype is simply the pair of your two highest axes — no hidden clustering. Fifteen combinations exist:",
    ],
    benchTitle: "The benchmark layer",
    bench: [
      "The dashed polygon on the radar is the average of players in your ranked tier, computed with exactly the same per-game formula and the same mixing weights as your own axes — a different formula would make the comparison dishonest.",
      "We prefer the tightest honest comparison group: your tier and your main role. If that bucket has fewer than 100 analyzed games we widen it to your whole tier, then to all analyzed players, and the legend always says which group you are seeing. Benchmark averages accumulate from every game we analyze, across patches — behaviour shifts far slower than the meta.",
    ],
    focusTitle: "The focus suggestion",
    focus: [
      "If one of your axes sits 8 or more points below your comparison group's average, the card names the single largest gap as a focus. It is a statement about evidence, not style: no benchmark, no suggestion.",
    ],
    recipesTitle: "Climbing recipes",
    recipesIntro: [
      "Recipes are A/B comparisons inside your own games. Every bucket needs at least 8 games before we say anything, and both win rates plus sample sizes are always printed — you can check the claim against your own match history.",
    ],
    recipeItems: [
      "Game length — win rate in games under 28 minutes versus games past 32 minutes; shown when the gap is at least 8 points.",
      "Lane impact — win rate when your laning-phase score is 6.5+ versus 4.5 or lower (the phase score from Score v2).",
      "Session fatigue — win rate in games 1–2 of a play session versus game 4 onwards on the same day; shown only when there is a real drop.",
      "Pool focus — your most-played champion versus the rest of your pool; shown when the gap is at least 6 points.",
    ],
    honestyTitle: "What we refuse to do",
    honesty: [
      "No axis, archetype, benchmark or recipe is ever estimated from data we don't have. Thin sample → the element is hidden, not faked. That is the whole point of a transparent score: when the card says something, you can trace it to games you actually played.",
    ],
  },
  tr: {
    intro: [
      "Oyun Tarzı DNA, report.gg sihirdar sayfandaki davranış profili: kendi son dereceli maçlarından çıkan altı eksen, en güçlü iki ekseninden adını alan bir arketip ve kendi kazanma oranlarınla kanıtlanan tırmanma reçeteleri.",
      "Çoğu site sana tek ve kapalı bir not verir. Bizim duruşumuz tam tersi: karttaki her sayının bir açıklaması var ve bu sayfa o açıklamanın kendisi. Aynı açık Riot verisi — fark, hesabı göstermemiz.",
    ],
    sampleTitle: "Örneklem",
    sample: [
      "Kart son 60 dereceli solo maçını okur. Eksenler timeline-türevli özellikler (dakika dakika olaylar) ister; bunları maç sisteme inerken bir kez hesaplarız — eksenlere yalnız bu derinlikte analiz edilmiş maçlar sayılır ve bu maç sayısı arketipin hemen altında yazar. Reçeteler örneklemin tamamını kullanabilir.",
      "Remake'ler ve 5 dakikadan kısa maçlar dışarıda tutulur. Kullanılabilir örneklem yoksa kart hiç görünmez — boşluğu tahminle doldurmayız.",
    ],
    axesTitle: "Altı eksen",
    axesIntro: [
      "Her eksen 0–100 arası bir puandır. Her maç için 0-1 arası bir katkı hesaplanır, katkıların ortalaması alınır. Ham girdiler rol tabanlarına normalize edilir (bir destek oyuncusunun CS/dk'sı orta koridorcununki gibi yargılanmaz); taban sabitleri Master+ agregat ortalamalarından türetilmiştir, sabittir ve kişiselleştirilmez.",
    ],
    ax: {
      aggression:
        "Agresyon — koridor fazındaki kill'ler, asistler (0.6 ağırlık) ve kendi koridorunun dışındaki roam kill'leri (0.7 ağırlık), rolünün tabanına oranlanır; maç genelindeki kill katılımınla 75/25 karıştırılır.",
      tempo:
        "Tempo — ilk çekirdek eşyana rolün tipik 14–17 dakika bandına göre ne kadar erken ulaştığın (%70) + galibiyetlerinin 28 dakikadan önce bitme oranı (%30). Erken kapatmak tempo kanıtıdır.",
      objective:
        "Objektif — epik canavar, kule ve plaka olaylarındaki kill/asist katkın; uzun maçlar puanı şişirmesin diye maç süresine normalize edilir.",
      discipline:
        "Disiplin — 1.0'dan başlar, koridor fazı ölümleriyle (her biri −0.45) ve dakika başına ölümünle azalır. Doğru anda az ölmek yüksek tutar.",
      economy:
        "Kaynak — yarısı rol tabanına oranlı CS/dk, yarısı 10. dakikada koridor rakibine karşı altın farkın (timeline anlık görüntülerinden; rakip çözülemediyse altın yarısı nötr kalır).",
      vision:
        "Vizyon — dakika başına vizyon skorunun rol tabanına oranı. Destekten laner'dan çok daha fazla totem beklenir; bunu taban halleder.",
    },
    archTitle: "Arketipler",
    arch: [
      "Arketipin, en yüksek iki ekseninin çiftinden ibarettir — gizli kümeleme yok. On beş kombinasyon vardır:",
    ],
    benchTitle: "Benchmark katmanı",
    bench: [
      "Radardaki kesikli çokgen, dereceli tier'ındaki oyuncuların ortalamasıdır ve senin eksenlerinle TAMAMEN aynı maç-başı formül ve aynı karışım ağırlıklarıyla hesaplanır — farklı bir formül karşılaştırmayı dürüst olmaktan çıkarırdı.",
      "En dar dürüst kıyas kümesini tercih ederiz: tier'ın + ana rolün. O kovada 100'den az analiz edilmiş maç varsa önce tüm tier'a, sonra tüm analiz edilen oyunculara genişletiriz — lejant hangi kümeyi gördüğünü her zaman söyler. Benchmark ortalamaları analiz ettiğimiz her maçtan, patch'ler boyunca birikir; davranış metadan çok daha yavaş değişir.",
    ],
    focusTitle: "Odak önerisi",
    focus: [
      "Eksenlerinden biri kıyas kümesinin ortalamasının 8 veya daha fazla puan altındaysa kart en büyük açığı odak olarak söyler. Bu bir tarz yargısı değil kanıt cümlesidir: benchmark yoksa öneri de yoktur.",
    ],
    recipesTitle: "Tırmanma reçeteleri",
    recipesIntro: [
      "Reçeteler kendi maçlarının içindeki A/B karşılaştırmalarıdır. Her kova en az 8 maç ister; iki kazanma oranı ve örneklemler her zaman yazılır — iddiayı kendi maç geçmişinden kontrol edebilirsin.",
    ],
    recipeItems: [
      "Maç süresi — 28 dakikadan kısa maçlardaki kazanma oranın ile 32 dakikayı aşanlardaki oranın; fark en az 8 puansa gösterilir.",
      "Koridor etkisi — koridor fazı skorun 6.5+ olduğunda ve 4.5 veya altında kaldığında kazanma oranın (Skor v2'nin faz skoru).",
      "Seans yorgunluğu — bir oturumun 1-2. maçları ile aynı gün 4. maçtan itibaren kazanma oranın; yalnız gerçek bir düşüş varsa gösterilir.",
      "Havuz odağı — en çok oynadığın şampiyon ile havuzunun geri kalanı; fark en az 6 puansa gösterilir.",
    ],
    honestyTitle: "Yapmayı reddettiklerimiz",
    honesty: [
      "Hiçbir eksen, arketip, benchmark veya reçete elimizde olmayan veriden tahmin edilmez. Örneklem inceyse ilgili öğe gizlenir, uydurulmaz. Şeffaf skorun bütün anlamı bu: kart bir şey söylüyorsa, onu gerçekten oynadığın maçlara kadar izleyebilirsin.",
    ],
  },
};

function Paras({ items }: { items: string[] }) {
  return (
    <>
      {items.map((p, i) => (
        <p key={i} style={{ margin: "10px 0 0", fontSize: 14.5, lineHeight: 1.75, color: "var(--mut)" }}>{p}</p>
      ))}
    </>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="serif" style={{ fontSize: 21, letterSpacing: "-.01em", margin: "34px 0 0" }}>
      {children}
    </h2>
  );
}

export default async function Page() {
  const lang = await requestLang();
  const L = resolveStrings(lang);
  const P = PROSE[lang === "tr" ? "tr" : "en"];

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "40px 24px 80px", width: "100%" }}>
      <h1 className="serif" style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}>{L.fpTitle}</h1>
      <Paras items={P.intro} />

      <H2>{P.sampleTitle}</H2>
      <Paras items={P.sample} />

      <H2>{P.axesTitle}</H2>
      <Paras items={P.axesIntro} />
      <ul style={{ margin: "12px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        {AX_ORDER.map((k) => (
          <li key={k} style={{ fontSize: 14, lineHeight: 1.7, color: "var(--mut)" }}>{P.ax[k]}</li>
        ))}
      </ul>

      <H2>{P.archTitle}</H2>
      <Paras items={P.arch} />
      <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 8 }}>
        {ARCH_KEYS.map((k) => {
          const [, a, b] = k.split("_");
          return (
            <span key={k} style={{
              fontSize: 12, padding: "6px 12px", borderRadius: 999,
              background: "var(--card)", border: "1px solid var(--t08)", color: "var(--mut)",
            }}>
              <b style={{ color: "#BC5A3C", fontWeight: 700 }}>{L[k as keyof typeof L] as string}</b>
              {" — "}
              {L[("ax_" + a) as keyof typeof L] as string} + {L[("ax_" + b) as keyof typeof L] as string}
            </span>
          );
        })}
      </div>

      <H2>{P.benchTitle}</H2>
      <Paras items={P.bench} />

      <H2>{P.focusTitle}</H2>
      <Paras items={P.focus} />

      <H2>{P.recipesTitle}</H2>
      <Paras items={P.recipesIntro} />
      <ul style={{ margin: "12px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        {P.recipeItems.map((t, i) => (
          <li key={i} style={{ fontSize: 14, lineHeight: 1.7, color: "var(--mut)" }}>{t}</li>
        ))}
      </ul>

      <H2>{P.honestyTitle}</H2>
      <Paras items={P.honesty} />
    </main>
  );
}
