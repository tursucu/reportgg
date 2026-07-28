import type { Metadata } from "next";
import Link from "next/link";
import { sortedPosts } from "@/lib/blog/posts";
import { hreflangAlternates } from "@/lib/locales";

// Blog index'i — özgün editoryal içerik yüzeyi (AdSense "düşük değerli
// içerik" reddinin cevabı + uzun-kuyruk SEO).

export const metadata: Metadata = {
  title: "Blog — League of Legends Analysis & Guides | report.gg",
  description:
    "Original writing on League of Legends performance analysis: how match scores are calculated, what playstyle data reveals, and practical guides for new game modes.",
  alternates: { canonical: "/blog", languages: hreflangAlternates("/blog") },
};

function fmtDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  });
}

export default function BlogIndex() {
  const posts = sortedPosts();
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "40px 24px 80px", width: "100%" }}>
      <h1 className="serif" style={{ fontSize: 30, letterSpacing: "-.01em", margin: 0 }}>Blog</h1>
      <p style={{ marginTop: 10, fontSize: 14.5, lineHeight: 1.75, color: "var(--mut)", maxWidth: 640 }}>
        How we analyse League of Legends games, what our data shows, and guides written by
        people who play the game — not generated from templates.
      </p>

      <div style={{ marginTop: 30, display: "flex", flexDirection: "column", gap: 14 }}>
        {posts.map((p) => (
          <Link key={p.slug} href={`/blog/${p.slug}`} style={{
            display: "block", padding: "20px 22px", borderRadius: 16,
            background: "var(--card)", border: "1px solid var(--t08)",
            textDecoration: "none", color: "inherit",
          }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              {p.tags.map((t) => (
                <span key={t} style={{
                  fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase",
                  color: "#BC5A3C",
                }}>{t}</span>
              ))}
              <span style={{ fontSize: 11.5, color: "var(--faint)" }}>
                {fmtDate(p.date)} · {p.minutes} min read
              </span>
            </div>
            <h2 className="serif" style={{ fontSize: 19, margin: "8px 0 6px", letterSpacing: "-.01em" }}>
              {p.title}
            </h2>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.7, color: "var(--mut)" }}>{p.description}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
