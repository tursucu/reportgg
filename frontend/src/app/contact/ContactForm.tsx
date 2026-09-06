"use client";

import { useState } from "react";
import type { ContactStrings } from "./strings";

// İletişim formu — /contact sayfasının etkileşimli parçası. Sayfa sunucu
// bileşeni, form istemcide (tek etkileşimli ada). Gönderim /api/contact'a
// gider; backend ucu hazır değilse (503 + fallback:"email") kullanıcıya
// dürüstçe e-posta adresi gösterilir, sahte "gönderildi" YOK.
//
// Metinler SUNUCUDA çözülür ve prop olarak iner (S) — client bundle tek dil
// taşır, sitenin genel deseni.

const CONTACT_EMAIL = "contact@report.gg";

type State = "idle" | "sending" | "sent" | "error" | "fallback";

const label: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: ".02em",
  color: "var(--sub)",
  marginBottom: 6,
};

const field: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 11,
  border: "1px solid var(--t08)",
  background: "var(--card)",
  color: "var(--ink)",
  fontSize: 13.5,
  fontFamily: "inherit",
  outline: "none",
};

export default function ContactForm({ S, lang }: { S: ContactStrings; lang: string }) {
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const form = new FormData(e.currentTarget);
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          subject: form.get("subject"),
          message: form.get("message"),
          website: form.get("website"), // honeypot
          locale: lang,
          page: typeof window !== "undefined" ? window.location.pathname : "",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        fallback?: string;
      };
      if (json.ok) {
        setState("sent");
        return;
      }
      if (json.fallback === "email") {
        setState("fallback");
        return;
      }
      setState("error");
      setError(
        json.error === "invalid_email"
          ? S.fErrInvalidEmail
          : json.error === "message_too_short"
            ? S.fErrShort
            : json.error === "rate_limit"
              ? S.fErrRate
              : S.fErrUnknown,
      );
    } catch {
      setState("fallback");
    }
  }

  if (state === "sent") {
    return (
      <div
        style={{
          marginTop: 18,
          padding: "18px 20px",
          borderRadius: 14,
          border: "1px solid var(--t08)",
          background: "var(--card)",
          fontSize: 13.5,
          lineHeight: 1.7,
          color: "var(--mut)",
        }}
      >
        <strong style={{ color: "var(--ink)" }}>{S.fSentTitle}</strong> {S.fSentBody}
      </div>
    );
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 18, display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
        <div>
          <label htmlFor="c-name" style={label}>
            {S.fName}{" "}
            <span style={{ color: "var(--faint)", fontWeight: 600 }}>{S.fOptional}</span>
          </label>
          <input id="c-name" name="name" maxLength={80} style={field} autoComplete="name" />
        </div>
        <div>
          <label htmlFor="c-email" style={label}>
            {S.fEmail}
          </label>
          <input
            id="c-email"
            name="email"
            type="email"
            required
            maxLength={160}
            style={field}
            autoComplete="email"
          />
        </div>
      </div>

      <div>
        <label htmlFor="c-subject" style={label}>
          {S.fSubject}
        </label>
        <select id="c-subject" name="subject" style={{ ...field, appearance: "none" }} defaultValue={S.subjects[0]}>
          {S.subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="c-message" style={label}>
          {S.fMessage}
        </label>
        <textarea
          id="c-message"
          name="message"
          required
          minLength={20}
          maxLength={4000}
          rows={7}
          style={{ ...field, resize: "vertical", lineHeight: 1.6 }}
          placeholder={S.fPlaceholder}
        />
      </div>

      {/* Honeypot — ekran okuyucudan ve kullanıcıdan gizli, botlar doldurur. */}
      <div style={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }} aria-hidden>
        <label htmlFor="c-website">Website</label>
        <input id="c-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      {state === "error" && (
        <div style={{ fontSize: 12.5, color: "#BC5A3C", lineHeight: 1.6 }}>{error}</div>
      )}
      {state === "fallback" && (
        <div style={{ fontSize: 12.5, color: "#BC5A3C", lineHeight: 1.6 }}>
          {S.fFallback}{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "inherit" }}>
            {CONTACT_EMAIL}
          </a>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <button
          type="submit"
          disabled={state === "sending"}
          style={{
            padding: "11px 20px",
            borderRadius: 12,
            border: "none",
            background: "#BC5A3C",
            color: "#FBF9F4",
            fontWeight: 800,
            fontSize: 13.5,
            cursor: state === "sending" ? "wait" : "pointer",
            opacity: state === "sending" ? 0.7 : 1,
          }}
        >
          {state === "sending" ? S.fSending : S.fSend}
        </button>
        <span style={{ fontSize: 12, color: "var(--faint)" }}>
          {S.fPrivacyNote}{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="hover-accent" style={{ color: "var(--sub)", fontWeight: 700 }}>
            {CONTACT_EMAIL}
          </a>
        </span>
      </div>
    </form>
  );
}
