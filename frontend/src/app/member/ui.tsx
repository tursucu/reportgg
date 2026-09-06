"use client";

import Link from "next/link";

/**
 * Üyelik ekranlarının ortak parçaları (giriş / kayıt / şifre / hesap).
 * Riftline token'ları: renk ve yüzeyler globals.css'teki CSS değişkenlerinden,
 * vurgu rengi #BC5A3C (sitenin terracotta'sı) — desen: inline style + var().
 */

export const ACCENT = "#BC5A3C";

export function Field({
  id,
  label,
  hint,
  ...rest
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div style={{ textAlign: "left" }}>
      <label
        htmlFor={id}
        style={{
          display: "block",
          fontSize: 12,
          fontWeight: 700,
          color: "var(--sub)",
          marginBottom: 6,
        }}
      >
        {label}
      </label>
      <input
        id={id}
        {...rest}
        style={{
          width: "100%",
          padding: "11px 12px",
          borderRadius: 11,
          border: "1px solid var(--t08)",
          background: "var(--bg)",
          color: "var(--ink)",
          fontSize: 14,
          fontFamily: "inherit",
          outline: "none",
        }}
      />
      {hint && (
        <div style={{ marginTop: 5, fontSize: 11.5, color: "var(--faint)", lineHeight: 1.5 }}>
          {hint}
        </div>
      )}
    </div>
  );
}

export function PrimaryButton({
  busy,
  children,
  ...rest
}: { busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      style={{
        width: "100%",
        padding: "12px 16px",
        borderRadius: 12,
        border: "none",
        background: ACCENT,
        color: "#FBF9F4",
        fontWeight: 800,
        fontSize: 14,
        fontFamily: "inherit",
        cursor: busy ? "wait" : "pointer",
        opacity: busy || rest.disabled ? 0.72 : 1,
      }}
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      style={{
        padding: "9px 14px",
        borderRadius: 11,
        border: "1px solid var(--t08)",
        background: "var(--t06)",
        color: "var(--sub)",
        fontWeight: 700,
        fontSize: 13,
        fontFamily: "inherit",
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

/** Google butonu — resmî marka rehberine uygun beyaz zemin + G logosu. */
export function GoogleButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: "11px 16px",
        borderRadius: 12,
        border: "1px solid var(--t08)",
        background: "#FFFFFF",
        color: "#1F1B16",
        fontWeight: 700,
        fontSize: 14,
        textDecoration: "none",
      }}
    >
      <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden>
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.2 17.6 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9.1h12.4c-.5 2.9-2.1 5.4-4.5 7l7.2 5.6c4.2-3.9 6.9-9.7 6.9-17.1z" />
        <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6.1z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.6 2.2-8.7 2.2-6.4 0-11.7-3.7-13.6-9.1l-7.8 6.1C6.5 42.6 14.6 48 24 48z" />
      </svg>
      {label}
    </a>
  );
}

export function Divider({ label }: { label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: 1, height: 1, background: "var(--t08)" }} />
      <span style={{ fontSize: 11.5, color: "var(--faint)", fontWeight: 600 }}>{label}</span>
      <span style={{ flex: 1, height: 1, background: "var(--t08)" }} />
    </div>
  );
}

export function Note({ tone = "error", children }: { tone?: "error" | "info"; children: React.ReactNode }) {
  return (
    <div
      style={{
        padding: "10px 12px",
        borderRadius: 11,
        border: `1px solid ${tone === "error" ? "rgba(188,90,60,.35)" : "var(--t08)"}`,
        background: tone === "error" ? "rgba(188,90,60,.08)" : "var(--t06)",
        color: tone === "error" ? ACCENT : "var(--mut)",
        fontSize: 12.5,
        lineHeight: 1.6,
        textAlign: "left",
      }}
    >
      {children}
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} style={{ color: ACCENT, fontWeight: 700, textDecoration: "none" }}>
      {children}
    </Link>
  );
}
