"use client";

import { useState } from "react";
import { CardSub, CardTitle, MemberCard, MemberShell } from "../../shell";
import { Divider, Field, GoogleButton, Note, PrimaryButton, TextLink } from "../../ui";
import { authErrorText, type AuthStrings } from "@/lib/authStrings";
import { authMutation, type AuthPayload } from "@/lib/authApi";

// Kayıt kartı. Backend sözleşmesi: register(email, password) — başka alan
// YOK, o yüzden "görünen ad" kutusu kaldırıldı (doldurulup atılan bir alan
// kullanıcıyı yanıltırdı; ad Google girişinden gelir).
//
// Şifre kuralı TEK ölçüt: uzunluk (≥10). Karmaşıklık kuralları
// (büyük harf+rakam+sembol) kullanıcıyı tahmin edilebilir kalıplara itiyor;
// NIST 800-63B de uzunluğu öneriyor. Doğrulama backend'de de tekrarlanır.

const MIN_PASSWORD = 10;

export default function SignupClient({
  S,
  base,
  redirectUrl,
  googleEnabled,
}: {
  S: AuthStrings;
  base: string;
  redirectUrl: string;
  googleEnabled: boolean;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const googleHref = `/api/auth/google/start?next=${encodeURIComponent(redirectUrl)}`;
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < MIN_PASSWORD) {
      setError(S.errWeakPassword);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await authMutation<AuthPayload>("register", { email, password });
    setBusy(false);
    if (res.unavailable) {
      setUnavailable(true);
      return;
    }
    if (!res.ok) {
      setError(authErrorText(S, res.code));
      return;
    }
    window.location.assign(redirectUrl);
  }

  return (
    <MemberShell backLabel={S.brandBack}>
      <MemberCard>
        <CardTitle>{S.signUpTitle}</CardTitle>
        <CardSub>{S.signUpSub}</CardSub>

        {unavailable && <Note tone="info">{S.errUnavailable}</Note>}

        {googleEnabled && (
          <>
            <GoogleButton href={googleHref} label={S.googleCta} />
            <Divider label={S.or} />
          </>
        )}

        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <Field
            id="signup-email"
            label={S.emailLabel}
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            id="signup-password"
            label={S.passwordLabel}
            hint={S.passwordHint}
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {(error || tooShort) && <Note>{error ?? S.errWeakPassword}</Note>}
          <PrimaryButton type="submit" busy={busy}>
            {busy ? S.signUpBusy : S.signUpCta}
          </PrimaryButton>
        </form>

        <div style={{ fontSize: 11.5, color: "var(--faint)", lineHeight: 1.6 }}>
          {S.termsNote}{" "}
          <a href="https://report.gg/terms" style={{ color: "var(--sub)", fontWeight: 700 }}>
            {S.termsLink}
          </a>{" "}
          ·{" "}
          <a href="https://report.gg/privacy" style={{ color: "var(--sub)", fontWeight: 700 }}>
            {S.privacyLink}
          </a>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--faint)" }}>
          {S.haveAccount} <TextLink href={`${base}/accounts/login`}>{S.signInLink}</TextLink>
        </div>
      </MemberCard>
    </MemberShell>
  );
}
