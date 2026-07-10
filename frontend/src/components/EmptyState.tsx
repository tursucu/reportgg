/** Riftline's "cute empty state" card: emoji circle + serif title + body. */
export default function EmptyState({
  emoji,
  title,
  body,
  dashed = false,
}: {
  emoji: string;
  title: string;
  body: string;
  dashed?: boolean;
}) {
  return (
    <div
      style={{
        background: "var(--card)",
        border: dashed ? "1px dashed var(--t22)" : "1px solid var(--t08)",
        borderRadius: 20,
        padding: "56px 32px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          background: "var(--t05)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 24,
        }}
      >
        {emoji}
      </div>
      <div
        style={{
          marginTop: 16,
          fontFamily: "var(--font-lora), serif",
          fontSize: 20,
          fontWeight: 600,
        }}
      >
        {title}
      </div>
      <div
        style={{
          marginTop: 8,
          fontSize: 14,
          lineHeight: 1.6,
          color: "var(--mut)",
          maxWidth: 400,
        }}
      >
        {body}
      </div>
    </div>
  );
}
