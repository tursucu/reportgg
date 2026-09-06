"use client";

import { useState } from "react";
import { CardSub, CardTitle, MemberCard, MemberShell } from "../../shell";
import { Field, Note, PrimaryButton, TextLink } from "../../ui";
import { authErrorText, type AuthStrings } from "@/lib/authStrings";
import { authMutation, type AuthPayload } from "@/lib/authApi";

const MIN_PASSWORD = 10;

export default function ResetClient({
  S,
  base,
  token,
}: {
  S: AuthStrings;
  base: string;
  token: string;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : S.errInvalidToken);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !token) return;
    if (password.length < MIN_PASSWORD) {
      setError(S.errWeakPassword);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await authMutation<AuthPayload>("resetPassword", { token, password });
    setBusy(false);
    if (res.unavailable) {
      setError(S.errUnavailable);
      return;
    }
    if (!res.ok) {
      setError(authErrorText(S, res.code));
      return;
    }
    setDone(true);
  }

  return (
    <MemberShell backLabel={S.brandBack}>
      <MemberCard>
        <CardTitle>{S.resetTitle}</CardTitle>
        {done ? (
          <Note tone="info">{S.resetDone}</Note>
        ) : (
          <>
            <CardSub>{S.resetSub}</CardSub>
            <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
              <Field
                id="reset-password"
                label={S.newPassword}
                hint={S.passwordHint}
                type="password"
                name="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                required
                disabled={!token}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {error && <Note>{error}</Note>}
              <PrimaryButton type="submit" busy={busy} disabled={!token}>
                {S.resetCta}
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
