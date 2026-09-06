# reportgg — oturum günlüğü

Tarihsel kayıt. Güncel kurallar CLAUDE.md dosyalarında; burası
"neden böyle yapılmış" sorusunun cevabı. Her bağlama yüklenmez.

## Oturum durumu (2026-08-02, 2. tur — 4 kullanıcı isteği; CANLIDA DEĞİL)

Bu dört iş DNA deploy'undan SONRA yapıldı, henüz deploy edilmedi:

1. **kontrol.report.gg analitiğe düşmüyor** (commit 91b921f): host rewrite'ı
   içeride kaldığından tarayıcı yolu "/" görünüyordu → `pathname.startsWith
   ("/admin")` guard'ları HİÇ tutmuyordu; konsol ziyaretleri canlı ziyaretçi
   sayılıyor, GA4'e page_view gidiyor, üstelik AdSense + public nav yükleniyordu.
   proxy artık `x-admin-host` basıyor, layout bileşenleri hiç render etmiyor.
   **Ders: kontrol/member host'larında istemci-taraflı pathname guard'ı
   çalışmaz — sunucu başlığı kullan.**
2. **Rol payı eşiği** (commit 7e91dbc): "Thresh'i topta oynayan birkaç kişi
   analizlere giriyor". Mutlak eşik (games≥10) bunu ELEYEMİYOR — 16.13
   ölçümünde 844 satırın 330'u %5 payın altında ama yüzlerce maçlı (Sylas
   BOTTOM %1.6 → 363 maç). `champstats.MIN_ROLE_SHARE` (=%5) tek kaynak;
   lane seçiliyken champions index + tier listesinde uygulanır, arama yolu
   eşiksiz kalır. Min maçı büyütmek işe yaramaz (10→20 aynı 345 satır).
3. **Blog CMS** (commit 2ae6cc1): `internal/blog` (blog_posts; slug=_id,
   taslak/yayın, NormalizeSlug testli) + GraphQL (kamu: blogPosts/blogPost;
   admin: blogPosts + upsert/delete) + konsolda **Blog bölümü**
   (`admin/BlogSection.tsx` — blok editörü). Frontend `lib/blog/source.ts`
   panel yazılarını depodaki STATİK yazılarla birleştirir (aynı slug'da DB
   kazanır; DB boşken blog ayakta kalır). Yeni görsel bloklar: image,
   champions (DDragon splash şeridi), callout, stats, divider + yazı kapağı
   (liste kartı, detay, OG summary_large_image). `serverOp` artık opsiyonel
   revalidate alıyor (blog 60sn). **Tuzak düzeltildi:** upsert tam belge $set
   olduğundan opsiyonel alan atlanınca minutes/tags/cover/blocks sıfırlanıyordu
   — artık atlanan alan korunur.
5. **DDragon sürüm otomasyonu** (commit 5d329d4): yol haritası #0 kapandı —
   detay yukarıdaki maddede. Pin bir daha bayatlamaz.
4. **Maç kartı sekmeleri** (commit e1bd252): Skorbord | Buildler | Takım
   analizi. İkisi de mevcut maç payload'ından çizilir (ek sorgu yok).
   **Altın grafiği YAPILMADI** (yol haritası #7'nin diğer yarısı): ham
   timeline katla-ve-sil ile siliniyor, grafik on-demand yeniden fetch ister.
   **Sekmelerin tarayıcıdaki görsel doğrulaması yapılmadı** (ortamda tarayıcı
   otomasyonu yok) — veri sözleşmesi gerçek maçla doğrulandı, tıklama akışı
   gözle kontrol edilmeli.

## Oturum durumu (2026-08-02 — DNA faz 2 CANLIDA, 31 commit push'landı)

**Deploy 2026-08-02 11:48 (deploy-manual.sh, exit 0).** Canlı doğrulama:
`/lol/dna` 200 (title/h1/canonical/15 hreflang tam) + `/tr/lol/dna` 200 +
sitemap common'da; ana sayfa 1.3s, champions 1.8s, leaderboard 0.6s; load
1.55, disk %64, RAM 1.0G available. Sunucu `.env`'inde `DNA_BACKFILL=off` +
`WORKERS_PER_REGION=2` doğrulandı; backend log'u anahtarı teyit ediyor.
**Benchmark canlıda çalışıyor** (euw1 leaderboard profillerinde uçtan uca):
şu an global katman — `ALL/tüm roller n=1030`. Sayaçlar fold-time yolundan
akıyor (ölçüm: 5 dakikada 1080→1120 örneklem); tier|rol kovaları 100
örnekleme ulaştıkça zincir kendiliğinden daralır, ara durumda etiket dürüst.

**DNA faz 2 (A1) ✅ commit 11cdc00.** Radar artık
kıyaslı: `Fingerprint.benchmark{tier role games axes}` kesikli poligon +
lejant + odak önerisi olarak çiziliyor; `/lol/dna` tüm formülleri açıklıyor
(1 h1 + 7 h2 + canonical + 15 hreflang; kartın "nasıl hesaplanıyor?" linki).
Benchmark zinciri tier+rol → tier → global, etiket dürüst kalır.
- Sayaçlar `champion_stats`'ta `dna.*` (patch'siz, tier|rol başına 1 saat
  memoize). Fold-time yol `timeline.go`'da; `aggregate/dna.go` tek seferlik
  backfill'i eski maçların `derivedTl` (sv:2) bloklarından doldurur —
  agg_meta `dna_backfill` işareti, maç başına `dnab` claim'i.
- **Gerçek veriyle doğrulamada bulunan iki hata düzeltildi:** (1) backfill
  indeksi `_id` üzerine kısmi indeks kuruyordu → Mongo reddediyor, backfill
  HİÇ başlamıyordu (anahtar {tla,_id} yapıldı — `_id` tek başına anahtarken
  partialFilterExpression yasak, bir daha deneme); (2) ladder'ımızda olmayan
  oyuncuda benchmark erken null dönüyordu → global ortalamaya düşüyor.
- Ölçüm (dev DB, Challenger-only): benchmark 8/8 test oyuncusunda geldi;
  **odak satırı (≥8 puan açık) yalnız 1/8'inde tetikleniyor** — elit
  oyuncular kendi tier ortalamasına yakın olduğundan beklenen davranış, ama
  eşik gevşetilecekse (≥6) karar kullanıcının.
- Backfill lokalde indeks kurulumunu bekliyordu (926k maç, yük altında);
  canlıda ilk açılışta kendiliğinden koşar.

**Doğrulanan diğer durum (2026-08-02):** sunucu disk %64 (23G/38G), RAM
3.7G'nin 2.7'si kullanımda — D1 (AX52) hâlâ en büyük ops riski, yangın yok.
Canlı 28 Tem imajında; DNA faz 2 + blog sonrası her şey lokalde+GitHub'da.
**DD_PATCH 16.14.1 ama canlı DDragon 16.15.1** (A2 gecikmesi): şu an kaçan
gerçek şampiyon YOK, ama 16.15.1 champion.json'da 173→233 giriş var —
**60 tanesi `Jade_*` varyantı**; otomasyon yazılırken filtre şart, yoksa
champions index'i + sitemap 60 sahte şampiyonla şişer.

## Oturum durumu (2026-07-18 — SEO turu + Skor v2 + 15 bölge CANLIDA)

**2026-07-18 deploy'u (elle, `deploy-manual.sh` — repo kökünde, tekrar
kullanılabilir):** Skor v2 + SEO turu (vs sayfaları, h1/hreflang, Locke/16.14)
+ **crawler 15 platforma açıldı** (CRAWL_PLATFORMS yorumlandı = hepsi;
MIN_TIER=MASTER kaldı — CX23 tam kapsamı kaldırmaz, AX52'ye dek böyle;
WORKERS_PER_REGION=4). Canlı doğrulandı: h1=1, hreflang=15, Locke sayfa+
sitemap, champions-vs.xml 164 URL (veri büyüdükçe artar), "Ahri vs Syndra"
gerçek veriyle 200. Disk %33 (25G boş).
**Aynı gün yük olayı:** 13 yeni bölgenin keşif seli CX23'ü boğdu (load 13.8,
RAM 359MB boş, Mongo 2.5GB+%104). Ayar: WORKERS_PER_REGION=2 +
compose'da mongod'a `--wiredTigerCacheSizeGB 1.0` (kullanıcı elle çalıştırdı —
sınıflandırıcı prod'a yazan ssh'ı engelliyor, okuyana izin var). 10dk sonra:
load 5.6↓, Mongo %27 CPU, site 0.47s. Sunucudaki .env/compose artık repodan
FARKLI — sonraki deploy'da deploy-manual.sh'ın WORKERS_PER_REGION=4 satırını
2'ye çek (yapıldı sanma, kontrol et!). AX52'ye taşınana dek 15 bölge bu
tempoda kalır; tam güç dedicated işi.
**2. yük olayı (aynı gün, championStats 5.5s):** timeline backfiller
taraması suçluydu — tlq:false partial indeksi vardı ama canlıda hemen her
maç tlq:false olduğundan pencere içindeki TÜM dokümanlar (40-78KB) okunup
queueId'ye bakılıyordu (53sn getmore'lar). Çözüm: `tl_candidates` partial
indeksi (tlq:false + queueId $in [420,440] — mongo:7 partial'da $in
destekler; explain: 926k maçta 12 doc/9ms) + champions memoize 60s→5dk.
Deploy sonrası: load 13.8→1.8, soğuk championStats 5.5s→43ms, sayfa
dışarıdan stabil 1.5-2s (TR→Falkenstein SSR taban gecikmesi). Mongo'nun
periyodik %150 CPU patlamaları agregasyon backlog'u — kullanıcı yolunu
artık etkilemiyor, normal. DERS: deploy-manual.sh artık build'i İÇERİR
(build'siz koşulunca eski imajı gönderip "deploy ettim" sanılıyordu).
**3. tur (kullanıcı 4.5s gördü):** 5dk TTL dolduğu ANDA Mongo agregasyon
patlamasına denk gelen istek soğuk hesaplamayı bekliyordu. Çözüm:
memoized() artık STALE-WHILE-REVALIDATE (bayat değer anında döner,
tazeleme CAS-korumalı tek goroutine'de, 60s tavanlı bağımsız ctx) +
`Resolver.Warm()` açılışta ALL/EMERALD+×GLOBAL ısıtır (main.go'da
`go rsv.Warm()`). Doğrulama: TTL sınırını kapsayan 7.5dk ölçümde 10/10
istek 1.5-2.4s bandında, sıçrama yok. Taban 1.5-2s = TR→Falkenstein SSR +
~1MB HTML — daha iyisi edge cache/HTML diyet işi (backlog). NOT: memoized
fill imzası artık func(ctx) — yeni memoize eklerken istek ctx'ini DEĞİL
verilen ctx'i kullan. SSH izin kuralları
`~/github.com/tursucu/.claude/settings.local.json`'da (kullanıcı elle ekledi —
sınıflandırıcı ajanın kendi izin eklemesini engelliyor). GSC kurulumu +
sitemap gönderimi + "dizine ekle" istekleri kullanıcıda.

## Oturum durumu (2026-07-13 — SİTE CANLIDA; yeni oturuma devir)

**Disk bekçisi CANLIDA (2026-07-13, backlog Faz-0 ✅):** `internal/sysmon`
(Statfs + /proc/meminfo; Guard 30sn örnekler, DISK_GUARD_PCT=85 default,
hysteresis -5). Dolulukta YALNIZ arka plan toplu ingest durur (crawler
cycle'ları [ccfg.Paused], bölgesel cold/seed worker'ları ve tl backfill
[Service.backgroundHold]); kullanıcı akışları + interaktif kuyruk +
agregasyon + kompaksiyon + timeline katla-sil HİÇ durmaz (kullanıcı kararı).
Admin GraphQL `admin.systemStatus` (gqlgen generate temiz geçti: 40→41
fonksiyon) + kontrol Overview'da disk/RAM barları (%70 sarı, %85 kırmızı)
ve "⏸ ingest duraklatıldı" rozeti. Canlıda doğrulandı: disk %35, RAM %78
(CX23 4GB — büyük sunucu gerekçesi, izlemede). Sunucu durumu tek komut:
`ssh root@49.12.198.104 "df -h / && free -h"`.

**🚀 https://report.gg YAYINDA** (2026-07-11 canlıya alındı, uçtan uca doğrulanmış):
- **Sunucu:** Hetzner CX23, `root@49.12.198.104` — SSH anahtarı
  `~/.ssh/reportgg_deploy` (GitHub secret DEPLOY_SSH_KEY ile aynı). Eski
  kurulum tamamen silindi (disk %60→%17; internete açık eski Mongo portu
  kapatıldı). Stack: `/opt/reportgg/docker-compose.yml` (+`.env` — güçlü
  ADMIN_TOKEN burada) → zstd'li Mongo + Redis + backend + frontend, hepsi
  loopback'e yayın; dış kapı host'taki Caddy (`/etc/caddy/Caddyfile`:
  report.gg + www→apex 301 [525 olayı] + api + kontrol [/query→:8081]).
- **Cloudflare:** DNS proxied (report.gg/www/api/kontrol → 49.12.198.104),
  SSL modu Full, Bot Fight Mode kapalı önerildi. robots.txt'ye CF
  "Content Signals" yorum bloğu ekleniyor (zararsız).
- **Demo kapsam env'i:** CRAWL_PLATFORMS=euw1,na1 + CRAWL_MIN_TIER=MASTER +
  SEASON_START=off + DEV_TOOLS=off + WORKERS 2/2 + COMPACT_AFTER_DAYS=7.
  Canlıda crawler saatler içinde 22k oyuncu + 95k maç kuyruğuna ulaştı.
- **Elle deploy akışı (CI yeşillenene dek):** laptop'ta
  `docker buildx build --platform linux/amd64` (frontend'e build-arg:
  NEXT_PUBLIC_GA_ID=G-HG3WRNPNF1, NEXT_PUBLIC_SITE_URL=https://report.gg;
  imaj adları ghcr.io/tursucu/reportgg/{backend,frontend}:latest) →
  `docker save | gzip` → scp → sunucuda `docker load` + `compose up -d`.
- **Canlı olay düzeltmeleri (hepsi commit'li):** analytics beacon
  localhost'a atıyordu → `/api/events` aynı-origin proxy'si; kontrol
  host-rewrite (proxy.ts, backlog #6 ✅); bayat Riot ID kurtarması
  (refreshSummoner 404'te PlayerByRiotID puuid'inden by-puuid ile yeni
  isim çözer — leaderboard'daki isim-değiştirenler artık açılıyor);
  www 525 (Caddy bloğu yoktu).
- **AdSense CANLI:** ca-pub-5519008534028435 — public/ads.txt +
  AdSense.tsx (admin hariç) + layout meta. SIRADA: AdSense panelinden site
  incelemesine gönderme [kullanıcı] — op.gg notu: vanilla AdSense değil
  RevIQ header-bidding kullanıyor (8.3k satır ads.txt); 100k+/ay
  görüntülemede ortak ağa geçiş merdivenin sonraki basamağı.
- **GA4 canlı:** G-HG3WRNPNF1 imaja gömülü.

**Bu turda giren büyük özellikler (detaylar ilgili bölümlerde):** /lol
oyun-alanadı URL şeması + 308 redirect'ler; profillerde /lol/{region}/{ad-tag}
("summoners" kalktı); bölge slug'ları (euw/lan/sea — riot.Pretty()/
normalizeRegion); 14 dilli i18n + hreflang + seoStrings; facet sayfaları +
sitemap index; 15 bölge; marka favicon; yasal footer (© 2026, feragat
İngilizce sabit); Live Game sekmesi lansmanda gizli (ProfileClient'ta
yorumlu satır); prod sertleştirme (source map yok, removeConsole,
poweredByHeader off); leaderboard limiti 500.

**BEKLEYENLER (yeni oturum ilk işler):**
1. **GitHub Actions faturalaması [kullanıcıda]:** hata "payments have
   failed / spending limit" — kullanıcı ödeme yöntemi + harcama limiti
   ekleyecek. Çözülünce: boş commit → CI yeşil → `gh variable set
   DEPLOY_ENABLED --body true` → elle deploy biter. Secrets hazır:
   DEPLOY_SSH_KEY, DEPLOY_HOST, RIOT_API_KEY; vars: NEXT_PUBLIC_GA_ID,
   NEXT_PUBLIC_SITE_URL.
2. **Google Search Console [kullanıcıda]:** Domain property + TXT kaydı
   (Cloudflare'e) + sitemap.xml gönderimi; robots.txt GÖNDERİLMEZ
   (otomatik okunur). Bing Webmaster'a GSC'den içe aktarma.
3. AdSense incelemesine gönderme [kullanıcıda]; ads.txt canlıda doğrulandı.
4. Admin token'ı sohbete yapıştırıldı — istenirse rotasyon (sunucu .env +
   restart).
5. Laptop'taki dev ortamı DURUYOR (926k maçlık Mongo, CHALLENGER-only) —
   geliştirme oradan sürer; canlı veriyle karışmaz.

**Büyüme stratejisi (2026-07-12 konuşması):** SEO zaman çizelgesi dürüst
anlatıldı — İngilizce baş terimlerde op.gg'yi geçmek yıllar; kazanılacak
cepheler: zayıf rekabetli diller (TR/VI/TH/PL facet sayfaları), tazelik
(saatlik sitemap + gerçek patch title'ları), ürün viralliği (Recap kartları
backlog #13 + skor v2 #4). Topluluk dağıtımı (Reddit/Discord'da veri
hikâyeleri) SEO'dan önce gelir.

