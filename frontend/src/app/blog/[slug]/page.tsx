import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Blocks } from "../blocks";
import { postBySlug, sortedPosts } from "@/lib/blog/posts";
import { hreflangAlternates } from "@/lib/locales";
import { SITE_URL } from "@/lib/site";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) return { title: "Blog | report.gg" };
  return {
    title: `${post.title} | report.gg`,
    description: post.description,
    alternates: { canonical: `/blog/${slug}`, languages: hreflangAlternates(`/blog/${slug}`) },
    openGraph: { title: post.title, description: post.description, type: "article", url: `/blog/${slug}` },
    twitter: { card: "summary", title: post.title, description: post.description },
  };
}

function fmtDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  });
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) notFound();

  const others = sortedPosts().filter((p) => p.slug !== slug).slice(0, 2);
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    author: { "@type": "Organization", name: "report.gg", url: `${SITE_URL}/` },
    publisher: { "@type": "Organization", name: "report.gg", url: `${SITE_URL}/` },
    mainEntityOfPage: `${SITE_URL}/blog/${slug}`,
  });

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "40px 24px 80px", width: "100%" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <Link href="/blog" style={{ fontSize: 13, fontWeight: 700, color: "var(--faint)", textDecoration: "none" }}>
        ← Blog
      </Link>
      <div style={{ marginTop: 16, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {post.tags.map((t) => (
          <span key={t} style={{
            fontSize: 10.5, fontWeight: 800, letterSpacing: ".05em",
            textTransform: "uppercase", color: "#BC5A3C",
          }}>{t}</span>
        ))}
        <span style={{ fontSize: 11.5, color: "var(--faint)" }}>
          {fmtDate(post.date)} · {post.minutes} min read
        </span>
      </div>
      <h1 className="serif" style={{ fontSize: 30, margin: "10px 0 20px", lineHeight: 1.25, letterSpacing: "-.01em" }}>
        {post.title}
      </h1>
      <article><Blocks blocks={post.blocks} /></article>

      {others.length > 0 && (
        <section style={{ marginTop: 44, borderTop: "1px solid var(--t08)", paddingTop: 22 }}>
          <div className="section-label" style={{ color: "var(--faint)", marginBottom: 12 }}>Keep reading</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {others.map((p) => (
              <Link key={p.slug} href={`/blog/${p.slug}`} style={{
                padding: "14px 16px", borderRadius: 12, background: "var(--card)",
                border: "1px solid var(--t08)", textDecoration: "none", color: "inherit",
              }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>{p.title}</div>
                <div style={{ fontSize: 12.5, color: "var(--mut)", marginTop: 4, lineHeight: 1.6 }}>
                  {p.description}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
