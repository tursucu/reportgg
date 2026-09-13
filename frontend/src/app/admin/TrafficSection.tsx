"use client";

/**
 * Konsolun "Trafik" bölümü: kendi ziyaretçi sayacımız ile Cloudflare'ın
 * ölçümü yan yana.
 *
 * Neden kendi sayacımız var: çerez onayına bağlı `pageview`/`heartbeat`
 * akışı yalnız onay verenleri görüyordu (günde ~37 olay, gerçeğin onda
 * biri). AnalyticsBeacon artık onaydan bağımsız, depolamasız `hit` de
 * atıyor; ziyaretçi IP+UA günlük özetinden türetiliyor (Plausible modeli).
 * Cloudflare kolonları hakem: iki ölçüm birbirinden kopunca fark görünür.
 *
 * GÖRSEL DİL — "report.gg Console.dc.html" prototipinden birebir:
 *   stat kartı + delta satırı : satır 119-125 (grid auto-fit minmax(160px,1fr))
 *   vurgulu kart              : satır 253 (accent kenarlık + #A84F33 label)
 *   başlıklı kart             : satır 128-131 (padding 20px 22px, 11/800 label)
 *   bar                       : satır 134 (t06 yatak + #BC5A3C opacity .75)
 *   tablo                     : satır 321-330 (head 11px 20px, satır 9px 20px)
 *   uyarı bandı               : satır 92-94 (offline bandının warn tonu)
 *
 * Grafik kütüphanesi YOK: barlar prototipin bar dilinden (t06 yatak +
 * #BC5A3C .75), çizgiler inline SVG (profil LP grafiğinin deseni: viewBox
 * 0 0 100 100 + preserveAspectRatio=none + vectorEffect=non-scaling-stroke).
 */

import type { TrafficDay, TrafficReport } from "@/lib/adminApi";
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
  warn: string;
  t05: string;
  t06: string;
  t08: string;
  t12: string;
}

const ACCENT = "#BC5A3C";
const ACCENT_DARK = "#A84F33";
/** CF serileri: konsolun mevcut "soğuk kuyruk" mavisi ve EMERALD yeşili. */
const CF_BLUE = "#5F7E8C";
const CF_GREEN = "#4E7A62";
const COLS = "104px 1fr 1fr 1fr 1fr 1fr 1fr 1fr";

const sum = (rows: TrafficDay[], pick: (d: TrafficDay) => number | null) =>
  rows.reduce((n, d) => n + (pick(d) ?? 0), 0);

export default function TrafficSection({
  data,
  days,
  V,
  L,
  fmtN,
  mono,
  serif,
  secLabel,
  headStyle,
}: {
  data: TrafficReport;
  /** Seçili pencere (7/30) — CF kartının başlığı buna göre yazılır. */
  days: number;
  V: Tokens;
  L: AdminStrings;
  fmtN: (n: number) => string;
  mono: string;
  serif: string;
  secLabel: React.CSSProperties;
  headStyle: (cols: string) => React.CSSProperties;
}) {
  // Backend eski→yeni döner; grafik aynı sırayı, tablo tersini kullanır.
  const rows = data.days;
  const cf = data.cfAvailable;

  const ourVisitors = sum(rows, (d) => d.visitors);
  const cfRumPv = sum(rows, (d) => d.cfRumPageloads);
  const cfRumVis = sum(rows, (d) => d.cfRumVisits);
  // Karşılaştırma tabanı: CF'in "visit"i bizim "visitor"ımızın karşılığı;
  // RUM visit yoksa pageload'a düşülür (aksi halde oran hiç çizilmez).
  const cfBase = cfRumVis > 0 ? cfRumVis : cfRumPv;
  const ratio = cf && cfBase > 0 ? (ourVisitors / cfBase) * 100 : null;

  const max = Math.max(
    1,
    ...rows.map((d) =>
      Math.max(d.visitors, d.pageviews, d.cfRumPageloads ?? 0, d.cfUniques ?? 0),
    ),
  );

  const n = Math.max(1, rows.length);
  const px = (i: number) => ((i + 0.5) / n) * 100;
  const py = (v: number) => 100 - (v / max) * 100;
  const line = (pick: (d: TrafficDay) => number | null) => {
    const pts = rows
      .map((d, i) => {
        const v = pick(d);
        return v === null ? null : `${px(i).toFixed(2)},${py(v).toFixed(2)}`;
      })
      .filter((p): p is string => p !== null);
    return pts.length > 1 ? pts.join(" ") : "";
  };

  const cellNum = (key: string, v: number | null, color?: string) => (
    <span
      key={key}
      style={{
        textAlign: "right",
        fontSize: 12.5,
        fontWeight: 700,
        fontVariantNumeric: "tabular-nums",
        color: v === null ? V.faint : (color ?? V.mut),
      }}
    >
      {v === null ? "—" : fmtN(v)}
    </span>
  );

  const topCards: {
    label: string;
    value: string;
    delta?: string;
    deltaC?: string;
    hero?: boolean;
  }[] = [
    {
      label: L.tMonthVisitors,
      value: fmtN(data.monthVisitors),
      delta: ratio === null ? "" : `${L.tRatio} %${ratio.toFixed(0)}`,
      deltaC: ACCENT_DARK,
      hero: true,
    },
    { label: L.tMonthPageviews, value: fmtN(data.monthPageviews) },
    {
      label: `${L.tCfRum} · ${days === 7 ? L.d7 : L.d30}`,
      value: cf ? fmtN(cfRumPv) : "—",
      // Kapalıyken uzun ipucu üstteki bantta zaten var — kartta kısa etiket.
      delta: cf ? `${L.hCfRumVis}: ${fmtN(cfRumVis)}` : L.cfOff,
      deltaC: V.mut,
    },
  ];

  const legend = (color: string, label: string, dashed: boolean) => (
    <span key={label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span
        style={{
          width: 14,
          height: dashed ? 0 : 7,
          borderRadius: dashed ? 0 : 999,
          background: dashed ? "transparent" : color,
          borderTop: dashed ? `2px dashed ${color}` : undefined,
          opacity: dashed ? 1 : 0.75,
          flex: "none",
        }}
      />
      <span style={{ fontSize: 11.5, fontWeight: 700, color: V.mut }}>{label}</span>
    </span>
  );

  const dayTip = (d: TrafficDay) =>
    [
      d.date,
      `${L.hVisitors}: ${fmtN(d.visitors)}`,
      `${L.hPageviews}: ${fmtN(d.pageviews)}`,
      `${L.hSessions}: ${fmtN(d.sessions)}`,
      `${L.hCfRumPv}: ${d.cfRumPageloads === null ? "—" : fmtN(d.cfRumPageloads)}`,
      `${L.hCfUniq}: ${d.cfUniques === null ? "—" : fmtN(d.cfUniques)}`,
    ].join("\n");

  return (
    <div>
      {/* CF kapalı bandı — prototip satır 92-94 (offline bandı, warn tonu) */}
      {!cf && (
        <div
          style={{
            marginBottom: 18,
            padding: "12px 18px",
            borderRadius: 12,
            background: "rgba(154,122,79,.12)",
            border: "1px solid rgba(154,122,79,.4)",
            color: V.warn,
            fontWeight: 800,
            fontSize: 13.5,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: V.warn, flex: "none" }} />
          <span>
            {data.cfError || L.cfOff}
            <span style={{ color: V.mut, fontWeight: 600 }}> — {L.cfOffHint}</span>
          </span>
        </div>
      )}

      {/* üst kartlar — prototip satır 119-125 */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 12 }}>
        {topCards.map((c) => (
          <div
            key={c.label}
            style={{
              background: V.card,
              border: `1px solid ${c.hero ? "rgba(188,90,60,.35)" : V.t08}`,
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
                color: c.hero ? ACCENT_DARK : V.faint,
              }}
            >
              {c.label}
            </div>
            <div
              style={{
                marginTop: 8,
                fontFamily: serif,
                fontSize: c.hero ? 34 : 26,
                fontWeight: 600,
                lineHeight: 1.1,
                fontVariantNumeric: "tabular-nums",
                color: c.hero ? ACCENT_DARK : V.ink,
              }}
            >
              {c.value}
            </div>
            <div
              style={{
                marginTop: 4,
                fontSize: 11.5,
                fontWeight: 700,
                color: c.deltaC ?? V.faint,
                minHeight: 15,
                lineHeight: 1.35,
              }}
            >
              {c.delta ?? ""}
              {c.hero && ratio !== null && (
                <span style={{ color: V.faint, fontWeight: 600 }}>
                  {" "}
                  ({fmtN(ourVisitors)} / {fmtN(cfBase)})
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* günlük grafik — başlıklı kart (prototip satır 128-131) */}
      <div
        style={{
          marginTop: 14,
          background: V.card,
          border: `1px solid ${V.t08}`,
          borderRadius: 16,
          padding: "20px 22px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={secLabel}>{L.tChart}</div>
          <div style={{ flex: 1 }} />
          {legend(ACCENT, L.tLegVisitors, false)}
          {legend(V.ink, L.tLegPageviews, true)}
          {legend(CF_BLUE, L.tLegCfPv, true)}
          {legend(CF_GREEN, L.tLegCfUniq, true)}
        </div>

        {rows.length === 0 ? (
          <div
            style={{ padding: "28px 0 6px", textAlign: "center", fontSize: 13, color: V.mut }}
          >
            {L.tEmpty}
          </div>
        ) : (
          <>
            <div
              style={{
                position: "relative",
                marginTop: 20,
                height: 190,
                borderBottom: `1px solid ${V.t08}`,
              }}
            >
              {[0, 33.33, 66.66].map((top) => (
                <div
                  key={top}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: `${top}%`,
                    borderTop: `1px dashed ${V.t08}`,
                  }}
                >
                  {top === 0 && (
                    <span
                      style={{
                        position: "absolute",
                        right: 0,
                        top: -16,
                        fontSize: 10.5,
                        fontWeight: 800,
                        color: V.faint2,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {fmtN(max)}
                    </span>
                  )}
                </div>
              ))}

              {/* bizim ziyaretçi: barlar (kolonun tamamı hover alanı) */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "flex-end",
                  gap: rows.length > 20 ? 2 : 5,
                }}
              >
                {rows.map((d) => (
                  <div
                    key={d.date}
                    title={dayTip(d)}
                    style={{
                      flex: 1,
                      height: "100%",
                      display: "flex",
                      alignItems: "flex-end",
                      cursor: "default",
                    }}
                  >
                    <div
                      style={{
                        width: "100%",
                        height: `${Math.max(0, (d.visitors / max) * 100)}%`,
                        borderRadius: "3px 3px 0 0",
                        background: ACCENT,
                        opacity: 0.75,
                      }}
                    />
                  </div>
                ))}
              </div>

              {/* çizgiler: bizim sayfa görüntüleme + CF RUM sayfa + CF benzersiz IP */}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  overflow: "visible",
                }}
              >
                {[
                  { pts: line((d) => d.pageviews), c: V.ink, dash: "3 3" },
                  { pts: line((d) => d.cfRumPageloads), c: CF_BLUE, dash: "5 3" },
                  { pts: line((d) => d.cfUniques), c: CF_GREEN, dash: "5 3" },
                ].map(
                  (s, i) =>
                    s.pts && (
                      <polyline
                        key={i}
                        points={s.pts}
                        fill="none"
                        stroke={s.c}
                        strokeWidth={2}
                        strokeDasharray={s.dash}
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                      />
                    ),
                )}
              </svg>
            </div>
            <div
              style={{
                marginTop: 9,
                display: "flex",
                justifyContent: "space-between",
                fontSize: 11,
                fontWeight: 700,
                color: V.faint2,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <span>{rows[0].date}</span>
              <span>{rows[Math.floor((rows.length - 1) / 2)].date}</span>
              <span>{rows[rows.length - 1].date}</span>
            </div>
          </>
        )}
      </div>

      {/* günlük tablo — prototip satır 321-330 */}
      <div
        style={{
          marginTop: 14,
          background: V.card,
          border: `1px solid ${V.t08}`,
          borderRadius: 16,
          overflowX: "auto",
        }}
      >
        <div style={{ minWidth: 880 }}>
          <div style={headStyle(COLS)}>
            <span>{L.hDate}</span>
            <span style={{ textAlign: "right" }}>{L.hVisitors}</span>
            <span style={{ textAlign: "right" }}>{L.hPageviews}</span>
            <span style={{ textAlign: "right" }}>{L.hSessions}</span>
            <span style={{ textAlign: "right" }}>{L.hCfReq}</span>
            <span style={{ textAlign: "right" }}>{L.hCfUniq}</span>
            <span style={{ textAlign: "right" }}>{L.hCfRumPv}</span>
            <span style={{ textAlign: "right" }}>{L.hCfRumVis}</span>
          </div>
          {rows.length === 0 && (
            <div
              style={{
                padding: "16px 20px",
                fontSize: 12.5,
                color: V.faint,
                textAlign: "center",
              }}
            >
              {L.tEmpty}
            </div>
          )}
          {[...rows].reverse().map((d) => (
            <div
              key={d.date}
              className="rlc-hover-t03"
              style={{
                display: "grid",
                gridTemplateColumns: COLS,
                gap: 10,
                padding: "9px 20px",
                alignItems: "center",
                borderBottom: `1px solid ${V.t05}`,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 800, fontFamily: mono, color: V.mut }}>
                {d.date}
              </span>
              {cellNum("v", d.visitors, V.ink)}
              {cellNum("p", d.pageviews, V.sub)}
              {cellNum("s", d.sessions)}
              {cellNum("cr", d.cfRequests)}
              {cellNum("cu", d.cfUniques)}
              {cellNum("rp", d.cfRumPageloads)}
              {cellNum("rv", d.cfRumVisits)}
            </div>
          ))}
        </div>
      </div>

      {/* sabit açıklama — prototip tokenHint tipografisi (satır 44) */}
      <div style={{ marginTop: 12, fontSize: 11.5, lineHeight: 1.6, color: V.faint }}>
        {L.tNote}
      </div>
    </div>
  );
}
