"use client";

/**
 * Konsolun Blog bölümü: yazı listesi + blok editörü.
 *
 * Neden ayrı dosya: page.tsx zaten 2.3k satır; blog editörü kendi durumunu
 * (yazı formu + blok dizisi) taşıyor ve oraya gömülmesi dosyayı okunmaz
 * hale getirirdi. Konsolun görsel dili (V token'ları, inline style deseni)
 * birebir korunur — bölüm page.tsx'ten prop'la beslenir.
 *
 * Editör MARKDOWN DEĞİL blok tabanlıdır: frontend'in Block sözleşmesi tipli
 * (lib/blog/posts.ts) ve markdown parser'ı bilerek eklenmedi (XSS yüzeyi).
 * Editörde her blok bir kart; tip seçilir, alanları doldurulur, sırası
 * ok tuşlarıyla değişir. Kaydederken JSON'a çevrilip mutation'a gider.
 */

import { useEffect, useState } from "react";
import { adminGql } from "@/lib/adminApi";

export interface BlogPostRow {
  slug: string;
  title: string;
  description: string;
  date: string;
  updated: string | null;
  tags: string[];
  minutes: number;
  cover: string | null;
  blocks: string;
  published: boolean;
  updatedAt: string;
}

export const BLOG_QUERY = `{admin{blogPosts{
  slug title description date updated tags minutes cover blocks published updatedAt
}}}`;

const UPSERT = `mutation($i:BlogPostInput!){adminUpsertBlogPost(input:$i){slug}}`;
const DELETE = `mutation($s:ID!){adminDeleteBlogPost(slug:$s)}`;

// --- editördeki blok modeli (JSON'a serileşen halin düz karşılığı) ---

type EditorBlock =
  | { t: "p" | "h2" | "h3" | "quote"; x: string }
  | { t: "ul"; x: string[] }
  | { t: "image"; src: string; caption?: string; alt?: string }
  | { t: "champions"; names: string[]; caption?: string }
  | { t: "callout"; x: string; tone: "info" | "warn" | "tip"; title?: string }
  | { t: "stats"; items: { label: string; value: string; hint?: string }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "divider" };

const BLOCK_TYPES: { t: EditorBlock["t"]; label: string }[] = [
  { t: "p", label: "Paragraf" },
  { t: "h2", label: "Başlık 2" },
  { t: "h3", label: "Başlık 3" },
  { t: "ul", label: "Liste" },
  { t: "quote", label: "Alıntı" },
  { t: "image", label: "Görsel" },
  { t: "champions", label: "Şampiyon şeridi" },
  { t: "callout", label: "Vurgu kutusu" },
  { t: "stats", label: "Sayı kartları" },
  { t: "table", label: "Tablo" },
  { t: "divider", label: "Ayraç" },
];

function emptyBlock(t: EditorBlock["t"]): EditorBlock {
  switch (t) {
    case "ul":
      return { t: "ul", x: [""] };
    case "image":
      return { t: "image", src: "" };
    case "champions":
      return { t: "champions", names: [""] };
    case "callout":
      return { t: "callout", x: "", tone: "info" };
    case "stats":
      return { t: "stats", items: [{ label: "", value: "" }] };
    case "table":
      return { t: "table", head: ["", ""], rows: [["", ""]] };
    case "divider":
      return { t: "divider" };
    default:
      return { t, x: "" };
  }
}

/** Kaydetmeden önce boş alanları temizler — yarım blok yayına çıkmasın. */
function cleanBlocks(blocks: EditorBlock[]): EditorBlock[] {
  const out: EditorBlock[] = [];
  for (const b of blocks) {
    switch (b.t) {
      case "ul": {
        const x = b.x.map((s) => s.trim()).filter(Boolean);
        if (x.length) out.push({ t: "ul", x });
        break;
      }
      case "image":
        if (b.src.trim()) out.push({ ...b, src: b.src.trim() });
        break;
      case "champions": {
        const names = b.names.map((s) => s.trim()).filter(Boolean);
        if (names.length) out.push({ ...b, names });
        break;
      }
      case "stats": {
        const items = b.items.filter((i) => i.label.trim() && i.value.trim());
        if (items.length) out.push({ t: "stats", items });
        break;
      }
      case "table": {
        const head = b.head.map((s) => s.trim());
        if (head.some(Boolean)) out.push({ t: "table", head, rows: b.rows });
        break;
      }
      case "divider":
        out.push(b);
        break;
      default:
        if (b.x.trim()) out.push({ ...b, x: b.x.trim() });
    }
  }
  return out;
}

function parseEditorBlocks(json: string): EditorBlock[] {
  try {
    const raw = JSON.parse(json);
    return Array.isArray(raw) ? (raw as EditorBlock[]) : [];
  } catch {
    return [];
  }
}

interface Tokens {
  card: string;
  ink: string;
  mut: string;
  faint: string;
  t08: string;
  t12: string;
  win: string;
  loss: string;
}

export default function BlogSection({
  posts,
  V,
  mono,
  onChanged,
}: {
  posts: BlogPostRow[];
  V: Tokens;
  mono: string;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null); // slug | "__new__" | null
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [date, setDate] = useState("");
  const [tags, setTags] = useState("");
  const [minutes, setMinutes] = useState(5);
  const [cover, setCover] = useState("");
  const [published, setPublished] = useState(false);
  const [blocks, setBlocks] = useState<EditorBlock[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Form açıkken listeden gelen taze veri alanları EZMEMELİ (10sn polling).
  useEffect(() => {
    if (editing === null) setErr(null);
  }, [editing]);

  const openNew = () => {
    setEditing("__new__");
    setSlug(""); setTitle(""); setDesc(""); setDate("");
    setTags(""); setMinutes(5); setCover(""); setPublished(false);
    setBlocks([{ t: "p", x: "" }]);
    setErr(null);
  };

  const openEdit = (p: BlogPostRow) => {
    setEditing(p.slug);
    setSlug(p.slug); setTitle(p.title); setDesc(p.description);
    setDate(p.date); setTags(p.tags.join(", ")); setMinutes(p.minutes);
    setCover(p.cover ?? ""); setPublished(p.published);
    setBlocks(parseEditorBlocks(p.blocks));
    setErr(null);
  };

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await adminGql(UPSERT, {
        i: {
          slug, title, description: desc,
          date: date || null,
          tags: tags.split(",").map((s) => s.trim()).filter(Boolean),
          minutes, cover: cover || null,
          blocks: JSON.stringify(cleanBlocks(blocks)),
          published,
        },
      });
      setEditing(null);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "kaydedilemedi");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: BlogPostRow) => {
    if (!confirm(`"${p.title}" kalıcı olarak silinsin mi?`)) return;
    setBusy(true);
    try {
      await adminGql(DELETE, { s: p.slug });
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "silinemedi");
    } finally {
      setBusy(false);
    }
  };

  const input: React.CSSProperties = {
    width: "100%", marginTop: 5, padding: "9px 12px", borderRadius: 10,
    border: `1px solid ${V.t12}`, background: "transparent", color: V.ink,
    fontSize: 13, outline: "none",
  };
  const label = (t: string) => (
    <div style={{
      fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em",
      textTransform: "uppercase", color: V.faint,
    }}>{t}</div>
  );
  const btn = (bg: string, color: string): React.CSSProperties => ({
    padding: "8px 16px", borderRadius: 10, background: bg, color,
    fontWeight: 800, fontSize: 12.5, cursor: busy ? "wait" : "pointer",
    border: "none", opacity: busy ? 0.6 : 1,
  });

  const setBlock = (i: number, b: EditorBlock) =>
    setBlocks((prev) => prev.map((old, j) => (j === i ? b : old)));
  const move = (i: number, d: -1 | 1) =>
    setBlocks((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
        <button onClick={openNew} style={btn("#BC5A3C", "#FBF9F4")}>+ Yeni yazı</button>
      </div>

      {err && (
        <div style={{
          marginBottom: 12, padding: "10px 14px", borderRadius: 10,
          background: "rgba(176,74,58,.12)", color: V.loss, fontSize: 12.5,
        }}>{err}</div>
      )}

      {editing !== null && (
        <div style={{
          marginBottom: 16, background: V.card, borderRadius: 16,
          border: "1px solid rgba(188,90,60,.35)", padding: "20px 22px",
        }}>
          <div style={{
            fontSize: 11, fontWeight: 800, letterSpacing: ".05em",
            textTransform: "uppercase", color: "#A84F33",
          }}>
            {editing === "__new__" ? "Yeni yazı" : `Düzenle: ${editing}`}
          </div>

          <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              {label("slug (URL)")}
              <input value={slug} onChange={(e) => setSlug(e.target.value)}
                placeholder="locke-build-rehberi" style={{ ...input, fontFamily: mono }} />
            </div>
            <div>
              {label("başlık")}
              <input value={title} onChange={(e) => setTitle(e.target.value)} style={input} />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            {label("açıklama (SEO + liste özeti)")}
            <input value={desc} onChange={(e) => setDesc(e.target.value)} style={input} />
          </div>

          <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
            <div>
              {label("tarih (YYYY-MM-DD)")}
              <input value={date} onChange={(e) => setDate(e.target.value)}
                placeholder="bugün" style={{ ...input, fontFamily: mono }} />
            </div>
            <div>
              {label("etiketler (virgülle)")}
              <input value={tags} onChange={(e) => setTags(e.target.value)} style={input} />
            </div>
            <div>
              {label("okuma (dk)")}
              <input type="number" value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value) || 0)} style={input} />
            </div>
            <div>
              {label("yayında")}
              <div onClick={() => setPublished((v) => !v)} style={{
                marginTop: 5, padding: "9px 12px", borderRadius: 10, cursor: "pointer",
                border: `1px solid ${published ? V.win : V.t12}`,
                color: published ? V.win : V.faint, fontSize: 12.5, fontWeight: 800,
                textAlign: "center",
              }}>{published ? "YAYINDA" : "TASLAK"}</div>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            {label("kapak görseli (URL)")}
            <input value={cover} onChange={(e) => setCover(e.target.value)}
              placeholder="https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg"
              style={{ ...input, fontFamily: mono, fontSize: 12 }} />
            {cover && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={cover} alt="" style={{
                marginTop: 8, width: "100%", maxHeight: 140, objectFit: "cover",
                borderRadius: 10, border: `1px solid ${V.t08}`,
              }} />
            )}
          </div>

          {/* --- bloklar --- */}
          <div style={{ marginTop: 20, borderTop: `1px solid ${V.t08}`, paddingTop: 16 }}>
            {label(`bloklar (${blocks.length})`)}
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
              {blocks.map((b, i) => (
                <div key={i} style={{
                  border: `1px solid ${V.t08}`, borderRadius: 12, padding: "12px 14px",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <select
                      value={b.t}
                      onChange={(e) => setBlock(i, emptyBlock(e.target.value as EditorBlock["t"]))}
                      style={{
                        padding: "5px 8px", borderRadius: 8, border: `1px solid ${V.t12}`,
                        background: "transparent", color: V.ink, fontSize: 12, fontWeight: 700,
                      }}
                    >
                      {BLOCK_TYPES.map((o) => (
                        <option key={o.t} value={o.t}>{o.label}</option>
                      ))}
                    </select>
                    <div style={{ flex: 1 }} />
                    <button onClick={() => move(i, -1)} style={btn("transparent", V.faint)}>↑</button>
                    <button onClick={() => move(i, 1)} style={btn("transparent", V.faint)}>↓</button>
                    <button onClick={() => setBlocks((p) => p.filter((_, j) => j !== i))}
                      style={btn("transparent", V.loss)}>sil</button>
                  </div>

                  {(b.t === "p" || b.t === "h2" || b.t === "h3" || b.t === "quote") && (
                    <textarea value={b.x} rows={b.t === "p" ? 4 : 2}
                      onChange={(e) => setBlock(i, { ...b, x: e.target.value })}
                      style={{ ...input, marginTop: 0, resize: "vertical", lineHeight: 1.6 }} />
                  )}

                  {b.t === "ul" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {b.x.map((li, j) => (
                        <input key={j} value={li}
                          onChange={(e) => setBlock(i, {
                            ...b, x: b.x.map((v, k) => (k === j ? e.target.value : v)),
                          })}
                          style={{ ...input, marginTop: 0 }} />
                      ))}
                      <button onClick={() => setBlock(i, { ...b, x: [...b.x, ""] })}
                        style={{ ...btn("transparent", V.faint), alignSelf: "flex-start" }}>+ madde</button>
                    </div>
                  )}

                  {b.t === "image" && (
                    <div style={{ display: "grid", gap: 8 }}>
                      <input value={b.src} placeholder="görsel URL"
                        onChange={(e) => setBlock(i, { ...b, src: e.target.value })}
                        style={{ ...input, marginTop: 0, fontFamily: mono, fontSize: 12 }} />
                      <input value={b.caption ?? ""} placeholder="alt yazı (opsiyonel)"
                        onChange={(e) => setBlock(i, { ...b, caption: e.target.value })}
                        style={{ ...input, marginTop: 0 }} />
                    </div>
                  )}

                  {b.t === "champions" && (
                    <div style={{ display: "grid", gap: 8 }}>
                      <input value={b.names.join(", ")}
                        placeholder="Ahri, Yasuo, Thresh (DDragon adları)"
                        onChange={(e) => setBlock(i, {
                          ...b, names: e.target.value.split(",").map((s) => s.trim()),
                        })}
                        style={{ ...input, marginTop: 0 }} />
                      <input value={b.caption ?? ""} placeholder="alt yazı (opsiyonel)"
                        onChange={(e) => setBlock(i, { ...b, caption: e.target.value })}
                        style={{ ...input, marginTop: 0 }} />
                    </div>
                  )}

                  {b.t === "callout" && (
                    <div style={{ display: "grid", gap: 8 }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        {(["info", "tip", "warn"] as const).map((tone) => (
                          <div key={tone} onClick={() => setBlock(i, { ...b, tone })} style={{
                            padding: "5px 12px", borderRadius: 8, cursor: "pointer", fontSize: 12,
                            fontWeight: 800,
                            border: `1px solid ${b.tone === tone ? "#BC5A3C" : V.t12}`,
                            color: b.tone === tone ? "#BC5A3C" : V.faint,
                          }}>{tone}</div>
                        ))}
                      </div>
                      <input value={b.title ?? ""} placeholder="kutu başlığı (opsiyonel)"
                        onChange={(e) => setBlock(i, { ...b, title: e.target.value })}
                        style={{ ...input, marginTop: 0 }} />
                      <textarea value={b.x} rows={3}
                        onChange={(e) => setBlock(i, { ...b, x: e.target.value })}
                        style={{ ...input, marginTop: 0, resize: "vertical" }} />
                    </div>
                  )}

                  {b.t === "stats" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {b.items.map((s, j) => (
                        <div key={j} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 6 }}>
                          <input value={s.value} placeholder="53.2%"
                            onChange={(e) => setBlock(i, {
                              ...b, items: b.items.map((v, k) => (k === j ? { ...v, value: e.target.value } : v)),
                            })} style={{ ...input, marginTop: 0 }} />
                          <input value={s.label} placeholder="Winrate"
                            onChange={(e) => setBlock(i, {
                              ...b, items: b.items.map((v, k) => (k === j ? { ...v, label: e.target.value } : v)),
                            })} style={{ ...input, marginTop: 0 }} />
                          <input value={s.hint ?? ""} placeholder="not (opsiyonel)"
                            onChange={(e) => setBlock(i, {
                              ...b, items: b.items.map((v, k) => (k === j ? { ...v, hint: e.target.value } : v)),
                            })} style={{ ...input, marginTop: 0 }} />
                        </div>
                      ))}
                      <button onClick={() => setBlock(i, { ...b, items: [...b.items, { label: "", value: "" }] })}
                        style={{ ...btn("transparent", V.faint), alignSelf: "flex-start" }}>+ kart</button>
                    </div>
                  )}

                  {b.t === "table" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <input value={b.head.join(" | ")} placeholder="Kolon1 | Kolon2"
                        onChange={(e) => setBlock(i, {
                          ...b, head: e.target.value.split("|").map((s) => s.trim()),
                        })} style={{ ...input, marginTop: 0, fontWeight: 700 }} />
                      {b.rows.map((r, j) => (
                        <input key={j} value={r.join(" | ")} placeholder="hücre | hücre"
                          onChange={(e) => setBlock(i, {
                            ...b,
                            rows: b.rows.map((v, k) =>
                              k === j ? e.target.value.split("|").map((s) => s.trim()) : v),
                          })} style={{ ...input, marginTop: 0 }} />
                      ))}
                      <button onClick={() => setBlock(i, { ...b, rows: [...b.rows, b.head.map(() => "")] })}
                        style={{ ...btn("transparent", V.faint), alignSelf: "flex-start" }}>+ satır</button>
                    </div>
                  )}

                  {b.t === "divider" && (
                    <div style={{ fontSize: 12, color: V.faint }}>— bölüm ayracı —</div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {BLOCK_TYPES.map((o) => (
                <button key={o.t} onClick={() => setBlocks((p) => [...p, emptyBlock(o.t)])}
                  style={{
                    padding: "6px 12px", borderRadius: 9, fontSize: 12, fontWeight: 700,
                    border: `1px solid ${V.t12}`, background: "transparent",
                    color: V.mut, cursor: "pointer",
                  }}>+ {o.label}</button>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 18, display: "flex", gap: 10 }}>
            <button onClick={save} disabled={busy} style={btn("#BC5A3C", "#FBF9F4")}>
              {busy ? "kaydediliyor…" : "Kaydet"}
            </button>
            <button onClick={() => setEditing(null)} style={btn("transparent", V.faint)}>Vazgeç</button>
            {slug && (
              <a href={`/blog/${slug}`} target="_blank" rel="noreferrer"
                style={{ ...btn("transparent", V.faint), textDecoration: "none", lineHeight: "20px" }}>
                Önizle ↗
              </a>
            )}
          </div>
        </div>
      )}

      <div style={{ background: V.card, borderRadius: 16, border: `1px solid ${V.t08}`, overflow: "hidden" }}>
        {posts.length === 0 && (
          <div style={{ padding: "26px 20px", fontSize: 13, color: V.faint, textAlign: "center" }}>
            Henüz panelden yazılmış içerik yok. Depodaki statik yazılar sitede görünmeye devam eder.
          </div>
        )}
        {posts.map((p) => (
          <div key={p.slug} style={{
            display: "grid", gridTemplateColumns: "1fr 110px 90px 120px",
            gap: 10, padding: "13px 20px", borderTop: `1px solid ${V.t08}`, alignItems: "center",
          }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>{p.title}</div>
              <div style={{ fontSize: 11.5, color: V.faint, fontFamily: mono, marginTop: 2 }}>
                /blog/{p.slug}
              </div>
            </div>
            <div style={{ fontSize: 12, color: V.mut, fontFamily: mono }}>{p.date}</div>
            <div style={{
              fontSize: 11.5, fontWeight: 800,
              color: p.published ? V.win : V.faint,
            }}>{p.published ? "YAYINDA" : "TASLAK"}</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => openEdit(p)} style={btn("transparent", V.mut)}>düzenle</button>
              <button onClick={() => remove(p)} style={btn("transparent", V.loss)}>sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
