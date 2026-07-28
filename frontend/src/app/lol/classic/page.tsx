import type { Metadata } from "next";
import Link from "next/link";
import { CLASSIC_CHAMPS, CLASSIC_LAUNCH, CLASSIC_UPCOMING, GUIDES, slugOf } from "@/lib/classic/guides";
import { classicChampIcon } from "@/lib/classic/data";
import { championDisplayName } from "@/lib/ddragon";
import { hreflangAlternates } from "@/lib/locales";

// LoL Classic hub'ı (mod çıkışı 2026-07-29 — taze SEO yüzeyi: "lol classic
// tier list/builds" sorguları sıfır otorite geçmişli, ilk giren kazanır).
// İçerik EN (hedef sorgular EN); rehberler elle yazılmış S3 bilgisi.

export const metadata: Metadata = {
  title: "LoL Classic — Champions, Builds & Guides (Season 3 Mode) | report.gg",
  description:
    `League of Legends Classic launches ${CLASSIC_LAUNCH}: a standalone Season 3 game mode with old items, runes and masteries. All 60 launch champions with era-accurate build guides.`,
  alternates: { canonical: "/lol/classic", languages: hreflangAlternates("/lol/classic") },
};

const CARD = { background: "var(--card)", border: "1px solid var(--t08)", borderRadius: 16 } as const;

export default function ClassicHub() {
  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <h1 className="serif" style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}>
        LoL Classic — Season 3, Reborn
      </h1>
      <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.7, color: "var(--mut)", maxWidth: 780 }}>
        League of Legends Classic is Riot&apos;s standalone &quot;greatest hits&quot; mode built on
        Season 3: old champion kits, the original item shop, runes and mastery trees.
        It goes live on <strong>{CLASSIC_LAUNCH}</strong>. Below are the 60 launch champions —
        each links to an era-accurate build guide written from Season 3 play, with the
        original icons. Live-tracked Classic stats will appear here the moment Riot exposes
        the mode in the match API.
      </p>

      <h2 style={{ fontSize: 15, fontWeight: 800, margin: "28px 0 12px" }}>
        All 60 Launch Champions &amp; Builds
      </h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 10 }}>
        {CLASSIC_CHAMPS.map((c) => (
          <Link key={c} href={`/lol/classic/${slugOf(c)}`}
            style={{ ...CARD, padding: 10, textAlign: "center", textDecoration: "none", color: "var(--ink)", opacity: GUIDES[c] ? 1 : 0.75 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={classicChampIcon(c)} alt={`${championDisplayName(c)} LoL Classic build`}
              width={52} height={52} style={{ borderRadius: 12 }} />
            <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 6 }}>{championDisplayName(c)}</div>
          </Link>
        ))}
      </div>

      <h2 style={{ fontSize: 15, fontWeight: 800, margin: "28px 0 12px" }}>
        Rumored Future Additions
      </h2>
      <p style={{ margin: 0, fontSize: 13, color: "var(--mut)" }}>{CLASSIC_UPCOMING.join(" · ")}</p>

      <h2 style={{ fontSize: 15, fontWeight: 800, margin: "28px 0 12px" }}>What is LoL Classic?</h2>
      <div style={{ ...CARD, padding: 18, maxWidth: 780, fontSize: 13.5, lineHeight: 1.7, color: "var(--mut)" }}>
        A separate client queue where League plays like it did in 2013: Deathfire Grasp,
        Wriggle&apos;s Lantern, 21-point mastery trees, tier-3 runes — and none of the modern
        systems. It is not a temporary event; Riot describes it as an ongoing mode with
        champions added over time.
      </div>
    </main>
  );
}
