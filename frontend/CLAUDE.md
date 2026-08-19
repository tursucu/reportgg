# reportgg frontend — Next.js rehberi

@AGENTS.md

`rgg-frontend` rolünün ana kaynağı. Metin/çeviri dosyaları
(`lib/i18n.ts`, `lib/locales/**`, `lib/seoStrings.ts`) `rgg-copywriter`'ın,
`lib/blog/**` `rgg-blogger`'ın — onlara dokunma.

## Kod düzeni

```
frontend/src/
  app/                      **SSR kuralı (2026-07-08, kullanıcı kararı): admin
                            HARİÇ her sayfa sunucu-öncelikli.** Desen: page.tsx
                            sunucu bileşeni (serverGql.serverOp ile default
                            filtrelerle ilk yükü çeker + generateMetadata/
                            metadata) → XxxClient.tsx'e `initial` prop'u geçer;
                            istemci ilk fetch'i atlar (first-ref), filtre/sekme
                            değişimleri op() proxy'sinden. Sunucu fetch'i
                            başarısızsa initial=null → istemci telafi eder.
                            Rotalar (2026-07-11 /lol oyun-alanadına taşındı,
                            op.gg deseni; eskiler next.config redirects ile
                            308): / (statik hero), lol/[region]/[slug]
                            (profil — "summoners" kelimesi YOK, bölge slug'ları
                            euw/lan/sea...), lol/champions (+[name] ve
                            counters/runes/items/skills facet'leri), lol/tiers,
                            lol/leaderboard, admin (İSTİSNA: tamamen client,
                            token'lı). Locale öneki başa gelir:
                            /ko/lol/champions/Ahri. YENİ EKRAN AÇARKEN BU
                            DESENİ UYGULA.
  components/profile/       ProfileClient.tsx (profil etkileşimi; load-more
                            hover'da prefetchNext ile önden indirir)
  components/               Nav, MatchCard (objektifler+karşılaştırma barları),
                            EmptyState, AnalyticsBeacon (fetch keepalive; sendBeacon
                            JSON preflight yüzünden KULLANILMAZ)
  lib/                      graphql.ts (op(): tek istemci sorgu yolu; gql()
                            yalnız admin sayfası kullanıyor), gqlOps.server.ts
                            (TÜM sorgu gövdeleri yalnız burada — istemci /api/gql'e
                            op adı gönderir; network'te/bundle'da sorgu metni yok),
                            serverGql.ts (sunucu bileşenlerinin serverOp() fetch'i),
                            i18n.ts (EN/TR, prototipten verbatim), prefs.tsx
                            (tema+dil), tooltip.tsx, champstats.ts (tip+puanlama;
                            sorguları registry'ye taşındı), ddragon.ts
                            (DD_PATCH=16.13.1), regions.ts. Prod'da DEV_TOOLS=off:
                            introspection + her iki playground kapanır
                            (2026-07-09; dev'de default açık).
  app/api/gql/route.ts      GraphQL proxy (op kayıt defterinden gövde ekler;
                            GRAPHQL_INTERNAL_URL env, default :8080)
```

## Frontend durumu

Home + profil ekranı Riftline'a sadık ve gerçek veriyle çalışıyor (maç kartları,
scoreboard, objektifler, tooltip'ler, EN/TR, light/dark). Profil v2 `player`
sorgusunda: subject metrikleri (kp/cspm/csDiff10/mvpScore tipli, cspm kullanılıyor),
sunucu taraflı sayfalama (10 göster + 10 tampon önden getir → load-more kartındaki
W/L önizleme noktaları korunur), kuyruk filtresi sunucudan (queueId), This Week
kartı (günlük CS/dk barları + 4 istatistik, önceki 7 güne delta). Test oyuncusu:
`Hide on bush#KR1` (kr). Preview: `.claude/launch.json` → "frontend".

**Overview sidebar** (`components/profile/InsightCards.tsx`, yeni handoff'tan):
LP sparkline (son 50 dereceli maç; tier bantları + kesikli kademe çizgileri +
tier-gradyan çizgi + maç başına hover tooltip; veri `subject.lp` atıflarından —
atfedilemeyen maç nokta üretmez) + 120 gün GitHub-tarzı aktivite heatmap'i
(renk=günün winrate'i, alfa=maç sayısı; `player.activity`). Skorbordda "Lv N"
yerine mini-crest + tier adı, hover "Emerald II · 58 LP" (`matchRanks`, expand'de
çekilir); kill/gold barları iki takım tablosunun ORTASINDA; hasar hücresinde
alınan hasar için soluk tonlu ikinci ince bar.

**Maç kartı (kapalı satır):** şampiyon portresinde rol rozeti (LANE_PATHS,
ddragon.ts), 2×2 spell+rün kolonu (spellIcon/keystoneIcon/runeStyleIcon,
tooltip'li), sonucun yanında ±LP rozeti. **Profil başlığı:** bölge satırında
"Sıralama N · ilk %X · Son güncelleme Y önce" (ladderRank + updatedAt).

**LP Gains sekmesi** (`components/profile/LpGainsTab.tsx`): 7/14/30 gün pilleri,
4 stat kartı, tier bantlı ana LP grafiği (galibiyet noktaları tier renginde,
kayıplar pas, terfiler altın halkalı), güne göre net LP barları, veri-tabanlı
✦ LP içgörüleri. Veri yalnızca atfedilmiş maçlardan; azsa dürüst boş durum.

**Leaderboard** (`app/leaderboard/page.tsx`): bölge pilleri + top 100 tablosu;
isim çözülmüşler profile tıklanır, çözülmemişler maskeli puuid + tooltip.

**Champions/Tier List** (`/champions`, `/champions/[name]`, `/tiers`): championStats/
championDetail'e bağlı. Ortak kod `lib/champstats.ts` (skor: (wr-50)×2 +
log10(pick+1)×10; mutlak bantlar S≥13 A≥8 B≥4 C≥0; recent-champs localStorage
`reportgg-recent-champs`) + `components/champions/controls.tsx`. Rün/spell ikon
haritaları `ddragon.ts`'te; ayrıca `loadRuneTrees` (runesReforged.json, tam ağaç)
ve `loadChampionMeta` (champion.json: unvan+zorluk) locale-cache'li fetch'ler,
`tooltip.tsx`'te `getItemData` (item.json adı/açıklaması). Default tier "ALL".
**2026-07-08 _last revizyonu:** index'te Weak against kolonu (counters, native
title tooltip "%X WR vs Y") + arama fokusunda recent çipleri + gerçek "Son
güncelleme" (updatedAt→timeAgo). Detay sayfası build workbench olarak yeniden
yazıldı (`ChampionDetailClient.tsx`): header skill kareleri (statik P/Q/W/E/R) +
4 stat + veri-tabanlı intro/✦ tips (i18n `tpl()` şablonları), filtre barı
sekmelerin hemen üstünde (lane segmented + Region/Rank/Patch), Build/Counters
sekmeleri, workbench (Builds: sol ray önerilen buildler [bMostPop/bHighWr/bAlt/
bOffMeta etiketleri] + top players + matchup-specific [seçim = banner]; orta
rün ağaçları [seçili = satırın en oynananı, keystone ksSel'den]; sağ ray
spells + core/full items + situational [detay: item.json adı/plaintext]);
Runes görünümü: keystone opsiyonları + rün-başına WR/PR/maç; copy build
(panoya metin, 1.8s ✓); koç "neden bu build" + maç özeti kartı; prose bölümü;
Counters sekmesi (2 genel kart + barlı listeler); related champions (aynı
rolün skor lideri 4'lüsü + DD unvan/zorluk noktası). **2026-07-09 timeline
eki:** ability order matrisi (rün ağaçlarının altında; seviye başına kazanan
slot + "Max: Q → W → E", timelineGames≥5'te görünür), Items rayında gerçek
"Time target" süreleri (Starter <90sn alımları oyun-başına adetle, Early =
300-1600 altın arası ara eşyalar [fiyat item.json'dan], Core = seçili üçlünün
en geç ilk-alım ortalaması), build listesi `buildOrders` (alım sıralı)
tercihli — boşsa final-slot `builds`'e düşer; prose'a max-order cümlesi.
"Personal record" kartı kullanıcı kimliği olmadığından maç özetiyle
değiştirildi. **op.gg filtre paritesi (2026-07-09):** tier dropdown'ı tam
liste (All + Challenger..Iron + "+"'lı kümeler); lane `?lane=` URL parametresi
(SSR'da searchParams'tan okunur, istemcide history.replaceState — RSC turu
yok); payı %5/10-maç altı roller segmentte gizli ama URL'den açılır +
`lowSampleNote` bandosu (<50 maç); workbench altında "4./5./6. eşya
seçenekleri" kartı (`itemSlots`). "vs. Karşıt" build varyantı hâlâ backlog
(madde 9 — kardinalite tasarımı ister).

**SEO altyapısı (2026-07-11 op.gg desenine büyütüldü):** facet alt sayfaları
`/champions/[name]/{counters,runes,items,skills}` — aynı ChampionDetailClient
`initialTab/initialView/facetPath` prop'larıyla ilgili görünümde açılır,
metadata facet'e özel (`facet.tsx` fabrikası + `detail.ts` ortak fetch cache'i).
Sitemap: `/sitemap.xml` gerçek sitemapindex (route handler — Next'in
generateSitemaps'i index üretemez) → `/sitemap/{champions,champions-counters,
champions-items,champions-runes,champions-skills,common,summoners}.xml` +
bölge başına `/sitemap/summoners/<platform>.xml` (top-500 çözülmüş profil,
leaderboard resolver limiti 500'e çıkarıldı; saatlik revalidate).
`app/robots.ts`: Googlebot/Bingbot'a `/*?*` engeli (?lane= kopyaları —
kanonik yüzey facet URL'leri), /admin + /api herkese engelli,
Mediapartners-Google serbest. op.gg'de olup bizde OLMAYAN sitemap kategorileri
(synergies/trends/jungle-paths/skins/modes/champion-leaderboards) veri/UI
gelince eklenir — jungle rota verisi (jgr) zaten birikiyor. `lib/site.ts` SITE_URL
(NEXT_PUBLIC_SITE_URL, default https://report.gg) — layout `metadataBase` +
WebSite JSON-LD; şampiyon detayında dinamik title/description (gerçek patch +
WR + örneklem; fetchDetail cache'i paylaşır, ekstra sorgu yok) + canonical +
OG/twitter + BreadcrumbList JSON-LD; champions/tiers/leaderboard'da canonical.
**AdSense lansman notu:** pub id alınınca `public/ads.txt` + layout'a
`google-adsense-account` meta eklenecek (robots hazır).

**SEO denetim turu (2026-07-17 — kullanıcı: "vs aramalarında görünmüyoruz"):**
- **"X vs Y" matchup sayfaları AÇILDI:** `/lol/champions/[name]/vs/[opponent]`
  (page.tsx + VsClient.tsx) — hüküm banner'ı (≥51.5 avantajlı / ≤48.5 rakip /
  arası dengeli), rol kırılımı barları, iki şampiyonun yama özeti + derin
  linkler, "diğer eşleşmeler" pill'leri (iç link ağı). Veri championDetail.
  matchups'tan (fetchDetail cache paylaşımlı); örneklem yoksa notFound —
  ama Next 16 metadata'yı STREAM ettiğinden status 200 + gövdede noindex
  meta + 404 UI kalır (soft-404; sitemap zaten yalnız gerçek çiftleri
  listelediği için sorun değil). Patch başı incelik: hem sayfa hem envanter
  en yeni 3 patch'ten ilk dolu olana düşer (backend matchupPairs resolver +
  loadVs fallback; fetchDetail artık opsiyonel patch alır).
- **Sitemap:** `champions-vs.xml` (matchupPairs GraphQL: min 50 maç, şampiyon
  başına ilk 20 rakip; çift yönlü — dev DB'de 2.772 URL). Backend:
  `aggregate.TopMatchupPairs` (tek koleksiyon taraması, WorstMatchups deseni),
  resolver 1 saat memoize. SEO şablonları `seoStrings.ts` vs_t/vs_d (14 dil),
  UI metinleri i18n vs* anahtarları (en+tr).
- **Semantik başlıklar:** sitede HİÇ h1/h2 yoktu (denetim araçlarının ana
  şikâyeti). Ana başlıklar h1 oldu (görsel birebir: .serif zaten 600, sadece
  margin:0 eklendi): home hero, champions index, şampiyon detay (displayName),
  tiers, leaderboard, profil (gameName), vs sayfası. VsClient'ta section h2'leri
  var; workbench'in SECTION_LABEL div'leri riskli olduğundan h2'ye çevrilmedi.
- **hreflang genişletildi:** yalnız ana sayfadaydı → şampiyon detay + 4 facet +
  vs + champions/tiers/leaderboard index'lerine `hreflangAlternates(path)`
  (lib/locales.ts; x-default + 14 dil). Next çıktısında attribute "hrefLang"
  görünür — HTML case-insensitive, geçerli.
- **JSON-LD düzeltmesi:** breadcrumb'lar eski `/champions` URL'lerini
  gösteriyordu (308'e düşüyordu) → `/lol/champions`.
- **Bağlam (kullanıcıya anlatıldı):** site 6 günlük; GSC domain property +
  sitemap gönderimi hâlâ kullanıcıda (BEKLEYENLER #2) — indekslenmeden
  sıralama olmaz; "vs" sorguları artık hedeflenebilir yüzeye sahip.

**Admin konsolu** (`/admin`, Riftline Console): token login (localStorage `rlc_token`),
5 bölüm (Overview/Crawler/Errors/Ads/Players), 10sn polling, offline banner, hata
rozeti, lastMeta expand + grubu-JSON-kopyala. `lib/adminApi.ts` (:8081 + X-Admin-Token).
Nav ve AnalyticsBeacon `/admin`'de devre dışı. Console token'ları globals.css'te `--rlc-*`.

## cdn.report.gg — varlık CDN'i + maliyeti (2026-08-02, CANLIDA)

**Görseller artık kendi alan adımızdan:** `app/dd/[...path]/route.ts` →
`ddragon.leagueoflegends.com/cdn/<yol>`. Şampiyon/eşya/rün/splash ikonları ve
item.json `https://cdn.report.gg/<yama>/img/...` üzerinden gider; üçüncü taraf
DNS+TLS el sıkışması yok, önbellek başlıkları bizde (yama klasörlü yollar
`immutable, max-age=1y`, yamasız `img/` yolları 7 gün).
- **Host yönlendirmesi:** Cloudflare A kaydı (proxied) → sunucudaki Caddy
  `cdn.report.gg { reverse_proxy localhost:3000 }` → `proxy.ts`'in İLK bloğu
  (`host.startsWith("cdn.")`) yolu `/dd` ağacına rewrite eder. Kullanıcıya
  dosya yolu görünmez, nesne deposu gibi davranır.
- **⚠️ proxy matcher tuzağı:** ana matcher `.png/.jpg` ile biten yolları
  DIŞLIYOR — CDN istekleri proxy'ye hiç girmiyordu (hepsi 404 HTML).
  `config.matcher`'daki ikinci giriş (`has: [{type:"header",key:"host",
  value:"cdn\\..*"}]`) bunu çözer. Matcher'a dokunursan bu satırı koru.
- **Hata gövdeleri XML** (S3/CloudFront tarzı `<Error><Code>`): kök ve boş
  yol → `NoSuchKey` 404 (catch-all boş segmenti eşleştirmediğinden kökü
  proxy karşılar), desen dışı yol → `AccessDenied` 403, DDragon 403/404 →
  `NoSuchKey` 404 (CloudFront eksik dosyada 403 döner), gerçek arıza → 502.
- **AÇIK RÖLE DEĞİL:** yalnız `(<yama>/)?(img|data)/...(png|jpg|json)` deseni
  geçer; `..`, farklı uzantı ve rastgele yol reddedilir (canlıda testlendi).
- **İki ek varlık sınıfı (2026-08-02, kullanıcı bulgusu "bazı resimler hâlâ
  CDN'den gelmiyor"):**
  - `/cdragon/...` → **Community Dragon aynası** (rank mini-crest'leri
    DDragon'da YOK; `miniCrest` doğrudan raw.communitydragon.org'a gidiyordu =
    her skorbord satırında üçüncü taraf DNS+TLS). Ayrı allowlist
    (`png|jpg|svg|webp`), aynı XML hata sözleşmesi.
  - `/ranks/*`, `/classic/*` → **kendi depo varlıklarımız** (public/ altında,
    ~10MB). CDN host'unda `/dd` ağacına rewrite EDİLMEZ, proxy geçirir
    (`LOCAL_CDN_PREFIXES`); başlıkları `next.config.ts` headers()'ta
    immutable (öncesi: Next default 4 saat → edge 4 saatte bir origin'e
    dönüyordu). URL'leri `ddragon.ts`'teki `staticAsset()`/`STATIC_BASE`
    üretir — CDN yokken göreli, varken cdn.report.gg.
- **Hidrasyon notu:** taban `NEXT_PUBLIC_CDN_URL` build-arg'ı (deploy-manual.sh
  `CDN_URL=https://cdn.report.gg`); env yoksa GÖRELİ `/dd` kullanılır — her iki
  halde sunucu ve istemci AYNI src'yi üretir. Veri (JSON) fetch'lerinde
  `DD_DATA()` env yokken sunucuda doğrudan Riot CDN'ine gider (göreli yol
  sunucuda çözülemez).
- **Kalıcılık:** origin tarafında Next fetch önbelleği; varlık başına BİR kez
  Riot'tan çekilir, sonrası Cloudflare edge (ölçüldü: 2. istek `cf-cache-status:
  HIT`). Diske kalıcı ayna (volume) gerekmedi.
- **Canlı doğrulama (2026-08-02):** champions/Ahri HTML'inde 56, profil
  sayfasında 222 `cdn.report.gg` referansı; `/dd/` ve `ddragon.leagueoflegends
  .com` sıfır. Örnek varlıklar 200 (champion png, item png, perk png,
  item.json 715KB). Sayfa süreleri: ana 0.48s, champions 1.02s, Ahri 0.71s,
  leaderboard 0.42s.

**Cloudflare maliyet araştırması (kullanıcı sorusu):** ihtiyacımız olan şey
ÜCRETSİZ. Free plan'da kendi origin'imizden servis edilen statik varlıkların
cache-hit trafiği ölçülmüyor (GB başı ücret yok). **Cloudflare Images ücretli**
($5/100k saklama + $1/100k teslim) — gerekmiyor, dönüştürme istemiyoruz.
**R2** (10GB ücretsiz, $0 egress) da gerekmiyor: sunucuda yer var, ek servis
bağlamaya değmez. Görsel maliyeti bugün $0.

## SEO: op.gg mimarisi analizi + uygulama (2026-08-05)

Kullanıcı op.gg'nin canlı SEO analizini belge olarak verdi; **bize uyarlanmış
hali `docs/seo-mimarisi.md`'de** (durum tablosu + kalan işler). Not: kaynak
belge report.gg'yi Valorant tarzı bir site sanmış — aynı dikeydeyiz, formül
uyarlanmıyor birebir uygulanıyor.

Bu turda giren dördü:
1. **Profil snippet'i canlı veriden** (op.gg'nin trafik bel kemiği): açıklama
   artık rank + LP + W/L + WR + en çok oynanan 3 şampiyon (maç/WR/KDA).
   Öncesi her oyuncuda AYNI statik cümleydi. Sezon karnesi `fetchCareer`
   (React cache, aynı render'da tek çağrı). Profile canonical da eklendi.
2. **Koridor sayfaları** `/lol/champions/{c}/build/{lane}`: `?lane=` sorgu
   parametresiydi ve robots.txt Googlebot'a `/*?*` kapattığı için bu yüzey
   arama motoruna **tamamen görünmezdi**. Rol payı %5 / 200 maç altı koridorlar
   `noindex` + sitemap dışı (ince sayfa üretmiyoruz) — `champions-lanes.xml`.
3. **`lastmod` geri geldi, uydurma DEĞİL**: `champion_stats.updatedAt`'ten,
   güne yuvarlanmış. 2026-07-20'de "her istekte şimdi" damgası olduğu için
   kaldırılmıştı; artık veri fiilen değiştiğinde değişiyor.
4. **Meta keywords + kapanmış rakipler** (champion.gg, lolking, lolnexus,
   lolskill, probuilds): Google yok sayar, **Naver/Yandex okur** — op.gg'nin
   tutma sebebi bu. Marka adları yalnız keywords'te, sayfa metninde GEÇMEZ.

## SERP snippet turu — başlıklar dile bağlandı (2026-08-05)

**Kullanıcı bulgusu (op.gg ile karşılaştırmalı ekran görüntüsü):** bizim
snippet "report.gg — League of Legends Stats" + genel bir açıklama; op.gg'ninki
aranan terimleri hedefliyor ("The Best LoL Builds and Tier List. Search Riot
ID..."). İki ayrı kusur bulundu:
- **Ana sayfa yalnız İNGİLİZCE** sabit metadata taşıyordu → Türkçe aramada
  Google "bu sayfanın çevirisini yap" öneriyordu.
- **Index sayfaları (champions/tiers/leaderboard) yalnız TÜRKÇE** sabit başlık
  taşıyordu → İngilizce aramada Türkçe başlık çıkıyordu.

**Yapılan:** `seoStrings.ts`'e `home_*`, `champs_*`, `tiers_*`, `board_*`
eklendi (en+tr dolu, 12 dil EN'e düşer); dört sayfa da `generateMetadata` ile
istek dilinde head üretiyor. Başlıklar marka duyurusu yerine terim hedefliyor
("LoL Stats, Builds & Tier List — Search any Riot ID").
- **Başlıklar CANLI sayı taşıyor** (`lib/seoFacts.ts`): yama numarası, işlenen
  maç sayısı ve şampiyon sayısı şablonlara girer — "LoL Tier List" ile
  "LoL 16.15 Tier List — 2.4M ranked games" arama sonucunda aynı şey değil
  (tazelik + örneklem, tıklamayı belirleyen iki sinyal). Maliyeti ~0: sorgu
  sayfa gövdesiyle ORTAK (React `cache()` + Next fetch önbelleği + backend
  5dk memoize). Veri gelmezse `fillSeo` placeholder'ları temizler, head'de
  asla ham `{patch}` görünmez. Sayılar locale'e göre biçimlenir (4,615 / 4.615).
- **Sitelinks searchbox:** WebSite JSON-LD'ye `potentialAction/SearchAction`
  + `alternateName` eklendi; hedef yeni `/search?q=` sayfası (SSR, şampiyon +
  sihirdar sonuçları, noindex — arama sonucu sayfaları indekslenmemeli).
  Kutunun çıkması Google'ın kararı, biz koşulu sağlıyoruz.

**⚠️ Fontlar artık DEPODA (aynı turda zorunlu oldu):** `next/font/google`
build zamanında `fonts.gstatic.com`'a gidiyordu; o adres erişilemez olunca
`.next` önbelleği silinmiş bir ortamda **sıfırdan build hiç yapılamadı**.
`src/app/fonts/*.woff2` (@fontsource, Google'ın yayınladığı aynı sürümler) +
`next/font/local`. Build ağdan bağımsız; çalışma zamanında da üçüncü taraf
font isteği yok. Doğrulama: sayfada `fonts.gstatic.com` 0 referans, 8 yerel
woff2.

## Ana sayfa yeniden kuruldu — AdSense "düşük değerli içerik" cevabı (2026-08-02)

**Sorun:** ana sayfa hero + arama kutusu + üç tanıtım kartıydı ve arama kutusu
İSTEMCİDE çiziliyordu → HTML'de neredeyse hiç içerik yoktu. AdSense incelemesi
bunu "düşük değerli içerik" diye reddetti; denetçi de ziyaretçi de siteyi
anlatmayan bir kabuk görüyordu.

**Şimdi `app/page.tsx` SUNUCU bileşeni** (tek istemci parçası
`components/home/HomeSearch.tsx`). Ölçüm: HTML'de **~1020 görünür kelime**,
1 h1 + 6 h2 + 13 h3, FAQPage JSON-LD, 14 iç link. Bölümler:
1. **Bu yamada öne çıkanlar** — championStats(ALL/GLOBAL) skoruna göre ilk 6
   (rol payı %5 ve 200 maç altı elenir), gerçek patch + toplam maç sayısı.
2. **Koridor koridor en iyi seçim** — rol başına lider, `?lane=` derin linkli.
3. **Ladder'ın tepesi** — leaderboard(euw1, 5), profillere link.
4. **Yöntem metni** — 4 kart, ELLE YAZILMIŞ özgün metin (skor v2 fazları, DNA
   eksenleri, LP atfı, timeline'dan build üretimi) + /lol/dna linki.
5. **Blogdan** — son 3 yazı (kapak görselli).
6. **SSS** — 6 gerçek soru/cevap + FAQPage yapılandırılmış verisi.

`revalidate = 300`; üç veri kaynağı Promise.all ile paralel, biri düşerse o
bölüm çizilmez (sayfa ayakta kalır). SSR süresi lokalde 0.17s.
**Not:** AdSense onayı tek sayfayla garanti değil — blog hacmi ve şampiyon
sayfalarındaki özgün metin de tartılıyor.

## Profil → Şampiyonlar sekmesi: havuz görünümü (2026-08-02)

**Sorun (kullanıcı bildirimi, mobalytics champion-pool referansıyla):**
`player_champion_stats` anahtarı `puuid|queue|sezon|champ|ROL` olduğundan aynı
şampiyon her rol için AYRI satır dönüyordu. Gerçek veride ölçüldü (Assaj#EUW,
25 satır / 20 şampiyon): Seraphine 3 satır (2+2+1 maç), Elise'in 6 maçlık
UTILITY satırı 105 maçlık JUNGLE satırının yanında eşit ağırlıkta, 3 maçlık
off-role satırlarda csDiff10 -26 gibi anlamsız uçlar.

**Çözüm:** havuz artık ŞAMPİYON bazlı.
- Varsayılan (Tüm koridorlar): şampiyon başına tek satır, roller birleşik.
  Ortalamalar maç sayısıyla AĞIRLIKLI (`wmean`/`wmeanOpt`) — basit ortalama 6
  maçlık satırı 105 maçlıkla eşitlerdi. Null taşıyan alanlar (laning/skor)
  yalnız dolu satırlar üzerinden ağırlıklandırılır. KDA ham toplamlardan
  yeniden hesaplanır (oran ortalaması alınmaz).
- Üstte **koridor şeridi**: her lane için maç/WR/pay, aynı zamanda filtre.
  Tek koridor oynayanda çizilmez. Kuyruk değişince seçili koridor boş kalırsa
  otomatik "Tümü"ne düşer (`activeLane`).
- Satırda çok-rol ipucu ("Jungle 57 · Support 6"), kart açılınca **koridor
  kırılımı** kartçıkları (rol başına maç/WR/KDA/CS-dk) + mevcut koridor
  rakipleri tablosu.
- Bir lane seçiliyken satırlar o koridorun HAM satırları — sayılar karışmaz.

Not: mobalytics'in kendi sayfası Cloudflare 403 verdiği için doğrudan
incelenemedi; tasarım kendi verimizdeki kırılmadan türetildi.

## Çerez onayı + Çerez Politikası (2026-08-02, kullanıcı isteği)

Alt banner (`components/CookieConsent.tsx`) ilk ziyarette çıkar: **Tümünü
kabul / Yalnızca gerekli / Ayarlar** (kategori anahtarları: zorunlu [kilitli],
analitik, reklam). Karar `lib/consent.ts`'te (localStorage `rl-consent`,
`{v,analytics,ads,ts}`), `useSyncExternalStore` ile okunur — sunucu anlık
görüntüsü boş olduğundan banner SSR'da hiç çizilmez (zıplama/hidrasyon
uyuşmazlığı yok).
- **Google Consent Mode v2:** `consentBootScript` layout'ta GA/AdSense'ten
  ÖNCE çalışır, dört sinyali (`ad_storage`, `ad_user_data`,
  `ad_personalization`, `analytics_storage`) `denied` yapar ve saklı kararı
  anında uygular. Kabul edilince `consent update`. Reddedilse bile AdSense
  kişiselleştirilmemiş reklam gösterir — gelir tamamen kesilmez.
- **Kendi beacon'ımız da onaya bağlı:** `AnalyticsBeacon` analitik onayı yoksa
  hiç istek atmaz (birinci-taraf da olsa zorunlu olmayan depolama: `rl-sid`).
  Sonuç: onay vermeyen ziyaretçi canlı ziyaretçi sayacına düşmez — kasıtlı.
- **⚠️ Düzeltilen hata (aynı gün):** yeniden-açma bir SAYAÇTI ve `save()`
  sıfırlamıyordu — footer'dan paneli bir kez açan kullanıcıda banner kabul
  edilse bile kapanmıyordu ("kabul etsen de açık kalıyor"). Artık bayrak,
  karar verilince düşüyor. Aynı turda: panel footer'dan açıldığında ayrıntılar
  doğrudan açık gelir ve anahtarlar KAYITLI karardan başlar (karar yoksa
  KAPALI — önceden işaretli kutu geçerli onay sayılmaz).
- **Renk:** bant sayfayla aynı krem yüzeydeydi, fark edilmiyordu. Kendi
  token seti var (`--ck-*`, globals.css): açık temada koyu sıcak kahve
  (#262019), koyu temada yükseltilmiş yüzey (#302820), üstte terracotta
  şerit. Link koyu zeminde #E09B7F (accent okunmuyor).
- **Sürüm alanı (`v`)**: yeni bir çerez kategorisi eklenirse VERSION artırılır,
  onay yeniden sorulur (eski karar yeni kategoriyi kapsamış sayılmaz).
- **`/cookies` sayfası**: rakiplerden farkı GERÇEK çerezlerin ad ad tablosu
  (ad/sağlayıcı/amaç/ömür) — `rl-lang`, `rl-theme`, `__cf_bm`, `_ga`,
  `rl-sid`, `__gads`… Footer'da "Cookie Policy" linki + `CookieSettingsLink`
  ("çerez ayarları": kararı SİLMEDEN banner'ı yeniden açar — onayın geri
  alınabilir olması yasal gereklilik). Sitemap common'a eklendi.

## ⚠️ Fiddlesticks: Riot ↔ DDragon isim uyuşmazlığı (2026-08-02)

Riot'un Match-V5 `championName` alanı **FiddleSticks**, Data Dragon id'si
**Fiddlesticks**. 16.15.1'de 173 şampiyonun tamamı karşılaştırıldı — **tek
fark bu**. Agregat anahtarları maç verisinden geldiği için depoda Riot yazımı
var; DDragon yazımı ise ikon dosya adı + sayfa URL'i demek. Sonuç: şampiyon
sayfası boş, ikonlar kırık (kullanıcı bildirimi).

Çözüm depoyu yeniden anahtarlamak DEĞİL (`champion_stats._id` bileşik dize;
dört koleksiyonda _id yeniden yazımı gerekirdi) — **sınır katmanında çeviri**
(`graph/resolver.go`: `riotChampion` / `ddChampion`): gelen argüman
DDragon→Riot, giden ad Riot→DDragon. Frontend tuhaf yazımı HİÇ görmez.
Uygulandığı yerler: championDetail/playerChampionBuild/championLeaderboard/
playerChampionMatchups argümanları; toChampionStat, toMatchupStat,
matchupPairs, participant `championName`, player championStats/matchups
çıktıları. **Yeni bir şampiyon adı çıktığında bu iki haritayı kontrol et.**

## Anlık arama + 404 sayfası (2026-08-02, kullanıcı isteği)

**Sunucu-taraflı oyuncu araması:** `players.nameLc` (küçük harfli gameName) +
kısmi indeks `player_search` {nameLc, region, tagLine}. Sorgu REGEX DEĞİL
**aralık** (`nameLc ≥ q`, `< q+￿`) — harf-duyarsız regex indeks kullanamaz,
aralık kullanır (explain: 1 doc, 0ms). Aday tavanı 200, sıralama Go tarafında
(`searchScore`: tam eşleşme ≫ solo-queue derecesi ≫ hesap seviyesi — "hide"
araması Grandmaster "Hide on bush"u öne alır). GraphQL `searchPlayers(query,
region, limit)` → `PlayerSuggestion`. **Riot'a istek YOK** (tuş başına çağrı
bütçeyi yakardı); bilinmeyen oyuncu için Ad#Tag ile profil sayfasına gidilir,
kimlik orada çözülür.
- **nameLc backfill:** `MigrateSearchNames` (migrations işareti
  `search-namelc-v1`), main.go'da arka planda. Mongo `$toLower` pipeline'ı
  KULLANILMAZ — yalnız ASCII için tanımlı, Go'nun `strings.ToLower`'ıyla
  ayrışırdı (Kiril/Türkçe adlar iki yazımda kalır). Yazma yolları:
  UpsertPlayer, UpsertPlayerIdentity; `ClearStaleNames` alanı `$unset`'ler.
- **Frontend:** mantık `lib/useSmartSearch.ts` (şampiyonlar İSTEMCİDE DDragon
  champion.json'dan, sihirdarlar sunucudan 180ms debounce + sıra numarasıyla —
  geç dönen eski yanıt yenisini ezmez). Sunum `components/SmartSearch.tsx`
  (`variant: hero | nav`) + paylaşılan `SuggestionList`. Üç yüzey aynı
  mantığı kullanır: **404 sayfası**, **nav kutusu** (eskiden yalnız şampiyon
  öneriyordu), **ana sayfa hero'su** (yazarken sonuç, boşken geçmiş/favoriler).
  Klavye: ↑/↓ + Enter; seçili satır sorguya bağlı türetilir (efektle
  sıfırlama = zincirleme render, React derleyici lint'i yakalıyor).
- **Bölge seçici artık nav'da da var + KALICI** (kullanıcı: "nav kısmında
  regionlar eksik"): `history.ts` `regionStore` (localStorage `rl-region`),
  `useSyncExternalStore` ile okunur — sunucu anlık görüntüsü sabit "euw"
  olduğundan hidrasyon uyuşmazlığı yok, efektle setState yapılmaz. Ana sayfa
  ve nav AYNI seçimi paylaşır (yol haritası A5'teki "nav euw-sabit" kapandı).
- **"Sihirdar bulunamadı" ölü uç değil** (`components/profile/
  SummonerNotFound.tsx`): en sık hata YANLIŞ TAG ve doğru hesap zaten
  veritabanımızda (Assaj#EUWs → Assaj#EUW). Aranan AD searchPlayers'a
  verilir → "bunu mu demek istedin" listesi + tam arama kutusu. Boş dönerse
  ad sondan 2 harf kısaltılıp bir kez daha denenir (adın kendisindeki harf
  hatasını yakalar: "Hide on bushh" → "Hide on bus" → bulundu).
- **404 (`app/not-found.tsx`):** h1 + açıklama + ortada arama kutusu +
  ana sayfa/şampiyonlar/tier kısayolları, noindex, 14 dilde (`nf*` anahtarları
  en+tr; diğerleri EN'e düşer). Eşleşmeyen rotalarda VE `notFound()` çağıran
  sayfalarda çizilir.
- **Yumuşak-404 düzeltmesi:** olmayan şampiyon URL'i ("Zzzzzz") 200 +
  `index, follow` + "Zzzzzz Build, Runes & Counters" başlığıyla dönüyordu
  (Next 16 metadata'yı STREAM ettiğinden sayfadaki `redirect()` head'i
  değiştiremiyor). generateMetadata artık kanonik id çözülmezse noindex +
  "404 · report.gg" döner. Aynı desen vs sayfalarında zaten uygulanıyordu.

