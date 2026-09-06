import { ImageResponse } from "next/og";
import { championDisplayName, championSplash } from "@/lib/ddragon";
import { fetchDetail } from "./detail";

// Şampiyona özel paylaşım kartı: splash art + gerçek yama/WR/örneklem.
//
// Kök segmentteki marka kartını (app/opengraph-image.tsx) bu segment ve TÜM
// alt rotaları için geçersiz kılar — /counters, /items, /runes, /skills,
// /build/{lane} ve /vs/{rakip} da bu kartı alır (file-based metadata en yakın
// segmentten çözülür). Öncesi 120×120 şampiyon ikonuydu: sosyal kart olarak
// işe yaramayacak kadar küçük, Twitter'da "summary" karesine düşüyordu.
//
// Veri fetchDetail cache'ini paylaşır — sayfa zaten aynı sorguyu yapıyor,
// kart ek backend yükü getirmez. Veri gelmezse yalnız isim basılır.

export const alt = "Champion build, runes and counters on report.gg";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const champId = decodeURIComponent(name);
  const display = championDisplayName(champId);

  const data = await fetchDetail(champId, null).catch(() => null);
  const detail = data?.championDetail;
  const roles = detail?.roles ?? [];
  const primary = roles[0];
  const games = roles.reduce((s, r) => s + r.games, 0);

  const stat = (label: string, value: string) => (
    <div key={label} style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ fontSize: 22, color: "#857d6e", textTransform: "uppercase", letterSpacing: 1 }}>
        {label}
      </div>
      <div style={{ fontSize: 44, fontWeight: 700, color: "#ede8dd", marginTop: 4 }}>{value}</div>
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#161410" }}>
        {/* splash: sağ yarıda, sola doğru karartma geçişiyle */}
        <img
          src={championSplash(champId)}
          alt=""
          width={1200}
          height={630}
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            width: 760,
            height: 630,
            objectFit: "cover",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            display: "flex",
            background: "linear-gradient(90deg, #161410 34%, rgba(22,20,16,0.72) 58%, rgba(22,20,16,0.25) 100%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: 14,
            background: "#bc5a3c",
            display: "flex",
          }}
        />

        <div
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "70px 80px",
            width: 720,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 26, fontWeight: 700, color: "#bc5a3c", letterSpacing: 1 }}>
              REPORT.GG
            </div>
            <div
              style={{
                marginTop: 22,
                fontSize: 82,
                fontWeight: 700,
                color: "#ede8dd",
                letterSpacing: -2,
                lineHeight: 1.05,
              }}
            >
              {display}
            </div>
            {/* Tek metin düğümü: satori, birden çok çocuğu olan her div'de
                açık `display` ister — iki parçaya bölünürse render patlar. */}
            <div style={{ marginTop: 14, fontSize: 32, color: "#c6bfb0" }}>
              {`Build, runes & counters${detail?.patch ? ` · Patch ${detail.patch}` : ""}`}
            </div>
          </div>

          {primary && games > 0 && (
            <div style={{ display: "flex", gap: 56 }}>
              {stat("Win rate", `${primary.winrate.toFixed(1)}%`)}
              {stat("Games", games.toLocaleString("en-US"))}
            </div>
          )}
        </div>
      </div>
    ),
    size,
  );
}
