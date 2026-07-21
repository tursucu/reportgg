"use client";

import { usePrefs } from "@/lib/prefs";
import { MemberCard, MemberShell } from "../../shell";

// Giriş kartı: RSO client id env'de yoksa buton "onay bekleniyor" modunda.
// redirect_url op.gg paritesi — girişten sonra dönülecek adres; RSO fazında
// state parametresiyle callback'e taşınacak, şimdilik akışa hazır duruyor.

export default function LoginClient({
  rsoClientId,
  redirectUrl,
  callbackUrl,
}: {
  rsoClientId: string;
  redirectUrl: string;
  callbackUrl: string;
}) {
  const { L } = usePrefs();

  const authUrl =
    rsoClientId &&
    `https://auth.riotgames.com/authorize?client_id=${encodeURIComponent(rsoClientId)}` +
      `&redirect_uri=${encodeURIComponent(callbackUrl)}` +
      `&response_type=code&scope=${encodeURIComponent("openid cpid offline_access")}` +
      `&state=${encodeURIComponent(redirectUrl)}`;

  return (
    <MemberShell>
      <MemberCard>
        <div className="serif" style={{ fontSize: 21 }}>{L.memberSignIn}</div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.65, color: "var(--mut)" }}>
          {L.memberSignInSub}
        </p>
        {authUrl ? (
          <a
            href={authUrl}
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
            {L.memberSignIn}
          </a>
        ) : (
          <>
            <div
              style={{
                padding: "12px 16px",
                borderRadius: 12,
                background: "var(--t07)",
                color: "var(--faint)",
                fontWeight: 800,
                fontSize: 14,
                cursor: "not-allowed",
              }}
            >
              {L.memberSignIn}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--faint)", lineHeight: 1.6 }}>
              {L.memberPending}
            </div>
          </>
        )}
      </MemberCard>
    </MemberShell>
  );
}
