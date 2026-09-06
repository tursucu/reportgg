"use client";

import { useState } from "react";
import { CardSub, CardTitle, MemberCard } from "./shell";
import { ACCENT, Field, GhostButton, Note, PrimaryButton } from "./ui";
import { authErrorText, type AuthStrings } from "@/lib/authStrings";
import { authMutation, type AuthUser, type ClaimPayload } from "@/lib/authApi";
import { profileIcon } from "@/lib/ddragon";
import { REGIONS, regionByPlatform } from "@/lib/regions";

/**
 * Riot hesabı sahiplenme — SİMGE DOĞRULAMASI.
 *
 * RSO beklemiyoruz (ürün kararı 2026-08-19). Sahipliğin kanıtı: herkese açık
 * profilde yalnız hesabın sahibinin değiştirebildiği tek alan olan PROFİL
 * SİMGESİ. Akış:
 *   1) kullanıcı Riot ID + bölge verir  → startAccountClaim hedef simgeyi seçer
 *   2) kullanıcı istemciden o simgeyi takar
 *   3) verifyAccountClaim → backend Riot'tan simgeyi okur, eşleşirse bağlar
 * Kullanıcı başına TEK Riot hesabı.
 *
 * ⚠️ `verifyAccountClaim` ARGÜMANSIZ: bekleyen meydan okuma oturuma bağlı
 * (Me.pendingClaim). Bu yüzden sayfa yenilense bile akış kaldığı yerden
 * devam eder — bekleyen claim sunucudan `initial` ile gelir.
 *
 * ⚠️ Bu ekran Riot'a doğrudan HİÇBİR istek atmaz (değişmez kural: istek
 * yolunda Riot çağrısı yok) — okuma da doğrulama da backend'in işi.
 */

export default function RiotClaimCard({
  S,
  user,
  onChange,
}: {
  S: AuthStrings;
  user: AuthUser;
  onChange: (u: AuthUser) => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [gameName, setGameName] = useState("");
  const [tagLine, setTagLine] = useState("");
  const [region, setRegion] = useState(REGIONS[0].slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const account = user.account;
  const claim = user.pendingClaim;

  function apply(res: Awaited<ReturnType<typeof authMutation<ClaimPayload>>>) {
    setBusy(false);
    if (res.unavailable) {
      setError(S.errUnavailable);
      return false;
    }
    if (!res.ok) {
      setError(authErrorText(S, res.code));
      return false;
    }
    // Backend her payload'da güncel `me`yi döner — tek gerçeğin kaynağı o.
    if (res.data.me) onChange(res.data.me);
    return true;
  }

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await authMutation<ClaimPayload>("startAccountClaim", {
      g: gameName.trim(),
      t: tagLine.trim().replace(/^#/, ""),
      r: region,
    });
    if (apply(res)) setFormOpen(false);
  }

  async function verify() {
    if (busy) return;
    setBusy(true);
    setError(null);
    apply(await authMutation<ClaimPayload>("verifyAccountClaim"));
  }

  async function release() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await authMutation<ClaimPayload>("releaseAccount");
    apply(res);
  }

  // ── Bağlı hesap ────────────────────────────────────────────────────────
  if (account) {
    const slug = encodeURIComponent(`${account.gameName}-${account.tagLine}`);
    const regionSlug = regionByPlatform(account.region)?.slug ?? account.region;
    return (
      <MemberCard wide align="left">
        <CardTitle>{S.riotTitle}</CardTitle>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "var(--ink)" }}>
              {account.gameName}
              <span style={{ color: "var(--faint)", fontWeight: 700 }}>#{account.tagLine}</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--faint)", marginTop: 3 }}>
              {regionSlug.toUpperCase()}
              {" · "}
              <span style={{ color: ACCENT, fontWeight: 700 }}>{S.riotLinked}</span>
            </div>
          </div>
        </div>
        {error && <Note>{error}</Note>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <a
            href={`/lol/${regionSlug}/${slug}`}
            style={{
              padding: "9px 14px",
              borderRadius: 11,
              border: "1px solid var(--t08)",
              background: "var(--t06)",
              color: "var(--sub)",
              fontWeight: 700,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            {S.riotViewProfile}
          </a>
          <GhostButton onClick={release} disabled={busy}>
            {S.riotUnlink}
          </GhostButton>
        </div>
      </MemberCard>
    );
  }

  // ── Doğrulama bekliyor ─────────────────────────────────────────────────
  if (claim) {
    const expires = new Date(claim.expiresAt);
    return (
      <MemberCard wide align="left">
        <CardTitle>{S.riotTitle}</CardTitle>
        <CardSub>
          {claim.gameName}#{claim.tagLine} ·{" "}
          {(regionByPlatform(claim.region)?.slug ?? claim.region).toUpperCase()}
        </CardSub>

        <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={profileIcon(claim.targetIcon)}
            alt=""
            width={92}
            height={92}
            style={{ borderRadius: 16, border: `2px solid ${ACCENT}` }}
          />
          <ol
            style={{
              margin: 0,
              padding: 0,
              listStyle: "none",
              display: "grid",
              gap: 7,
              fontSize: 13,
              lineHeight: 1.6,
              color: "var(--mut)",
              flex: 1,
              minWidth: 220,
            }}
          >
            <li>{S.riotStep1}</li>
            <li>{S.riotStep2}</li>
            <li>{S.riotStep3}</li>
          </ol>
        </div>

        <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
          {S.riotExpires}: {expires.toLocaleString()}
        </div>
        {error && <Note>{error}</Note>}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
          <div style={{ width: 150 }}>
            <PrimaryButton onClick={verify} busy={busy}>
              {busy ? S.riotVerifyBusy : S.riotVerifyCta}
            </PrimaryButton>
          </div>
        </div>
      </MemberCard>
    );
  }

  // ── Başlangıç / form ───────────────────────────────────────────────────
  return (
    <MemberCard wide align="left">
      <CardTitle>{S.riotTitle}</CardTitle>
      <CardSub>{S.riotNone}</CardSub>

      {!formOpen ? (
        <>
          <div style={{ display: "flex", justifyContent: "flex-start" }}>
            <div style={{ width: 220 }}>
              <PrimaryButton onClick={() => setFormOpen(true)}>{S.riotStartCta}</PrimaryButton>
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--faint)", lineHeight: 1.6 }}>
            {S.riotWhyIcon} {S.riotOneAccount}
          </div>
        </>
      ) : (
        <form onSubmit={start} style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "2fr 1fr" }}>
            <Field
              id="riot-name"
              label={S.riotGameName}
              required
              maxLength={32}
              value={gameName}
              onChange={(e) => setGameName(e.target.value)}
              placeholder="Hide on bush"
            />
            <Field
              id="riot-tag"
              label={S.riotTagLine}
              required
              maxLength={8}
              value={tagLine}
              onChange={(e) => setTagLine(e.target.value)}
              placeholder="KR1"
            />
          </div>
          <div style={{ textAlign: "left" }}>
            <label
              htmlFor="riot-region"
              style={{ display: "block", fontSize: 12, fontWeight: 700, color: "var(--sub)", marginBottom: 6 }}
            >
              {S.riotRegion}
            </label>
            <select
              id="riot-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              style={{
                width: "100%",
                padding: "11px 12px",
                borderRadius: 11,
                border: "1px solid var(--t08)",
                background: "var(--bg)",
                color: "var(--ink)",
                fontSize: 14,
                fontFamily: "inherit",
              }}
            >
              {REGIONS.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {r.code} — {r.label}
                </option>
              ))}
            </select>
          </div>
          {error && <Note>{error}</Note>}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
            <GhostButton type="button" onClick={() => setFormOpen(false)}>
              {S.riotCancel}
            </GhostButton>
            <div style={{ width: 180 }}>
              <PrimaryButton type="submit" busy={busy}>
                {S.riotStartCta}
              </PrimaryButton>
            </div>
          </div>
        </form>
      )}
    </MemberCard>
  );
}
