import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { canonicalChampion } from "../../../champions/[name]/slug";
import { championDisplayName, championIcon, tierLabel } from "@/lib/ddragon";
import { localePath } from "@/lib/locales";
import { requestLang, seoAlternates } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import { tpl } from "@/lib/i18n";
import { serverOp } from "@/lib/serverGql";
import { riotIdToSlug } from "@/lib/riotid";
import { SITE_URL, ogChampion } from "@/lib/site";

// Şampiyon leaderboard'ı (op.gg paritesi: /lol/leaderboards/champions/garen).
// Veri ZATEN vardı — player_champion_stats sezon satırları championDetail.
// topPlayers'ı besliyordu ama yalnız 5 satır ve yalnız şampiyon sayfasının
// içinde. Burası aynı agregatın uzun, indekslenebilir hali: "best ahri
// players" tarzı aramalar için ayrı bir SEO yüzeyi + profillere iç link ağı.

interface Row {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  tier: string | null;
  games: number;
  wins: number;
  winrate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kda: number;
}

async function load(name: string) {
  const champ = await canonicalChampion(name);
  if (!champ) return { champ: null, rows: [] as Row[] };
  const data = await serverOp<{ championLeaderboard: Row[] }>("championLeaderboard", {
    c: champ,
    n: 100,
  });
  return { champ, rows: data?.championLeaderboard ?? [] };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const { champ, rows } = await load(name);
  if (!champ) return { title: "Leaderboard | report.gg" };
  const display = championDisplayName(champ);
  const S = seoFor(await requestLang());
  const vars = { name: display, games: String(rows.length) };
  const path = `/lol/leaderboard/champions/${champ}`;
  return {
    title: tpl(S.lb_t ?? "", vars),
    description: tpl(S.lb_d ?? "", vars),
    alternates: await seoAlternates(path),
    openGraph: { title: tpl(S.lb_t ?? "", vars), url: path, type: "website", images: [ogChampion(champ, display)] },
    // Örneklem yokken indeksleme istemiyoruz: veri gelince kendiliğinden açılır.
    robots: rows.length === 0 ? { index: false, follow: true } : undefined,
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const raw = decodeURIComponent(name);
  const { champ, rows } = await load(name);
  if (!champ) notFound();
  // Şampiyon sayfalarındaki kural: farklı büyük/küçük yazım kanonik URL'e 308.
  if (raw !== champ) permanentRedirect(`/lol/leaderboard/champions/${champ}`);

  const lang = await requestLang();
  const display = championDisplayName(champ);
  const breadcrumb = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
      { "@type": "ListItem", position: 2, name: display, item: `${SITE_URL}/lol/champions/${champ}` },
      {
        "@type": "ListItem",
        position: 3,
        name: "Leaderboard",
        item: `${SITE_URL}/lol/leaderboard/champions/${champ}`,
      },
    ],
  });

  const cell: React.CSSProperties = { padding: "11px 12px", fontSize: 13 };
  const head: React.CSSProperties = {
    padding: "9px 12px",
    fontSize: 10.5,
    fontWeight: 800,
    letterSpacing: ".05em",
    textTransform: "uppercase",
    color: "var(--faint)",
    textAlign: "left",
    borderBottom: "1px solid var(--t10)",
  };

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: "34px 24px 80px", width: "100%" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumb }} />

      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 13,
            flexShrink: 0,
            background: `var(--t05) url('${championIcon(champ)}') center/cover`,
          }}
        />
        <div>
          <h1 className="serif" style={{ fontSize: 27, margin: 0, letterSpacing: "-.01em" }}>
            {tpl(lang === "tr" ? "En İyi {name} Oyuncuları" : "Best {name} Players", {
              name: display,
            })}
          </h1>
          <div style={{ marginTop: 4, fontSize: 13, color: "var(--mut)" }}>
            {lang === "tr"
              ? "Bu sezon en çok oynayan oyuncular — maç sayısına göre sıralı."
              : "Highest-volume players this season, ranked by games played."}
            {" · "}
            <Link
              href={localePath(lang, `/lol/champions/${champ}`)}
              style={{ color: "#BC5A3C", textDecoration: "none", fontWeight: 700 }}
            >
              {tpl(lang === "tr" ? "{name} build rehberi" : "{name} build guide", { name: display })}
            </Link>
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div
          style={{
            marginTop: 26,
            padding: "34px 20px",
            borderRadius: 16,
            background: "var(--card)",
            border: "1px solid var(--t08)",
            textAlign: "center",
            fontSize: 14,
            color: "var(--mut)",
          }}
        >
          {lang === "tr"
            ? "Bu şampiyon için henüz yeterli oyuncu verisi toplanmadı — takip edilen oyuncular oynadıkça liste dolar."
            : "Not enough tracked players on this champion yet — the list fills as the players we track keep playing."}
        </div>
      ) : (
        <div
          style={{
            marginTop: 22,
            background: "var(--card)",
            border: "1px solid var(--t08)",
            borderRadius: 16,
            overflowX: "auto",
          }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
            <thead>
              <tr>
                <th style={{ ...head, width: 52, textAlign: "center" }}>#</th>
                <th style={head}>{lang === "tr" ? "Oyuncu" : "Player"}</th>
                <th style={head}>{lang === "tr" ? "Bölge" : "Region"}</th>
                <th style={head}>{lang === "tr" ? "Rank" : "Rank"}</th>
                <th style={{ ...head, textAlign: "right" }}>{lang === "tr" ? "Maç" : "Games"}</th>
                <th style={{ ...head, textAlign: "right" }}>{lang === "tr" ? "Kazanma" : "Win rate"}</th>
                <th style={{ ...head, textAlign: "right" }}>KDA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.puuid} style={{ borderTop: "1px solid var(--t05)" }}>
                  <td style={{ ...cell, textAlign: "center", color: "var(--faint)", fontWeight: 700 }}>
                    {i + 1}
                  </td>
                  <td style={cell}>
                    <Link
                      href={localePath(
                        lang,
                        `/lol/${r.region.toLowerCase()}/${riotIdToSlug({ name: r.gameName, tag: r.tagLine })}`,
                      )}
                      style={{ color: "inherit", textDecoration: "none", fontWeight: 700 }}
                    >
                      {r.gameName}
                      <span style={{ color: "var(--faint)", fontWeight: 500 }}>#{r.tagLine}</span>
                    </Link>
                  </td>
                  <td style={{ ...cell, color: "var(--mut)", textTransform: "uppercase", fontSize: 12 }}>
                    {r.region}
                  </td>
                  <td style={{ ...cell, color: "var(--mut)", fontSize: 12.5 }}>
                    {r.tier ? tierLabel(r.tier) : "—"}
                  </td>
                  <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{r.games}</td>
                  <td
                    style={{
                      ...cell,
                      textAlign: "right",
                      fontWeight: 700,
                      color: r.winrate >= 52 ? "var(--win)" : r.winrate < 50 ? "var(--loss)" : "var(--sub)",
                    }}
                  >
                    {r.winrate.toFixed(1)}%
                  </td>
                  <td style={{ ...cell, textAlign: "right" }}>
                    <span style={{ fontWeight: 700 }}>{r.kda.toFixed(2)}</span>
                    <span style={{ color: "var(--faint)", fontSize: 11.5, marginLeft: 6 }}>
                      {r.avgKills.toFixed(1)}/{r.avgDeaths.toFixed(1)}/{r.avgAssists.toFixed(1)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p style={{ marginTop: 16, fontSize: 12, color: "var(--faint)", lineHeight: 1.7 }}>
        {lang === "tr"
          ? "Sıralama, takip ettiğimiz oyuncuların bu sezon oynadığı dereceli maçlardan hesaplanır; ismi henüz çözülmemiş hesaplar listelenmez."
          : "Ranking is computed from ranked games played this season by the players we track; accounts whose Riot ID is not yet resolved are omitted."}
      </p>
    </main>
  );
}
