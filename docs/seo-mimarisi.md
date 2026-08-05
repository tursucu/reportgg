# report.gg SEO Mimarisi — op.gg analizinin bize uyarlanmış hali

> Kaynak: `opgg-seo-analizi.md` (5 Ağustos 2026 canlı site incelemesi)
> Bu belge: aynı formülün report.gg karşılığı + ne yapıldı / ne kaldı
> Son güncelleme: 2026-08-05

**Önce bir düzeltme:** kaynak belgenin 6. bölümü report.gg'yi Valorant tarzı bir
site sanıp "ajan/karakter/silah" eşlemesi yapmış. Biz op.gg ile **aynı
dikeydeyiz** — aynı oyun, aynı varlıklar, aynı arama nitelikleri. Yani formül
uyarlanmıyor, **birebir uygulanıyor**. Eşleme tablosu bu yüzden gereksiz;
aşağıdaki tablo doğrudan sayfa tipi karşılaştırması.

---

## 1. Durum tablosu — op.gg vs report.gg

| Sayfa tipi | op.gg | report.gg | Durum |
|---|---|---|---|
| Şampiyon build | `/lol/champions/{c}/build` | `/lol/champions/{c}` | ✅ |
| Koridor varyantı | `/build/{top,jungle,mid,adc,support}` — 865 URL | `/lol/champions/{c}/build/{lane}` | ✅ **2026-08-05** |
| Counter | `/counters` | `/lol/champions/{c}/counters` | ✅ |
| Rün | `/runes` | `/lol/champions/{c}/runes` | ✅ |
| Eşya | `/items` | `/lol/champions/{c}/items` | ✅ |
| Yetenek | `/skills` | `/lol/champions/{c}/skills` | ✅ |
| İkili eşleşme | ❌ yok | `/lol/champions/{c}/vs/{o}` | ✅ **bizde fazladan** |
| Şampiyon leaderboard | `/leaderboards/champions/{c}` | `/lol/leaderboard/champions/{c}` | ✅ |
| Oyuncu profili | `/summoners/{r}/{ad-tag}` | `/lol/{r}/{ad-tag}` | ✅ (URL bizde daha kısa) |
| Jungle rotaları | `/jungle-paths` | — | ⏳ veri var (`jgr.*`), UI yok |
| Sinerjiler | `/synergies` | — | ⏳ yeni sayaç ister |
| Trendler | `/trends` | — | ⏳ patch kovaları hazır |
| Mod sayfaları (ARAM…) | 7 mod × 173 | — | ⛔ ARAM verisi toplanmıyor (karar ister) |
| Skinler | 2.097 URL | — | ⛔ Match-V5'te `skinId` yok |
| Yama notları | `/game-update/{slug}` | `/blog/{slug}` | ✅ (blog CMS) |

**Bizde olup onlarda olmayan:** `vs` sayfaları (ikili eşleşme), DNA şeffaflık
sayfası (`/lol/dna`), skor v2 faz kırılımı, çerez politikasında gerçek çerez
tablosu.

---

## 2. Bu turda yapılanlar (2026-08-05)

### 2.1 Oyuncu profili snippet'i — canlı veriden

Kaynak belgenin en önemli bulgusu: op.gg'nin trafik bel kemiği, profil
açıklamasının **gerçek veriden** üretilmesi. Bizimki statikti:

> ~~"X#Y (EUW) LoL profili: maç geçmişi, şampiyon istatistikleri, LP grafiği ve
> sezonluk analiz."~~ — her oyuncuda aynı cümle

Şimdi:

> "Hide on bush#KR1 (KR) / Grandmaster I 1611 LP / 316W 264L 54% WR /
> Aurora 40G 53% (2.9 KDA), Yone 33G 48% (2.2 KDA), Ryze 26G 58% (3.1 KDA) /
> match history, LP graph and season analysis on report.gg"

Rank, LP, galibiyet/mağlubiyet, kazanma oranı ve **en çok oynanan üç şampiyon**
maç/WR/KDA ile. Milyonlarca oyuncu kendi ya da rakibinin adını arıyor; snippet'te
gerçek sayı görmek tıklamayı belirliyor. Sezon karnesi `playerChampionStats`'tan,
React `cache()` ile aynı render'da tek çağrı. Profil sayfasına ayrıca canonical
eklendi (yoktu).

### 2.2 Koridor sayfaları — kayıp yüzey açıldı

`?lane=top` bir sorgu parametresiydi ve `robots.txt` Googlebot'a `/*?*` yolunu
kapattığı için **bu yüzey arama motoruna tamamen görünmezdi.** Artık gerçek URL:

```
/lol/champions/Garen/build/top
/lol/champions/LeeSin/build/jungle
```

Kendi canonical'ı, kendi başlık/açıklama şablonu ("Garen Top Build — Runes,
Items & Counters — LoL 16.15"), kendi breadcrumb'ı, 15 dil hreflang'i.

**İnce sayfa üretmiyoruz:** rol payı %5 altı veya 200 maçtan az koridorlar
`noindex` döner ve sitemap'e hiç girmez. op.gg 865 URL basıyor; biz yalnız
gerçek örneklemi olanları listeliyoruz — dev veritabanında 77 URL, canlıda veri
büyüdükçe artar.

### 2.3 `lastmod` geri geldi — ama uydurma değil

2026-07-20'de `lastmod` bilerek kaldırılmıştı: her istekte "şimdi değişti"
damgası basıyorduk ve Google tutarsız lastmod'u tespit edince sitemap sinyaline
güvenini düşürür. Şimdi `champion_stats.updatedAt`'ten geliyor — yani **veri
fiilen değiştiğinde değişen** bir damga, güne yuvarlanmış. op.gg'nin günlük
lastmod'u sürekli recrawl'ı besliyor; bizde de veri gerçekten günlük değişiyor,
dolayısıyla meşru.

### 2.4 Meta keywords + ölü rakipler

Google 2009'dan beri meta keywords'ü yok sayıyor ama **Naver ve Yandex** hâlâ
okuyor — op.gg'nin bunu tutmasının sebebi bu (Kore + Rusya pazarı).

Listeye kapanmış rakiplerin adlarını ekledik: `champion.gg`, `lolking`,
`lolnexus`, `lolskill`, `probuilds`. Mantık: bu siteler kapandı, markalarını
arayan insanlar hâlâ var ve gidecek yer arıyorlar. **Marka isimlerini
sahiplenmiyoruz**, yalnız aynı ihtiyaca cevap verdiğimizi işaretliyoruz —
sayfa metninde bu isimler geçmiyor, orada karşılaştırma yapmak yanıltıcı olurdu.

### 2.5 Önceki turda (aynı gün)

- Ana sayfa + champions/tiers/leaderboard başlıkları **istek diline** bağlandı
  (ana sayfa yalnız İngilizceydi, index'ler yalnız Türkçe).
- Başlık/açıklamalara **canlı yama + işlenen maç sayısı** girdi
  ("LoL 16.15 Tier List — 98.576 dereceli maçtan").
- `SearchAction` + `/search` sayfası (sitelinks searchbox koşulu).
- Fontlar depoya alındı (build artık ağdan bağımsız).

---

## 3. Kalan işler — öncelik sırasıyla

1. **OG görseli (1200×630)** — op.gg'de sabit marka görseli + `width/height`
   etiketleri var, bizde hiç yok. Paylaşımlarda kart boş görünüyor.
   `opengraph-image.tsx` ile dinamik üretmek en temizi (binary varlık yok,
   şampiyon sayfasında şampiyon adı/WR basılabilir).
2. **Trend sayfaları** `/lol/champions/{c}/trends` — patch kovaları zaten
   agregatta; çoklu patch okuyan bir alan + çizgi grafik. Yeni veri gerekmez.
3. **Jungle rotaları** `/jungle-paths` — `jgr.<rota>` sayaçları birikiyor,
   GraphQL alanı + mini harita çizimi gerek.
4. **Sinerjiler** `/synergies` — takım-içi ikili sayacı (matchup'ın ayna hali);
   agg bayrağı sıfırlamasıyla geriye dönük sayılır.
5. **ARAM kararı** — mod sayfaları op.gg'de 7 mod × 173 şampiyon. Bizde queue
   450 hiç toplanmıyor; açmak Riot bütçesi + disk demek. **Karar senin.**
6. **Naver Search Advisor + Yandex Webmaster kaydı** — meta keywords'ün karşılığı
   ancak site kayıtlıysa alınır.
7. **Ahrefs/benzeri site denetimi** — op.gg'de doğrulama metası var, sürekli
   teknik denetim yaptıklarının işareti.

## 4. Kopyalamadığımız şey (bilinçli)

- **op.gg'nin TR sayfasında İngilizce canonical** var (SSR locale çözümü
  cookie'ye bağlı olduğu için). Bu bir hata, kopyalanmamalı — bizde locale
  sayfaları kendi canonical'ını taşıyor.
- **op.gg ana sayfasında H1 yok.** Bizde var ve olmalı: ana sayfa artık gerçek
  içerik taşıyan bir sayfa, sadece arama kutusu hub'ı değil (AdSense reddinin
  cevabı da buydu).
