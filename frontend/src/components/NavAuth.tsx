"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { authBoolean, type AuthUser } from "@/lib/authApi";
import type { NavAuthStrings } from "@/lib/authStrings";
import { memberUrl } from "@/lib/memberUrl";
import { regionByPlatform } from "@/lib/regions";

/**
 * Header'ın oturum köşesi.
 *
 * Neden var: giriş/kayıt ekranları yazılmıştı ama siteden HİÇBİR yere
 * bağlanmamıştı — kullanıcı /member/accounts/login adresine ancak URL'yi elle
 * yazarak ulaşabiliyordu (kullanıcı şikâyeti 2026-08-20).
 *
 * SSR deseni korunur: oturum SUNUCUDA çözülür (layout → getSession) ve
 * `user` prop'u olarak iner. Bu bileşen açılışta HİÇ fetch yapmaz; ilk HTML
 * doğru durumu taşır (girişli kullanıcıda "Giriş yap" butonu bir kare bile
 * görünmez). Giriş ve çıkış TAM NAVİGASYONLA biter, böylece sunucu bir
 * sonraki render'da yeni oturumu okur — istemci tarafında oturum deposu
 * tutmaya gerek kalmaz.
 *
 * Oturum HttpOnly `rgg_session` çerezinde; çıkış mutasyonu token döndürmez,
 * çerezi backend siler (op() `credentials:"include"` ile gider).
 */

const ACCENT = "#BC5A3C";

export default function NavAuth({
  S,
  user,
  siteUrl,
  showSignUp = false,
}: {
  S: NavAuthStrings;
  /** null = oturum yok (veya backend erişilemiyor — o hâlde de giriş linki doğru eylem). */
  user: AuthUser | null;
  /** Kanonik site adresi: dönüş adresi ayrı host'taki giriş ekranına mutlak gider. */
  siteUrl: string;
  /**
   * "Kayıt ol" pili yalnız YER VARKEN çizilir. Nav kabı sabit 1120px:
   * ölçüldü — arama kutusu (262px) + iki auth butonu Türkçe menüde satırı
   * taşırıyor ("Tier Listesi" iki satıra kırılıyordu). Ana sayfada arama
   * kutusu hero'da olduğu için nav'da yok, yer var ve yeni ziyaretçinin
   * indiği sayfa orası — ikincil CTA tam oraya ait.
   */
  showSignUp?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Dışarı tıklama + Esc menüyü kapatır (dil menüsünde olmayan incelik;
  // burada şart, çünkü menüde "Çıkış yap" gibi yıkıcı bir eylem var).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Giriş sonrası buraya dön. Mutlak adres: giriş ekranı prod'da ayrı host'ta
  // (member.report.gg) — göreli bir dönüş yolu orada çözülürdü.
  const back = encodeURIComponent(`${siteUrl}${pathname === "/" ? "/" : pathname}`);

  if (!user) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <a
          href={`${memberUrl("/accounts/login")}?redirect_url=${back}`}
          className="navbtn nav-signin"
          aria-label={S.signIn}
          title={S.signIn}
          style={{
            height: 32,
            padding: "0 12px",
            borderRadius: 10,
            background: "var(--t06)",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
            fontWeight: 700,
            color: "var(--sub)",
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          <UserIcon />
          <span className="nav-auth-label">{S.signIn}</span>
        </a>
        {showSignUp && (
        <a
          href={`${memberUrl("/accounts/signup")}?redirect_url=${back}`}
          className="nav-signup"
          style={{
            height: 32,
            padding: "0 13px",
            borderRadius: 10,
            background: ACCENT,
            display: "flex",
            alignItems: "center",
            fontSize: 13,
            fontWeight: 800,
            color: "#FBF9F4",
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          {S.signUp}
        </a>
        )}
      </div>
    );
  }

  const label = user.name?.trim() || user.account?.gameName || user.email;
  const initial = (label[0] ?? "?").toUpperCase();
  const region = user.account ? regionByPlatform(user.account.region) : undefined;
  const profileHref = user.account
    ? `/lol/${region?.slug ?? user.account.region}/${encodeURIComponent(
        `${user.account.gameName}-${user.account.tagLine}`,
      )}`
    : null;

  async function signOut() {
    if (busy) return;
    setBusy(true);
    await authBoolean("logout");
    // Tam navigasyon: sunucu çerezsiz render eder, header anonim hâle döner.
    window.location.assign(`${siteUrl}${pathname === "/" ? "/" : pathname}`);
  }

  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="navbtn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={S.menu}
        title={label}
        style={{
          height: 32,
          padding: user.picture ? 0 : "0 4px 0 4px",
          minWidth: 32,
          borderRadius: 10,
          background: "var(--t06)",
          border: "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          cursor: "pointer",
          overflow: "hidden",
        }}
      >
        {user.picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.picture} alt="" width={32} height={32} style={{ display: "block" }} />
        ) : (
          <span
            style={{
              width: 24,
              height: 24,
              borderRadius: 8,
              background: ACCENT,
              color: "#FBF9F4",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {initial}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            right: 0,
            top: 38,
            zIndex: 60,
            minWidth: 210,
            background: "var(--card)",
            border: "1px solid var(--t10)",
            borderRadius: 12,
            boxShadow: "0 8px 24px rgba(0,0,0,.12)",
            padding: 4,
          }}
        >
          <div style={{ padding: "9px 10px 8px" }}>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 700,
                color: "var(--ink)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {label}
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 800, color: "var(--faint)", letterSpacing: ".04em", marginTop: 3 }}>
              {user.plan.toUpperCase()}
            </div>
          </div>
          <span style={{ display: "block", height: 1, background: "var(--t08)", margin: "2px 6px 4px" }} />

          {profileHref && (
            <a href={profileHref} role="menuitem" className="navmenu-item" style={itemStyle}>
              {S.myProfile}
            </a>
          )}
          <a href={memberUrl("/")} role="menuitem" className="navmenu-item" style={itemStyle}>
            {S.account}
          </a>
          <button onClick={signOut} role="menuitem" className="navmenu-item" disabled={busy} style={{ ...itemStyle, width: "100%", border: "none", background: "transparent", cursor: busy ? "wait" : "pointer", textAlign: "left", fontFamily: "inherit" }}>
            {S.signOut}
          </button>
        </div>
      )}
    </div>
  );
}

const itemStyle: React.CSSProperties = {
  display: "block",
  padding: "8px 10px",
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 600,
  color: "var(--ink)",
  textDecoration: "none",
};

function UserIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
      <circle cx="8" cy="5" r="2.75" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.75 13.5c0-2.35 2.35-4 5.25-4s5.25 1.65 5.25 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
