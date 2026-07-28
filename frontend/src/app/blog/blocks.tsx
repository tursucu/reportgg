import type { Block } from "@/lib/blog/posts";

// Blog blok renderer'ı — yapılandırılmış içerik (markdown parser yok).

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
        }
      })}
    </>
  );
}
