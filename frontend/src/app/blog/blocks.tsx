import type { Block } from "@/lib/blog/posts";
import { DD_PATCH } from "@/lib/ddragon";

// Blog blok renderer'ı — yapılandırılmış içerik (markdown parser yok).
//
// Görsel bloklar (image/champions/callout/stats/divider) 2026-08-02'de
// eklendi: yazılar düz metin duvarıydı. Görseller <img> ile çizilir —
// next/image uzak alan adı yapılandırması ister, kaynaklar (DDragon +
// editörün verdiği mutlak URL'ler) değişken.

const CALLOUT_TONES = {
  info: { bar: "#5F7E8C", bg: "rgba(95,126,140,.10)" },
  tip: { bar: "#BC5A3C", bg: "rgba(188,90,60,.10)" },
  warn: { bar: "#9A7A4F", bg: "rgba(154,122,79,.12)" },
} as const;

const splash = (name: string) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${name}_0.jpg`;
const square = (name: string) =>
  `https://ddragon.leagueoflegends.com/cdn/${DD_PATCH}/img/champion/${name}.png`;

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h2":
            return (
              <h2 key={i} className="serif" style={{ fontSize: 21, margin: "34px 0 12px", letterSpacing: "-.01em" }}>
                {b.x}
              </h2>
            );
          case "h3":
            return (
              <h3 key={i} style={{ fontSize: 15.5, fontWeight: 800, margin: "26px 0 8px" }}>
                {b.x}
              </h3>
            );
          case "p":
            return (
              <p key={i} style={{ margin: "0 0 14px", fontSize: 15, lineHeight: 1.8, color: "var(--mut)" }}>
                {b.x}
              </p>
            );
          case "ul":
            return (
              <ul key={i} style={{ margin: "0 0 16px", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8 }}>
                {b.x.map((li, j) => (
                  <li key={j} style={{ fontSize: 14.5, lineHeight: 1.7, color: "var(--mut)" }}>{li}</li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote key={i} style={{
                margin: "20px 0", padding: "14px 18px", borderLeft: "3px solid #BC5A3C",
                background: "var(--t05)", borderRadius: "0 12px 12px 0",
                fontSize: 15, lineHeight: 1.7, fontStyle: "italic", color: "var(--ink)",
              }}>
                {b.x}
              </blockquote>
            );
          case "table":
            return (
              <div key={i} style={{ overflowX: "auto", margin: "0 0 20px" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                  <thead>
                    <tr>
                      {b.head.map((h) => (
                        <th key={h} style={{
                          textAlign: "left", padding: "9px 12px", borderBottom: "1px solid var(--t10)",
                          fontSize: 11.5, fontWeight: 800, letterSpacing: ".04em",
                          textTransform: "uppercase", color: "var(--faint)",
                        }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci} style={{
                            padding: "10px 12px", borderBottom: "1px solid var(--t08)",
                            lineHeight: 1.6, color: ci === 0 ? "var(--ink)" : "var(--mut)",
                            fontWeight: ci === 0 ? 700 : 400,
                          }}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "image":
            return (
              <figure key={i} style={{ margin: "24px 0" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={b.src}
                  alt={b.alt ?? b.caption ?? ""}
                  loading="lazy"
                  style={{
                    width: "100%", height: "auto", display: "block",
                    borderRadius: 14, border: "1px solid var(--t08)",
                  }}
                />
                {b.caption && (
                  <figcaption style={{
                    marginTop: 8, fontSize: 12, color: "var(--faint)", textAlign: "center",
                  }}>{b.caption}</figcaption>
                )}
              </figure>
            );
          case "champions":
            return (
              <figure key={i} style={{ margin: "24px 0" }}>
                <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 4 }}>
                  {b.names.map((n) => (
                    <div key={n} style={{ flex: "1 1 0", minWidth: 120 }}>
                      <div style={{
                        position: "relative", borderRadius: 12, overflow: "hidden",
                        border: "1px solid var(--t08)", aspectRatio: "308 / 560",
                      }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={splash(n)}
                          alt={n}
                          loading="lazy"
                          style={{
                            width: "100%", height: "100%", objectFit: "cover",
                            objectPosition: "center 22%", display: "block",
                          }}
                        />
                      </div>
                      <div style={{
                        marginTop: 6, display: "flex", alignItems: "center", gap: 6,
                        fontSize: 12, fontWeight: 700,
                      }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={square(n)} alt="" width={18} height={18}
                          style={{ borderRadius: 4 }} loading="lazy" />
                        {n}
                      </div>
                    </div>
                  ))}
                </div>
                {b.caption && (
                  <figcaption style={{
                    marginTop: 8, fontSize: 12, color: "var(--faint)", textAlign: "center",
                  }}>{b.caption}</figcaption>
                )}
              </figure>
            );
          case "callout": {
            const tone = CALLOUT_TONES[b.tone ?? "info"];
            return (
              <aside key={i} style={{
                margin: "20px 0", padding: "14px 18px", borderRadius: 14,
                background: tone.bg, borderLeft: `3px solid ${tone.bar}`,
              }}>
                {b.title && (
                  <div style={{
                    fontSize: 11.5, fontWeight: 800, letterSpacing: ".05em",
                    textTransform: "uppercase", color: tone.bar, marginBottom: 6,
                  }}>{b.title}</div>
                )}
                <div style={{ fontSize: 14.5, lineHeight: 1.7, color: "var(--ink)" }}>{b.x}</div>
              </aside>
            );
          }
          case "stats":
            return (
              <div key={i} style={{
                margin: "22px 0", display: "grid", gap: 10,
                gridTemplateColumns: `repeat(auto-fit, minmax(120px, 1fr))`,
              }}>
                {b.items.map((s, j) => (
                  <div key={j} style={{
                    padding: "14px 16px", borderRadius: 14,
                    background: "var(--card)", border: "1px solid var(--t08)",
                  }}>
                    <div className="serif" style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-.01em" }}>
                      {s.value}
                    </div>
                    <div style={{
                      marginTop: 2, fontSize: 11, fontWeight: 800, letterSpacing: ".04em",
                      textTransform: "uppercase", color: "var(--faint)",
                    }}>{s.label}</div>
                    {s.hint && (
                      <div style={{ marginTop: 4, fontSize: 11.5, color: "var(--mut)", lineHeight: 1.5 }}>
                        {s.hint}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          case "divider":
            return (
              <hr key={i} style={{
                margin: "30px 0", border: 0, borderTop: "1px solid var(--t08)",
              }} />
            );
        }
      })}
    </>
  );
}
