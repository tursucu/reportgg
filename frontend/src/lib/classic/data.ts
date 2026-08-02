import { readFileSync } from "fs";
import { join } from "path";
import { staticAsset } from "@/lib/ddragon";

// 3.6.15 verisi (public/classic/data — scripts/classic-fetch.mjs indirir).
// Rehberler eşya/rün'e İSİMLE referans verir; burada ikon dosyasına çözülür.
// Sunucu tarafında bir kez okunur (module cache).

type Entry = { id: string; name: string; icon: string };

function load(file: string, iconDir: string): Entry[] {
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), "public/classic/data", file), "utf8"),
  ) as { data: Record<string, { name: string; image?: { full: string } }> };
  return Object.entries(raw.data).map(([id, d]) => ({
    id,
    name: d.name,
    icon: staticAsset(
      iconDir === "rune" ? `/classic/rune/${d.image?.full}` : `/classic/${iconDir}/${id}.png`,
    ),
  }));
}

let items: Entry[] | null = null;
let runes: Entry[] | null = null;

function ensure() {
  if (!items) items = load("item.json", "item");
  if (!runes) runes = load("rune.json", "rune");
}

export function itemByName(name: string): Entry | null {
  ensure();
  const q = name.toLowerCase();
  return items!.find((i) => i.name.toLowerCase() === q) ?? items!.find((i) => i.name.toLowerCase().includes(q)) ?? null;
}

export function runeByName(name: string): Entry | null {
  ensure();
  const q = name.toLowerCase();
  return runes!.find((i) => i.name.toLowerCase() === q) ?? runes!.find((i) => i.name.toLowerCase().includes(q)) ?? null;
}

export const classicChampIcon = (champ: string) => staticAsset(`/classic/champion/${champ}.png`);
