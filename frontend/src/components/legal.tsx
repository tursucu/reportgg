// Yasal sayfaların (privacy/terms) ortak iskeleti — statik sunucu bileşeni,
// site token'larıyla sade düzyazı düzeni. İçerik her dilde sabit İngilizce.

export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "44px 24px 90px", width: "100%" }}>
      <h1
        className="serif"
        style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}
      >
        {title}
      </h1>
      <div style={{ marginTop: 8, fontSize: 12.5, color: "var(--faint)" }}>
        Last updated: {updated}
      </div>
      <div style={{ marginTop: 26 }}>{children}</div>
    </main>
  );
}

export function LegalSection({
  heading,
  children,
}: {
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <section style={{ marginTop: 22 }}>
      <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: "0 0 8px", color: "var(--ink)" }}>
        {heading}
      </h2>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "var(--mut)" }}>
        {children}
      </p>
    </section>
  );
}
