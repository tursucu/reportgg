import { ImageResponse } from "next/og";

// Marka paylaşım kartı (1200×630).
//
// Neden: sitede HİÇ og:image yoktu (2026-08-05 denetim bulgusu R3) — Discord,
// X, WhatsApp, Slack'te paylaşılan her report.gg linki görselsiz tek satır
// olarak çıkıyordu. Rakiplerin hepsinde sabit marka görseli var.
//
// Bu dosya KÖK segmentte: file-based metadata `generateMetadata`'daki
// og:image'ı GEÇERSİZ KILAR ve alt rotalara miras kalır — yani tek dosyayla
// tüm site kapsanır. Daha spesifik kart isteyen segment kendi
// opengraph-image.tsx'ini koyar (bkz. lol/champions/[name]).
//
// Font verilmiyor: satori woff2 okumaz, depodaki fontlarımız woff2. Harici
// font indirmek build'i ağa bağlardı — bu projede bir kez canımızı yaktı
// (bkz. layout.tsx font notu). ImageResponse'un gömülü yazı tipi kullanılır;
// kart kimliğini tipografi değil renk/düzen taşır.

export const alt = "report.gg — League of Legends stats, builds and tier list";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#161410",
          padding: "72px 80px",
          position: "relative",
        }}
      >
        {/* terracotta üst şerit — marka aksanı */}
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

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                background: "#bc5a3c",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 32,
                fontWeight: 700,
                color: "#fbf9f4",
              }}
            >
              r
            </div>
            <div style={{ fontSize: 40, fontWeight: 700, color: "#ede8dd", letterSpacing: -1 }}>
              report.gg
            </div>
          </div>

          <div
            style={{
              marginTop: 44,
              fontSize: 66,
              fontWeight: 700,
              color: "#ede8dd",
              lineHeight: 1.14,
              letterSpacing: -2,
              maxWidth: 900,
            }}
          >
            League of Legends stats, builds &amp; tier list
          </div>

          <div style={{ marginTop: 24, fontSize: 30, color: "#a29a8a", maxWidth: 860, lineHeight: 1.4 }}>
            Search any Riot ID for match history, rank and per-game LP.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {["Builds", "Runes", "Counters", "Tier list", "Leaderboards"].map((t) => (
            <div
              key={t}
              style={{
                display: "flex",
                padding: "10px 22px",
                borderRadius: 999,
                border: "2px solid rgba(237, 232, 221, 0.18)",
                fontSize: 24,
                color: "#c6bfb0",
              }}
            >
              {t}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
