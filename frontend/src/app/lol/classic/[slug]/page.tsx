import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { champFromSlug, CLASSIC_LAUNCH, GUIDES } from "@/lib/classic/guides";
import { classicChampIcon, itemByName, runeByName } from "@/lib/classic/data";
import { championDisplayName } from "@/lib/ddragon";
import { hreflangAlternates } from "@/lib/locales";
import { SITE_URL } from "@/lib/site";

// Tek şampiyonun LoL Classic (S3) rehberi — özgün içerik + kendi depomuzdaki
// dönem ikonları. Rehberi olmayan/bilinmeyen slug hub'a döner.

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const champ = champFromSlug(slug);
  const g = champ ? GUIDES[champ] : null;
  const display = champ ? championDisplayName(champ) : "";
  const title = `${display} LoL Classic Build Guide — Items, Runes & Masteries | report.gg`;
  const description = g
    ? `Season 3 era ${display} build for LoL Classic: ${g.core.join(", ")}, ${g.masteries.split} masteries, rune page and skill order. Written for the ${CLASSIC_LAUNCH} launch.`
    : `LoL Classic build guide for ${display}.`;
  return {
    title,
    description,
    alternates: { canonical: `/lol/classic/${slug}`, languages: hreflangAlternates(`/lol/classic/${slug}`) },
  };
}

function IconRow({ names, kind }: { names: string[]; kind: "item" | "rune" }) {
  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      {names.map((n) => {
        const e = kind === "item" ? itemByName(n) : runeByName(n);
        return (
          <div key={n} style={{ display: "flex", alignItems: "center", gap: 7 }}>
            {e && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={e.icon} alt={`${n} (LoL Classic)`} width={30} height={30}
                style={{ borderRadius: 7, border: "1px solid var(--t10)" }} />
            )}
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>{n}</span>
          </div>
        );
      })}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 22 }}>
      <h2 style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--faint)", margin: "0 0 10px" }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const champ = champFromSlug(slug);
  if (!champ) redirect("/lol/classic");
  const g = GUIDES[champ];
  if (!g) redirect("/lol/classic"); // rehberi henüz yazılmadı → hub (yakında dolacak)
  const display = championDisplayName(champ);

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "LoL Classic", item: `${SITE_URL}/lol/classic` },
      { "@type": "ListItem", position: 2, name: `${display} Build`, item: `${SITE_URL}/lol/classic/${slug}` },
    ],
  });

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <Link href="/lol/classic" style={{ fontSize: 13, fontWeight: 700, color: "var(--faint)", textDecoration: "none" }}>
        ← LoL Classic
      </Link>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={classicChampIcon(champ)} alt={`${display} LoL Classic`} width={72} height={72} style={{ borderRadius: 18 }} />
        <div>
          <h1 className="serif" style={{ fontSize: 28, margin: 0, letterSpacing: "-.01em" }}>
            {display} — LoL Classic Build Guide
          </h1>
          <div style={{ marginTop: 4, fontSize: 13, color: "var(--mut)" }}>
            {g.role} · Season 3 rules · launch {CLASSIC_LAUNCH}
          </div>
        </div>
      </div>

      <p style={{ marginTop: 16, fontSize: 13.5, lineHeight: 1.75, color: "var(--mut)" }}>{g.play}</p>

      <Section title="Starting Items"><IconRow names={g.start} kind="item" /></Section>
      <Section title="Core Build"><IconRow names={g.core} kind="item" /></Section>
      <Section title="Situational"><IconRow names={g.situational} kind="item" /></Section>
      <Section title={`Masteries — ${g.masteries.split}`}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--mut)" }}>{g.masteries.note}</p>
      </Section>
      <Section title="Runes">
        <IconRow names={[g.runes.marks, g.runes.seals, g.runes.glyphs, g.runes.quints]} kind="rune" />
      </Section>
      <Section title="Skill Order">
        <div style={{ fontSize: 14, fontWeight: 800 }}>
          {g.skillOrder.join(" → ")} <span style={{ color: "var(--faint)", fontWeight: 600 }}>(R when available)</span>
        </div>
      </Section>
      <Section title="Summoner Spells">
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{g.summoners.join(" + ")}</div>
      </Section>
    </main>
  );
}
