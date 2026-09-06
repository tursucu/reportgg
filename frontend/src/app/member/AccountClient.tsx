"use client";

import { useState } from "react";
import { CardTitle, MemberCard, MemberShell } from "./shell";
import { GhostButton, Note } from "./ui";
import RiotClaimCard from "./RiotClaimCard";
import { authBoolean, type AuthUser } from "@/lib/authApi";
import type { AuthStrings } from "@/lib/authStrings";

// Hesap sayfası: kimlik kartı + Riot hesabı sahiplenme kartı.
// `initial` sunucudan gelir (SSR kuralı); istemci yalnız değişimleri işler.
//
// Alanlar backend'in `Me` tipiyle birebir: id/email/emailVerified/name/
// picture/plan/account/pendingClaim. "Giriş yöntemi" ve "üyelik başlangıcı"
// GraphQL'de YOK — uydurmak yerine gösterilmiyor.

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 14,
        padding: "9px 0",
        borderBottom: "1px solid var(--t06)",
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)" }}>{label}</span>
      <span style={{ fontSize: 13.5, color: "var(--ink)", textAlign: "right" }}>{value}</span>
    </div>
  );
}

export default function AccountClient({
  S,
  base,
  initial,
}: {
  S: AuthStrings;
  base: string;
  initial: AuthUser;
}) {
  const [user, setUser] = useState<AuthUser>(initial);
  const [signingOut, setSigningOut] = useState(false);
  const [resent, setResent] = useState(false);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    await authBoolean("logout");
    // Tam navigasyon: çerez artık yok, sunucu anonim render eder.
    window.location.assign(`${base}/accounts/login`);
  }

  async function resend() {
    if (resent) return;
    await authBoolean("resendVerification");
    setResent(true);
  }

  return (
    <MemberShell backLabel={S.brandBack} wide>
      <MemberCard wide align="left">
        <CardTitle>{S.accountTitle}</CardTitle>
        {!user.emailVerified && (
          <Note tone="info">
            {resent ? S.resendSent : S.emailUnverified}
            {!resent && (
              <>
                {" "}
                <button
                  onClick={resend}
                  style={{
                    border: "none",
                    background: "transparent",
                    padding: 0,
                    color: "var(--accent-text)",
                    fontWeight: 700,
                    fontSize: 12.5,
                    fontFamily: "inherit",
                    cursor: "pointer",
                  }}
                >
                  {S.resendCta}
                </button>
              </>
            )}
          </Note>
        )}
        <div>
          <Row label={S.accountEmail} value={user.email} />
          {user.name && <Row label={S.displayNameLabel} value={user.name} />}
          <Row
            label={S.accountPlan}
            value={user.plan === "premium" ? S.planPremium : S.planFree}
          />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <GhostButton onClick={signOut} disabled={signingOut}>
            {S.signOut}
          </GhostButton>
        </div>
      </MemberCard>

      <RiotClaimCard S={S} user={user} onChange={setUser} />
    </MemberShell>
  );
}
