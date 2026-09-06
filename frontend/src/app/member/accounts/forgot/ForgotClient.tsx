"use client";

import { useState } from "react";
import { CardSub, CardTitle, MemberCard, MemberShell } from "../../shell";
import { Field, Note, PrimaryButton, TextLink } from "../../ui";
import { type AuthStrings } from "@/lib/authStrings";
import { authBoolean } from "@/lib/authApi";

// Şifre sıfırlama isteği. Yanıt HER ZAMAN aynı: "hesap varsa bağlantı yolda".
// Farklı mesaj vermek hangi e-postaların kayıtlı olduğunu sızdırırdı.

export default function ForgotClient({ S, base }: { S: AuthStrings; base: string }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await authBoolean("requestPasswordReset", { email });
    setBusy(false);
    if (res.unavailable) {
      setUnavailable(true);
      return;
    }
    setSent(true);
  }

  return (
    <MemberShell backLabel={S.brandBack}>
      <MemberCard>
        <CardTitle>{S.forgotTitle}</CardTitle>
        {sent ? (
          <Note tone="info">{S.forgotSent}</Note>
        ) : (
          <>
            <CardSub>{S.forgotSub}</CardSub>
            {unavailable && <Note tone="info">{S.errUnavailable}</Note>}
            <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
              <Field
                id="forgot-email"
                label={S.emailLabel}
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <PrimaryButton type="submit" busy={busy}>
                {S.forgotCta}
              </PrimaryButton>
            </form>
          </>
        )}
        <div style={{ fontSize: 12.5, color: "var(--faint)" }}>
          <TextLink href={`${base}/accounts/login`}>{S.signInLink}</TextLink>
        </div>
      </MemberCard>
    </MemberShell>
  );
}
