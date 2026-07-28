// LoL Classic (S3) varlıklarını DDragon 3.6.15'ten public/classic'e indirir —
// kendi depomuzda dururlar (kullanıcı kararı: eski CDN garantisine yaslanma).
import { mkdirSync, writeFileSync, existsSync } from "fs";
const V = "3.6.15", CDN = `https://ddragon.leagueoflegends.com/cdn/${V}`;
const out = "public/classic";
for (const d of ["item", "rune", "mastery", "champion", "data"]) mkdirSync(`${out}/${d}`, { recursive: true });
const j = async (u) => (await fetch(u)).json();
const save = async (u, p) => { if (existsSync(p)) return; const r = await fetch(u); if (!r.ok) return; writeFileSync(p, Buffer.from(await r.arrayBuffer())); };
const [items, runes, masteries, champs] = await Promise.all([
  j(`${CDN}/data/en_US/item.json`), j(`${CDN}/data/en_US/rune.json`),
  j(`${CDN}/data/en_US/mastery.json`), j(`${CDN}/data/en_US/champion.json`),
]);
for (const [n, d] of [["item", items], ["rune", runes], ["mastery", masteries], ["champion", champs]])
  writeFileSync(`${out}/data/${n}.json`, JSON.stringify(d));
let c = 0;
for (const id of Object.keys(items.data)) { await save(`${CDN}/img/item/${id}.png`, `${out}/item/${id}.png`); c++; }
for (const id of Object.keys(runes.data)) { await save(`${CDN}/img/rune/${runes.data[id].image.full}`, `${out}/rune/${runes.data[id].image.full}`); c++; }
for (const id of Object.keys(masteries.data)) { await save(`${CDN}/img/mastery/${id}.png`, `${out}/mastery/${id}.png`); c++; }
for (const k of Object.keys(champs.data)) { await save(`${CDN}/img/champion/${k}.png`, `${out}/champion/${k}.png`); c++; }
console.log("varlık:", c);
