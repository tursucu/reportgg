"use client";

/**
 * Konsolun "Kullanıcılar" bölümü: kayıt hunisi kartları + üye tablosu.
 *
 * Neden ayrı dosya: page.tsx zaten 2.4k satır (BlogSection'la aynı gerekçe).
 * Veri çekimi page.tsx'in refresh() döngüsünde (10 sn polling); bu bileşen
 * saf sunumdur.
 *
 * GÖRSEL DİL — hepsi "report.gg Console.dc.html" prototipinden birebir:
 *   stat kartı      : satır 120-124 (card+t08+r16, padding 16px 18px; label
 *                     10.5/800/upper/.05em/faint; değer Lora 26/600 tabular;
 *                     delta satırı 11.5/700 renkli) · grid satır 119
 *                     (auto-fit + gap 12; minmax yalnız 160→148, prototipteki
 *                     5 kart yerine 7 kart tek satıra sığsın diye)
 *   vurgulu kart    : satır 253 (accent kenarlık rgba(188,90,60,.35) + label
 *                     #A84F33) — abone kartı bu dili kullanır; renkli Lora
 *                     sayı örneği hata tablosunun count hücresi (satır 240)
 *   form kartı      : satır 315-317 (card, padding 18px 22px + 11/800 label)
 *   tablo           : satır 321-330 (kart + min-width + head 11px 20px
 *                     10.5/800/faint2 + satır 9px 20px, t05 ayraç, hover t03)
 *   rozet           : satır 327 (padding 2px 8px, r6, #FBF9F4, 10/800)
 *   boş durum       : satır 223-227 (padding 56, ikon 30, Lora 19, 13 mut)
 *   ikincil buton   : satır 292 (padding 7px, r9, 12/800, t12 kenarlık)
 *
 * Abone (premium) kartı bilinçli vurgulu: Paddle bağlanana kadar 0 görünecek
 * ama alan gerçek — gelir tarafının tek bakışta okunduğu yer.
 */

import type { AdminUser, AdminUsersPage, AdminUserStats } from "@/lib/adminApi";
import type { AdminStrings } from "./strings";

interface Tokens {
  bg: string;
  card: string;
  ink: string;
  sub: string;
  mut: string;
  faint: string;
  faint2: string;
  win: string;
  loss: string;
  t05: string;
  t08: string;
  t12: string;
}

const ACCENT = "#BC5A3C";
const ACCENT_DARK = "#A84F33";
/** Tablo kolonları — başlık ve satırlar aynı şablonu paylaşır. */
// "Doğrulandı" başlığı TR'de uzun — doğrulama kolonu 96px.
const COLS = "1.35fr .95fr 132px 78px 96px 1.2fr 132px 100px";

export default function UsersSection({
  stats,
  page,
  search,
  onSearch,
  offset,
  limit,
  onOffset,
  V,
  L,
  fmtN,
  mono,
  serif,
  secLabel,
  headStyle,
  ago,
  full,
}: {
  stats: AdminUserStats;
  page: AdminUsersPage;
  search: string;
  onSearch: (q: string) => void;
  offset: number;
  limit: number;
  onOffset: (n: number) => void;
  V: Tokens;
  L: AdminStrings;
  fmtN: (n: number) => string;
  mono: string;
  serif: string;
  /** page.tsx'in sectionLabelStyle'ı (prototip satır 129). */
  secLabel: React.CSSProperties;
  /** page.tsx'in tableHeadStyle(cols)'u (prototip satır 322). */
  headStyle: (cols: string) => React.CSSProperties;
  /** RFC3339 → "3 sa önce" (page.tsx fmtAgo'su, 1 sn'lik ticker'a bağlı). */
  ago: (iso: string) => string;
  /** RFC3339 → "2026-09-14 18:30". */
  full: (iso: string) => string;
}) {
  const pct = (n: number) =>
    stats.total > 0 ? `${((n / stats.total) * 100).toFixed(1)}%` : "—";

  // Prototipin delta satırı (st.delta/st.deltaC): burada "toplamın payı".
  const cards: {
    label: string;
    value: string;
    delta?: string;
    deltaC?: string;
    hero?: boolean;
  }[] = [
    { label: L.uTotal, value: fmtN(stats.total) },
    { label: L.u24h, value: fmtN(stats.last24h) },
    { label: L.u7d, value: fmtN(stats.last7d) },
    { label: L.u30d, value: fmtN(stats.last30d) },
    { label: L.uVerified, value: fmtN(stats.verified), delta: pct(stats.verified), deltaC: V.win },
    { label: L.uClaimed, value: fmtN(stats.claimed), delta: pct(stats.claimed), deltaC: V.mut },
    {
      label: L.uPremium,
      value: fmtN(stats.premium),
      delta: pct(stats.premium),
      deltaC: ACCENT_DARK,
      hero: true,
    },
  ];

  const provLabel = (p: string) =>
    p === "google" ? L.provGoogle : p === "both" ? L.provBoth : L.provPassword;
  // Rozet renkleri konsolun mevcut paletinden (tierBg/srcBg aynı tonlar).
  const provBg = (p: string) =>
    p === "google" ? "#5F7E8C" : p === "both" ? "#8A5A9E" : "#8B8578";

  const from = page.total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, page.total);
  const canPrev = offset > 0;
  const canNext = offset + limit < page.total;

  const pagerBtn = (label: string, on: boolean, go: () => void) => (
    <div
      onClick={on ? go : undefined}
      className={on ? "rlc-hover-t04" : undefined}
      style={{
        padding: "7px 14px",
        borderRadius: 9,
        fontSize: 12,
        fontWeight: 800,
        cursor: on ? "pointer" : "default",
        border: `1px solid ${V.t12}`,
        color: on ? V.sub : V.faint2,
        opacity: on ? 1 : 0.5,
      }}
    >
      {label}
    </div>
  );

  const row = (u: AdminUser) => {
    const riot = u.gameName ? `${u.gameName}${u.tagLine ? `#${u.tagLine}` : ""}` : null;
    const premium = u.plan !== "free";
    return (
      <div
        key={u.id}
        className="rlc-hover-t03"
        style={{
          display: "grid",
          gridTemplateColumns: COLS,
          gap: 10,
          padding: "9px 20px",
          alignItems: "center",
          borderBottom: `1px solid ${V.t05}`,
        }}
      >
        <span
          title={u.email}
          style={{
            fontSize: 13,
            fontWeight: 700,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {u.email}
        </span>
        <span
          style={{
            fontSize: 12.5,
            color: u.name ? V.sub : V.faint,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {u.name || "—"}
        </span>
        <span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 6,
              background: provBg(u.provider),
              color: "#FBF9F4",
              fontSize: 10,
              fontWeight: 800,
              whiteSpace: "nowrap",
            }}
          >
            {provLabel(u.provider)}
          </span>
        </span>
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 800,
            textTransform: "uppercase",
            letterSpacing: ".03em",
            color: premium ? ACCENT : V.faint,
          }}
        >
          {u.plan}
        </span>
        <span
          style={{
            textAlign: "center",
            fontSize: 13,
            fontWeight: 800,
            color: u.emailVerified ? V.win : V.faint,
          }}
        >
          {u.emailVerified ? "✓" : "–"}
        </span>
        <span
          style={{
            fontSize: 12,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            color: riot ? V.sub : V.faint,
          }}
        >
          {riot ? (
            <>
              <span style={{ fontWeight: 700 }}>{riot}</span>
              {u.region && (
                <span
                  style={{
                    marginLeft: 6,
                    fontFamily: mono,
                    fontSize: 11,
                    fontWeight: 800,
                    color: V.mut,
                  }}
                >
                  {u.region}
                </span>
              )}
            </>
          ) : (
            "—"
          )}
        </span>
        <span
          title={full(u.createdAt)}
          style={{
            fontSize: 11.5,
            color: V.mut,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          {ago(u.createdAt)}
          <span style={{ color: V.faint2, marginLeft: 6 }}>{full(u.createdAt).slice(0, 10)}</span>
        </span>
        <span
          title={u.lastLoginAt ? full(u.lastLoginAt) : L.uNever}
          style={{
            fontSize: 11.5,
            color: u.lastLoginAt ? V.mut : V.faint,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          {u.lastLoginAt ? ago(u.lastLoginAt) : L.uNever}
        </span>
      </div>
    );
  };

  const searching = search.trim().length > 0;

  return (
    <div>
      {/* stat kartları — prototip satır 119-125 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(148px,1fr))",
          gap: 12,
        }}
      >
        {cards.map((st) => (
          <div
            key={st.label}
            style={{
              background: V.card,
              border: `1px solid ${st.hero ? "rgba(188,90,60,.35)" : V.t08}`,
              borderRadius: 16,
              padding: "16px 18px",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: ".05em",
                textTransform: "uppercase",
                color: st.hero ? ACCENT_DARK : V.faint,
              }}
            >
              {st.label}
            </div>
            <div
              style={{
                marginTop: 8,
                fontFamily: serif,
                fontSize: 26,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                color: st.hero ? ACCENT_DARK : V.ink,
              }}
            >
              {st.value}
            </div>
            <div
              style={{
                marginTop: 4,
                fontSize: 11.5,
                fontWeight: 700,
                color: st.deltaC ?? V.faint,
                minHeight: 15,
              }}
            >
              {st.delta ?? ""}
            </div>
          </div>
        ))}
      </div>

      {/* arama — prototip satır 315-317 (plManual kartı) */}
      <div
        style={{
          marginTop: 14,
          background: V.card,
          border: `1px solid ${V.t08}`,
          borderRadius: 16,
          padding: "18px 22px",
        }}
      >
        <div style={secLabel}>{L.uSearchLabel}</div>
        <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center" }}>
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={L.uSearchPh}
            style={{
              flex: 2,
              padding: "10px 13px",
              borderRadius: 10,
              border: `1px solid ${V.t12}`,
              background: V.bg,
              fontSize: 13,
              outline: "none",
              color: V.ink,
            }}
          />
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: V.faint,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
            }}
          >
            {fmtN(page.total)} {page.total === 1 ? L.uCount : L.uCountPl}
          </span>
        </div>
      </div>

      {/* boş durum — prototip satır 223-227 */}
      {page.items.length === 0 ? (
        <div
          style={{
            marginTop: 14,
            background: V.card,
            border: `1px solid ${V.t08}`,
            borderRadius: 16,
            padding: 56,
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 30 }}>{searching ? "🔍" : "👥"}</div>
          <div style={{ marginTop: 10, fontFamily: serif, fontSize: 19, fontWeight: 600 }}>
            {searching ? L.uNoMatch : L.uEmpty}
          </div>
          <div style={{ marginTop: 6, fontSize: 13, color: V.mut }}>
            {searching ? L.uNoMatchSub : L.uEmptySub}
          </div>
        </div>
      ) : (
        <div
          style={{
            marginTop: 14,
            background: V.card,
            border: `1px solid ${V.t08}`,
            borderRadius: 16,
            overflowX: "auto",
          }}
        >
          <div style={{ minWidth: 940 }}>
            <div style={headStyle(COLS)}>
              <span>{L.hEmail}</span>
              <span>{L.hName}</span>
              <span>{L.hProvider}</span>
              <span>{L.hPlan}</span>
              <span style={{ textAlign: "center" }}>{L.hVerified}</span>
              <span>{L.hRiot}</span>
              <span>{L.hJoined}</span>
              <span>{L.hLastLogin}</span>
            </div>
            {page.items.map(row)}
          </div>
        </div>
      )}

      {page.total > limit && (
        <div
          style={{
            marginTop: 12,
            display: "flex",
            alignItems: "center",
            gap: 10,
            justifyContent: "flex-end",
          }}
        >
          <span
            style={{
              fontSize: 11.5,
              color: V.mut,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {fmtN(from)}–{fmtN(to)} / {fmtN(page.total)}
          </span>
          {pagerBtn(`← ${L.pgPrev}`, canPrev, () => onOffset(Math.max(0, offset - limit)))}
          {pagerBtn(`${L.pgNext} →`, canNext, () => onOffset(offset + limit))}
        </div>
      )}
    </div>
  );
}
