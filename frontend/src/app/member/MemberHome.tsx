"use client";

import { usePrefs } from "@/lib/prefs";
import { MemberCard, MemberShell } from "./shell";

// Hesap ana sayfası (member.report.gg kökü). Oturum altyapısı RSO fazında
// gelecek; şimdilik dürüst boş durum + girişe yönlendirme.

export default function MemberHome({ loginHref }: { loginHref: string }) {
  const { L } = usePrefs();
  return (
    <MemberShell>
      <MemberCard>
        <div className="serif" style={{ fontSize: 21 }}>{L.memberAccount}</div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.65, color: "var(--mut)" }}>
          {L.memberNotSigned}
        </p>
        <a
          href={loginHref}
          style={{
            display: "block",
            padding: "12px 16px",
            borderRadius: 12,
            background: "#BC5A3C",
            color: "#FBF9F4",
            fontWeight: 800,
            fontSize: 14,
            textDecoration: "none",
          }}
        >
          {L.memberGoLogin}
        </a>
      </MemberCard>
    </MemberShell>
  );
}
