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

## 2b. Denetim turu 2 (2026-08-05, ikinci belge) — 5 kusur + düzeltmeleri

Kullanıcı canlı site taramasına dayalı ikinci bir denetim belgesi verdi.
Beş bulgunun **hepsi canlı HTML'de doğrulandı**, hepsi düzeltildi.

### R1 — Lokalize sayfalarda canonical İngilizce'yi gösteriyordu 🔴

En pahalı hata: `/tr/lol/champions/Aatrox` sayfasının canonical'ı
`https://report.gg/lol/champions/Aatrox` idi. Bu Google'a "TR sayfası EN'in
kopyası, sadece EN'i indeksle" demek — **13 dilin tamamı index dışıydı** ve
canonical hreflang ile çeliştiği için Google hreflang setini de bütünüyle yok
sayıyordu. 14 dillik çeviri emeği arama motoruna hiç ulaşmıyordu.

Düzeltme: `i18nServer.seoAlternates(path)` — canonical artık **kendi locale
URL'ine** döner. Dil, `requestLang()` ile DEĞİL yalnız proxy'nin `x-locale`
başlığıyla çözülür; cookie/Accept-Language'a bakmak, öneksiz URL'i Türkçe
cookie'li bir tarayıcıda `/tr/...`'ye kanonikleştirirdi.

⚠️ İçeriği her dilde AYNI İngilizce olan sayfalar (privacy/terms/cookies/
about/blog/classic) bilerek dilsiz canonical'da bırakıldı — orada gerçek
çeviri yok, doğru davranış kopya konsolidasyonu.

Ayrıca layout'un varsayılan `alternates` bloğu KALDIRILDI: miras kalan sabit
`canonical: "/"`, kendi alternates'ini yazmayan her sayfayı ana sayfaya
kanonikleştiriyordu (sessiz index kaybı tuzağı).

### R2 — hreflang yönlendirmeye işaret ediyordu 🔴

Ana sayfa hreflang'i `https://report.gg/tr/` gösteriyordu, o adres 308'le
`/tr`ye gidiyor. Google **redirect'e giden hreflang'i geçersiz sayar**.
`hreflangAlternates` artık `localePath`'ten üretiyor; sondaki slash politikası
tek: hiçbir yolun sonunda slash yok.

### R3 — og:image yoktu, Twitter kartı küçüktü 🔴

Sitede hiç `og:image` yoktu (şampiyon sayfasındaki 120×120 ikon sosyal kart
olamaz) ve `twitter:card=summary` idi. Şimdi iki kart:
- `app/opengraph-image.tsx` — marka kartı (koyu zemin, terracotta şerit,
  başlık + yüzey pilleri). Build zamanında üretiliyor, 58KB.
- `app/lol/champions/[name]/opengraph-image.tsx` — **şampiyon kartı**: splash
  art + gerçek yama + WR + örneklem. Veri `fetchDetail` cache'ini paylaşır,
  ek backend yükü yok (ölçüm: 0.76s soğuk üretim).

⚠️ **İki tuzak** (ikisi de ölçülerek bulundu):
1. Metadata **shallow** merge edilir: bir sayfa kendi `openGraph` bloğunu
   yazdığı an layout'unki (ve oraya iliştirilen file-based görsel) komple
   düşer. İlk denemede /lol/tiers, /counters, /vs ve koridor sayfalarında
   og:image HİÇ basılmıyordu. Çözüm `lib/site.ts`'teki `OG_BRAND` /
   `ogChampion()` sabitleri, her openGraph'a açıkça yayılır. Aynısı
   `twitter.card` için de geçerli — her sayfa kendisi yazmalı.
2. **satori**, birden çok çocuğu olan her `<div>`'de açık `display` ister;
   metin + ifade yan yana konunca render 500 veriyor. Kartlarda çok parçalı
   metinler tek şablon dizesine toplandı.

### R4 — Facet sayfalarında H1 farklılaşmıyordu 🟡

`/counters`, `/items`, `/runes`, `/skills` ve koridor sayfalarının hepsinde
H1 = "Aatrox". Başlıklar ayrışıyordu ama sayfanın intenti H1'de kayboluyordu.
`ChampionDetailClient`'a `headingSuffix` prop'u eklendi: "Aatrox Counters",
"Aatrox Item Build", "Aatrox Runes", "Aatrox Skill Order", "Aatrox Top Build".
Ana şampiyon sayfası değişmedi (prototipe sadık, orada yalnız ad).

### R5 — Sitemap'lerde locale URL'i hiç yoktu 🟡

Envanterlerde yalnız İngilizce URL'ler vardı. `urlset()` artık opsiyonel
`path` alanı taşıyan girdilere 14 dilin `xhtml:link` alternatifini basıyor
(x-default dahil 15 satır). Yalnız GERÇEKTEN lokalize yüzeylerde açık:
şampiyon + facet + koridor + vs + şampiyon leaderboard + ana sayfa/champions/
tiers/leaderboard/dna. Sabit İngilizce sayfalarda (blog, yasal metinler)
alternatif yazmak yanlış sinyal olurdu.

### Ek — profil snippet'inde tekrarlı şampiyon (canlıda ölçüldü)

`player_champion_stats` satırları KORİDOR bazlı (`…|champ|ROL`). Ham listeyi
maça göre sıralayıp ilk 3'ü almak çok rol oynanan şampiyonda aynı ismi üç kez
basıyordu: **"Riven 80G, Riven 29G, Riven 25G"**. Roller artık şampiyon
bazında toplanıyor (WR/KDA ham toplamlardan yeniden hesaplanır, oran
ortalaması alınmaz). Doğrulama (canlı backend): **"Riven 139G 60% (2.8 KDA),
Qiyana 9G 44%, Camille 7G 57%"**.

### Denetim belgesinin katılmadığım tek noktası

Belge, `/lol/champions/{c}/build/{lane}` envanterinin 331 URL olmasını op.gg'nin
865'iyle kıyaslayıp eksik gibi gösteriyor. Bu bilinçli: rol payı %5 ve 200 maç
altındaki koridorlar `noindex` döner ve sitemap'e girmez. 3 maçlık "Thresh
top" sayfası basmak ince içerik üretmektir; sayı veri büyüdükçe kendiliğinden
artar.

---

## 3. Kalan işler — öncelik sırasıyla

1. **Kolay kazançlar (yeni veri gerekmez):** koridor bazlı tier list
   `/lol/tiers/{lane}` (5 sayfa), rank bazlı `/lol/tiers/{rank}` (~8), bölge
   leaderboard'ları `/lol/leaderboard/{region}` (15). Üçü de mevcut sorgularla
   çalışır; "top lane tier list", "euw leaderboard" ayrı arama hacimleri.
2. **Sayfa tipine özel schema:** şampiyon sayfasına FAQPage (SERP akordeonu),
   counters/leaderboard'a ItemList, profile ProfilePage. Cevaplar zaten
   sayfadaki veriden üretilebilir.
3. **Dinamik profil OG kartı** — rank + LP + top şampiyonlar. Şampiyon kartının
   altyapısı hazır; profil paylaşan her oyuncu organik reklam olur.
4. **Trend sayfaları** `/lol/champions/{c}/trends` — patch kovaları zaten
   agregatta; çoklu patch okuyan bir alan + çizgi grafik. Yeni veri gerekmez.
5. **Jungle rotaları** `/jungle-paths` — `jgr.<rota>` sayaçları birikiyor,
   GraphQL alanı + mini harita çizimi gerek.
6. **Sinerjiler** `/synergies` — takım-içi ikili sayacı (matchup'ın ayna hali);
   agg bayrağı sıfırlamasıyla geriye dönük sayılır.
7. **ARAM kararı** — mod sayfaları op.gg'de 7 mod × 173 şampiyon. Bizde queue
   450 hiç toplanmıyor; açmak Riot bütçesi + disk demek. **Karar senin.**
8. **Naver Search Advisor + Yandex Webmaster kaydı** — meta keywords'ün karşılığı
   ancak site kayıtlıysa alınır.
9. **Ahrefs/benzeri site denetimi** — op.gg'de doğrulama metası var, sürekli
   teknik denetim yaptıklarının işareti.

## 4. Kopyalamadığımız şey (bilinçli)

- **op.gg'nin TR sayfasında İngilizce canonical** var (SSR locale çözümü
  cookie'ye bağlı olduğu için). Bu bir hata, kopyalanmamalı.
  ⚠️ 2026-08-05'e dek AYNI hata bizde de vardı (bu belge yanlışlıkla
  "bizde locale sayfaları kendi canonical'ını taşıyor" diyordu — kod dilsiz
  canonical üretiyordu). §2b/R1'de düzeltildi.
- **op.gg ana sayfasında H1 yok.** Bizde var ve olmalı: ana sayfa artık gerçek
  içerik taşıyan bir sayfa, sadece arama kutusu hub'ı değil (AdSense reddinin
  cevabı da buydu).
