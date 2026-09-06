import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import ChampionDetailClient from "../../ChampionDetailClient";
import { canonicalChampion } from "../../slug";
import { fetchDetail, LANE_ROLE, type LaneParam } from "../../detail";
import { championDisplayName, laneLabel } from "@/lib/ddragon";
import { SITE_URL, ogChampion } from "@/lib/site";
import { seoFor } from "@/lib/seoStrings";
import { requestLang, resolveStrings, seoAlternates } from "@/lib/i18nServer";
import { tpl } from "@/lib/i18n";

// Koridor sayfaları: /lol/champions/Garen/build/top
//
// Neden ayrı URL: "garen top build", "ahri mid runes" gibi aramalar kendi
// intent'ini taşıyor ve rakip (op.gg) bunları AYRI sayfayla karşılıyor
// (/build/{position}, sitemap'te 865 URL). Bizde koridor yalnız `?lane=`
// sorgu parametresiydi — üstelik robots.txt Googlebot'a `/*?*` yolunu
// kapattığı için bu yüzey arama motoruna tamamen GÖRÜNMEZDİ.
//
// ── Örneklem eşiği: ÜÇ durumlu, KASITLI (QA sorusu 2026-08-20) ────────────
//   maç = 0            → notFound() (gerçek 404 + 404 UI)
//   0 < maç < eşik     → 200 + `noindex, follow`, sayfa GERÇEK veriyle çizilir
//   maç ≥ eşik         → 200 + indekslenebilir + sitemap'te
// Eşik = rol payı ≥ %5 VE ≥ 200 maç (sitemap üreticisiyle birebir aynı:
// app/sitemap/[file]/route.ts satır ~81 — ikisi ayrışırsa sitemap noindex
// URL yayınlar).
//
// Orta durum neden 404 DEĞİL: bu sayfalar boş şablon değil, o koridorda
// fiilen oynanmış maçlardan üretilmiş veri gösteriyor (rün/eşya/eşleşme).
// Veriye sahip bir sayfaya 404 vermek kullanıcıya yalan söylemek olur ve
// şampiyon detayındaki koridor anahtarını kırar (düşük paylı roller
// segmentte gizli ama URL'den açılabiliyor — bilinçli bir kaçış yolu).
// SEO riski zaten `noindex` + sitemap dışı bırakma ile kapanıyor: bu URL'ler
// arama motoruna hiç görünmüyor, yani "ince şablon sayfa" sayımına girmiyor.
// AdSense reddinin gerekçesi olan sınıf, VERİSİ OLMAYAN şablonlardı — o
// sınıf yukarıdaki ilk kural (maç = 0 → 404) ile kapatıldı.

export const LANES = ["top", "jungle", "mid", "adc", "support"] as const;

/** Bu koridorda anlamlı örneklem var mı (rol payı ≥%5 ve ≥200 maç). */
function laneRow(
  roles: { role: string; games: number; winrate: number }[] | undefined,
  lane: string,
) {
  const role = LANE_ROLE[lane];
  if (!role || !roles?.length) return null;
  const total = roles.reduce((n, r) => n + r.games, 0);
  const row = roles.find((r) => r.role === role);
  if (!row || total === 0) return null;
  return row.games / total >= 0.05 && row.games >= 200 ? row : null;
}

/**
 * Koridorda HİÇ maç var mı. Sıfırsa sayfa hiç açılmaz (gerçek 404):
 * "Ahri support build" gibi URL'ler tamamen boş bir şablon çiziyordu —
 * AdSense reddinin gerekçesindeki "şablon sayfa" sınıfının tam olarak bu.
 * 0 < maç < eşik aralığı 200 döner ama noindex'tir (aşağıdaki laneRow).
 */
function laneGames(
  roles: { role: string; games: number }[] | undefined,
  lane: string,
): number {
  const role = LANE_ROLE[lane];
  return roles?.find((r) => r.role === role)?.games ?? 0;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string; lane: string }>;
}): Promise<Metadata> {
  const { name, lane } = await params;
  const champId = decodeURIComponent(name);
  if (!LANES.includes(lane as (typeof LANES)[number]) || !(await canonicalChampion(name))) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const lang = await requestLang();
  const data = await fetchDetail(champId, LANE_ROLE[lane] ?? null);
  const detail = data?.championDetail;
  if (detail && laneGames(detail.roles, lane) === 0) {
    return { title: "404 · report.gg", robots: { index: false, follow: true } };
  }
  const row = laneRow(detail?.roles, lane);
  const display = championDisplayName(champId);
  const laneName = laneLabel(LANE_ROLE[lane] ?? "", lang);

  const S = seoFor(lang);
  const vars = {
    name: display,
    lane: laneName,
    patch: detail?.patch ?? "",
    games: (row?.games ?? 0).toLocaleString("en-US"),
    wr: row ? row.winrate.toFixed(1) : "",
  };
  // Yama/örneklem yoksa şablonda boşluk kalır ("LoL  | report.gg"): sarkan
  // parçalar toplanır, head'de asla yarım cümle görünmez.
  const tidy = (v: string) =>
    v
      .replace(/—\s*LoL\s*(?=\|)/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.])/g, "$1")
      .trim();
  const title = tidy(tpl(S.lane_t ?? "", vars));
  const description = tidy(tpl(S.lane_d ?? "", vars));
  const path = `/lol/champions/${champId}/build/${lane}`;
  return {
    title,
    description,
    alternates: await seoAlternates(path),
    openGraph: {
      title,
      description,
      url: path,
      images: [ogChampion(champId, display)],
    },
    twitter: { card: "summary_large_image", title, description },
    // Örneklemi yetersiz koridor indekslenmez (ince sayfa üretmeyelim).
    robots: row ? undefined : { index: false, follow: true },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string; lane: string }>;
}) {
  const { name, lane } = await params;
  if (!LANES.includes(lane as (typeof LANES)[number])) notFound();

  const champId = decodeURIComponent(name);
  const canonical = await canonicalChampion(name);
  if (!canonical) notFound();
  if (canonical !== champId) permanentRedirect(`/lol/champions/${canonical}/build/${lane}`);

  const initial = await fetchDetail(champId, LANE_ROLE[lane] ?? null);
  // Bu şampiyon bu koridorda hiç oynanmıyorsa sayfa yok (boş şablon üretmeyiz).
  // Veri gelmiyorsa (backend arızası) 404 vermeyiz — initial null ise geçeriz.
  if (initial?.championDetail && laneGames(initial.championDetail.roles, lane) === 0) notFound();
  const display = championDisplayName(champId);
  const lang = await requestLang();
  const laneName = laneLabel(LANE_ROLE[lane] ?? "", lang);

  const breadcrumbJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/lol/champions` },
      {
        "@type": "ListItem",
        position: 2,
        name: display,
        item: `${SITE_URL}/lol/champions/${champId}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: laneName,
        item: `${SITE_URL}/lol/champions/${champId}/build/${lane}`,
      },
    ],
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <ChampionDetailClient
        key={`${name}/build/${lane}`}
        name={name}
        initial={initial}
        initialLane={lane as LaneParam}
        facetPath={`/build/${lane}`}
        headingSuffix={tpl(resolveStrings(lang).h1LaneBuild, { lane: laneName })}
      />
    </>
  );
}
