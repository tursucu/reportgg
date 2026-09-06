"use client";

import { useState } from "react";
import { CardSub, CardTitle, MemberCard, MemberShell } from "../../shell";
import { Divider, Field, GoogleButton, Note, PrimaryButton, TextLink } from "../../ui";
import { authErrorText, type AuthStrings } from "@/lib/authStrings";
import { authMutation, type AuthPayload } from "@/lib/authApi";

// Giriş kartı: üstte Google, altında e-posta/şifre (kullanıcıların %80'i
// sosyal girişi seçiyor — birincil eylem üstte). RSO butonu YOK.
//
// ⚠️ Google butonu `authConfig.googleEnabled` FALSE iken hiç çizilmez —
// client id env'i gelmeden buton koyarsak kullanıcı 503'e tıklar. E-posta/
// şifre yolu her hâlükârda çalışır.

export default function LoginClient({
  S,
  base,
  redirectUrl,
  initialError,
  googleEnabled,
}: {
  S: AuthStrings;
  base: string;
  redirectUrl: string;
  initialError: string | null;
  googleEnabled: boolean;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError ? authErrorText(S, initialError) : null,
  );
  const [unavailable, setUnavailable] = useState(false);

  // Google akışı 302 dansı: GraphQL'e sığmaz, /api/auth tüneliyle backend'in
  // /auth/google/start ucuna gider (bkz. app/api/auth/[...path]/route.ts).
  const googleHref = `/api/auth/google/start?next=${encodeURIComponent(redirectUrl)}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await authMutation<AuthPayload>("login", { email, password });
    setBusy(false);
    if (res.unavailable) {
      setUnavailable(true);
      return;
    }
    if (!res.ok) {
      setError(authErrorText(S, res.code));
      return;
    }
    // Tam navigasyon: oturum çerezi sunucuda okunacak (SSR hesap sayfası).
    window.location.assign(redirectUrl);
  }

  return (
    <MemberShell backLabel={S.brandBack}>
      <MemberCard>
        <CardTitle>{S.signInTitle}</CardTitle>
        <CardSub>{S.signInSub}</CardSub>

        {unavailable && <Note tone="info">{S.errUnavailable}</Note>}

        {googleEnabled && (
          <>
            <GoogleButton href={googleHref} label={S.googleCta} />
            <Divider label={S.or} />
          </>
        )}

        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <Field
            id="login-email"
            label={S.emailLabel}
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            id="login-password"
            label={S.passwordLabel}
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <Note>{error}</Note>}
          <PrimaryButton type="submit" busy={busy}>
            {busy ? S.signInBusy : S.signInCta}
          </PrimaryButton>
        </form>

        <div style={{ fontSize: 12.5, color: "var(--faint)" }}>
          <TextLink href={`${base}/accounts/forgot`}>{S.forgotLink}</TextLink>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--faint)" }}>
          {S.noAccount}{" "}
          <TextLink href={`${base}/accounts/signup`}>{S.signUpLink}</TextLink>
        </div>
      </MemberCard>
    </MemberShell>
  );
}
