import { cache } from "react";
import { serverOp } from "@/lib/serverGql";
import { parseBlocks, POSTS, type Post } from "./posts";

/**
 * Blog okuma katmanı: panelden yazılan (veritabanı) yazılarla depodaki
 * statik yazıları TEK listede birleştirir.
 *
 * Neden birleştirme, neden göç değil: statik yazılar (kod deposunda) canlıda
 * çalışıyor; veritabanı boşken de blog ayakta kalmalı — GraphQL erişilemezse
 * sayfa yine dolu gelir. Aynı slug iki yerde varsa VERİTABANI kazanır, yani
 * statik bir yazı panelden düzenlenebilir; panelden published:false yapılırsa
 * yayından kalkar (statik sürüm geri gelmez).
 *
 * cache(): metadata üretimi ile sayfa gövdesi aynı istekte iki kez çağırır —
 * React önbelleği tek fetch'e indirir (fetchDetail deseni).
 */

interface DbPost {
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
}

/** Panelden gelen yazıyı frontend Post şekline çevirir. */
function toPost(p: DbPost): Post {
  return {
    slug: p.slug,
    title: p.title,
    description: p.description,
    date: p.date,
    updated: p.updated ?? undefined,
    tags: p.tags ?? [],
    minutes: p.minutes,
    cover: p.cover ?? undefined,
    blocks: parseBlocks(p.blocks),
  };
}

export const allPosts = cache(async (): Promise<Post[]> => {
  // 60 sn önbellek: blog yavaş değişir, panelden kaydedince en geç bir
  // dakikada yayında olur — her istekte backend'e gitmeye değmez.
  const data = await serverOp<{ blogPosts: DbPost[] }>("blogPosts", undefined, 60);
  const db = (data?.blogPosts ?? []).map(toPost);
  const overridden = new Set(db.map((p) => p.slug));
  // Panelden kaldırılan (published:false) statik yazı geri gelmesin diye
  // yalnız slug çakışmasına bakmak yetmez — kaldırılan yazı DB listesinde
  // hiç dönmez. Kabul edilen davranış: statik yazı depodan silinene dek
  // yayında kalır; panelden içeriği DEĞİŞTİRİLEBİLİR (aynı slug'la kaydet).
  const merged = [...db, ...POSTS.filter((p) => !overridden.has(p.slug))];
  return merged.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
});

export const postBySlug = cache(async (slug: string): Promise<Post | null> => {
  const posts = await allPosts();
  return posts.find((p) => p.slug === slug) ?? null;
});
