"use client";

// member.report.gg yüzeyinin ortak iskeleti (op.gg deseni: member.op.gg —
// ana siteden ayrı, Nav/Footer'sız minimal hesap alanı). basePath: ana
// host'tan /member/... ile erişimde linklere önek; member host'unda boş
// (proxy x-member başlığıyla söyler, sunucuda çözülür — hydration güvenli).

export function MemberShell({
  children,
  backLabel,
  /** Hesap sayfası gibi çok bölümlü ekranlar için geniş sütun. */
  wide = false,
}: {
  children: React.ReactNode;
  backLabel: string;
  wide?: boolean;
}) {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: wide ? "flex-start" : "center",
        padding: wide ? "48px 24px 64px" : "40px 24px",
        gap: 26,
      }}
    >
      <a
        href="https://report.gg"
        style={{ display: "flex", alignItems: "center", gap: 9, textDecoration: "none" }}
      >
        <span
          style={{
            width: 30,
            height: 30,
            borderRadius: 9,
            background: "#BC5A3C",
            color: "#FBF9F4",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 800,
            fontSize: 15,
            fontFamily: "var(--font-lora), serif",
          }}
        >
          R
        </span>
        <span className="serif" style={{ fontSize: 19, color: "var(--ink)" }}>
          report.gg
        </span>
      </a>
      {children}
      <a
        href="https://report.gg"
        style={{ fontSize: 12.5, fontWeight: 600, color: "var(--faint)", textDecoration: "none" }}
      >
        ← {backLabel}
      </a>
    </main>
  );
}

export function MemberCard({
  children,
  wide = false,
  align = "center",
}: {
  children: React.ReactNode;
  wide?: boolean;
  align?: "center" | "left";
}) {
  return (
    <div
      style={{
        width: "100%",
        maxWidth: wide ? 560 : 400,
        padding: wide ? "26px 26px" : "30px 28px",
        borderRadius: 18,
        background: "var(--card)",
        border: "1px solid var(--t08)",
        display: "flex",
        flexDirection: "column",
        gap: 14,
        textAlign: align,
      }}
    >
      {children}
    </div>
  );
}

export function CardTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="serif" style={{ fontSize: 21 }}>
      {children}
    </div>
  );
}

export function CardSub({ children }: { children: React.ReactNode }) {
  return (
    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.65, color: "var(--mut)" }}>{children}</p>
  );
}
