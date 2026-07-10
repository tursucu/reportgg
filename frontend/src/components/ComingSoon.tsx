"use client";

import EmptyState from "@/components/EmptyState";
import { usePrefs } from "@/lib/prefs";

export default function ComingSoon({ title }: { title: string }) {
  const { L } = usePrefs();
  return (
    <main
      style={{
        maxWidth: 900,
        margin: "0 auto",
        padding: "34px 24px 80px",
        width: "100%",
      }}
    >
      <div
        style={{
          fontFamily: "var(--font-lora), serif",
          fontSize: 27,
          fontWeight: 600,
          letterSpacing: "-.01em",
          marginBottom: 20,
        }}
      >
        {title}
      </div>
      <EmptyState emoji="🏗️" title={L.comingSoonTitle} body={L.comingSoonBody} dashed />
    </main>
  );
}
