/** Rota geçişinde ANINDA görünen yükleme iskeleti (SSR fetch sürerken). */
export default function Loading() {
  return (
    <main
      style={{
        maxWidth: 1120,
        margin: "0 auto",
        padding: "120px 24px",
        width: "100%",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: "50%",
          border: "3px solid var(--t08)",
          borderTopColor: "#BC5A3C",
          animation: "rlspin .7s linear infinite",
        }}
      />
    </main>
  );
}
