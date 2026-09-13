# reportgg — Proje Rehberi

op.gg tarzı League of Legends istatistik platformu. Tasarım: **güncel handoff
`../design_handoff_reportgg_last/`** (README.md tam spec, report.gg.dc.html
pixel-perfect prototip, report.gg Console.dc.html admin; kullanıcı pixel-perfect
sadakat bekler). Sürüm zinciri: riftline → design_handoff_reportgg →
**_last (2026-07-08)**: şampiyonlar index'i (Weak against kolonu, arama
fokusunda recent-champions çipleri, canlı "Last updated") + şampiyon detayı
tamamen yenilendi (build workbench: Builds/Runes iç sekmeleri, 3 kolonlu yapı,
tam rün ağaçları + rün-başına istatistik, top players, matchup-specific,
situational items, copy build, prose bölümü, related champions). Yeni ekran
taşırken HER ZAMAN _last prototipinin ilgili satırlarını oku, birebir taşı
(şampiyon ekranları: 980-1506; mantık: ~2600-3040).

## 🔴 ŞU ANKİ DURUM — yeni oturum önce bunu oku (2026-08-29)

**Tam yol haritası:** `~/.claude/plans/imdi-art-k-claude-code-starry-quill.md`

**Takım altyapısı KURULDU:** agent teams açık (`~/.claude/settings.json`) · 7 rol
`.claude/agents/rgg-*.md` · hook'lar · skill'ler `traffic-report`/`deploy`/`gsc-index`.
⚠️ Agent teams oturum BAŞINDA kurulur.

**19 Ağu turu TAMAMLANDI (PR `feat/auth-soft404-desktop`):**
| Rol | Yapılan | Açık kalan |
|---|---|---|
| `rgg-backend` | `internal/auth` (Google OAuth + e-posta/şifre, Mongo oturum, simge doğrulamalı sahiplenme) · DNA faz 2 canlı doğrulama testi | **DNA eksenleri doygun** (6 eksenin 4'ünde medyan=1.0, radar oyuncuyu ortalamadan ayırt etmiyor) — yüzdelik-çapa (p90=100) önerisi kullanıcı onayı bekliyor; sabitler `/lol/dna` sayfasıyla eşzamanlı değişmeli, Riot isteği gerektirmez |
| `rgg-frontend` | soft-404 (gerçek 404) · `/contact` · üyelik ekranları GraphQL sözleşmesine bağlı · `NavAuth` header girişi · `/api/gql` çerez geçişi | **~500px altı mobil düzen yok** (site geneli) — ayrı iş |
| `rgg-desktop` | Tauri v2 **tam istemci** (rün aktarıcı değil): zorunlu giriş, kalıcı cookie jar, 9 ekran, LCU wss gerçek istemciyle doğrulandı | gerçek champ select'te YAZMA denenmedi (onay ister) · public GraphQL host'u yok → üretim derlemesi veri çekemez · Windows lockfile denenmedi · updater pubkey boş · ikonlar şablon |

**Ölçüm tuzakları (QA):** `tsc --noEmit`'i HER ZAMAN `npm run build`'den SONRA koş (bayat
`.next/types` sahte TS2307 verir) · `next start` bu projede GEÇERSİZ (`output: standalone`) —
rota/HTTP ölçümü `node .next/standalone/server.js` ile · canlı testler env-guard'lı
(`DNA_VERIFY=1`, `AUTH_VERIFY=1`), CI Mongo'ya bağlanmaz · RUM artık tek başına "insan"
demek DEĞİL — JS çalıştıran scraper'lar var, ülke kırılımına bak.

**Kesinleşen ürün kararları:** kimlik = Google OAuth + e-posta/şifre (**RSO beklenmiyor**;
simge doğrulamasıyla sahiplenme, kullanıcı başına 1 hesap) · masaüstü = **Tauri v2, ücretsiz
ama hesap ZORUNLU**, tam istemci · ödeme = **Paddle** · **derin analiz ücretli** (DNA
benchmark, faz analizi, Recap, reklamsız), SEO yüzeyi asla paywall'a girmez.

**Kullanıcıda bekleyen panel işleri (ajan yapamaz):**
- ~~Cloudflare Cache Rule + bot filtresi~~ ✅ 6 Eyl (`deploy/cf-rules.py`, idempotent):
  HTML edge cache 10 dk (api/member/auth/`rgg_session` hariç) · SG Managed Challenge ·
  footer rate limit · Bot Fight Mode. Sonuç: SG %82→%1, JS-bot RUM ~0, origin P95 8,7→3,4 sn.
  Kalan ABD trafiği gerçek dizinleyiciler (Applebot/Amazon/Semrush/Meta/Claude-SearchBot).
- **Sunucu 11 Eyl'den beri CX33** (4 vCPU / 8 GB / 76 GB; CX53 stoksuzdu). Log rotasyonu açık ·
  WT cache 4 GB · `CRAWL_PLATFORMS=kr,euw1,na1,tr1` · `CRAWL_BACKFILL_PER_CYCLE=200` (deploy edildi) ·
  `WORKERS_PER_REGION=1` (2 → load 11, CPU darboğazı). 15 platform için CX53 (16 vCPU) beklenir; 6 Eyl'de 15 platform CX23'ü
  boğmuştu (load 30). Global veri ~0,6-1,5 GB/gün → yılda 250-500 GB, saklama politikası gerekecek.
  Ayrıntı: `.claude/skills/deploy/SKILL.md`.
- Giden SMTP sağlayıcısı (`SMTP_*` + `MAIL_FROM`; Cloudflare Email Routing yalnız GELEN
  posta) + `contact@report.gg` MX. Auth e-postaları ve contact formu buna bağlı.
- Google Cloud Console OAuth client → `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URL`
  (URI `https://member.report.gg/auth/google/callback`). **Firebase gerekmez.**
- `member.report.gg` DNS+Caddy · desktop için public GraphQL host'u (`api.report.gg`).

**Deploy:** otomatik YOK (kullanıcı kararı; `deploy.yml` `DEPLOY_ENABLED` ile kapalı ve
öyle kalır) — `./deploy-manual.sh`. Prod Riot anahtarı `.env.example`'da placeholder (2026-07-11).

**14 Eyl turu CANLIDA (commit e472dc7 + 51049b1):** kontrol paneli → Kullanıcılar (liste, arama,
sayaçlar, Abone kartı) + Trafik (aylık gerçek ziyaretçi, 30 gün grafik, Cloudflare karşılaştırması —
`CF_ANALYTICS_TOKEN` sunucuda, salt okuma). Ziyaretçi sayımı artık ÇEREZSİZ (`/events` `hit`,
SHA-256(günlük tuz|IP|UA) → Redis HLL, bot UA sayılmaz); onaylı `pageview` oturumları ayrı katman.
Veri olmayan vs çiftleri 404 yerine 307 → `/counters`. Açık: `/api/events` rate limit'siz (sayaç
şişirilebilir — CF rate limit düşün) · `cf-rules.py`'daki 3 yeni WAF kuralı (ShapBot, .env tarayıcı,
member/auth bot) kullanıcı token'ıyla koşulmayı bekliyor · konsolda `<button>` yok (erişilebilirlik,
miras) · dil değişince `/tr/admin`'de Nav/Footer/GA guard'ları tutmuyor (miras).

**Ölçülen gerçekler (29 Ağu):** gerçek insan ~300-700 sayfa/gün · 3 günde Google referer
**3** — organik arama sıfır; dizin, soft-404 deploy'una bağlı · 10k$/ay: reklamla ~32-39 ay,
abonelikle ~18-22 ay.

## Nereye bakmalı

Bu dosya kısa tutulur — **agent teams'te her takım arkadaşı bunu baştan yükler.**
Ayrıntı rol dosyalarında:

| Konu | Dosya | Rol |
|---|---|---|
| Go backend: mimari, worker, agregasyon, GraphQL, kompaksiyon, timeline, Skor v2, hosting | `backend/CLAUDE.md` | `rgg-backend` |
| Next.js frontend: SSR deseni, i18n, SEO, Riftline, çerez onayı, CDN | `frontend/CLAUDE.md` | `rgg-frontend` |
| Oturum oturum tarihçe ("neden böyle yapılmış") | `docs/history.md` | — |
| Takım rolleri ve dosya sahipliği | `../.claude/agents/*.md` | — |

## Mimari — tek bakışta

```
Next.js 16 (frontend :3000)  ──GraphQL──▶  Go backend
                                            ├─ :8080 public (oyun API + /events + playground)
                                            ├─ :8081 admin  (SADECE localhost, X-Admin-Token)
                                            ├─ Redis    cache + kalıcı iş kuyrukları
                                            ├─ MongoDB  gerçeğin kaynağı (ham Match-V5)
                                            ├─ Crawler  League-EXP, 15 platform paralel
                                            ├─ Aggregate  champion_stats + player_*
                                            └─ Riot API (PROD key, header-öğrenen limiter)
```

Domain: **report.gg** (public) · **kontrol.report.gg** (admin) · **member.report.gg** (üyelik).
Sunucu: Hetzner CX33 `root@49.12.198.104`, önünde Cloudflare. Ayrıntı: `backend/CLAUDE.md`.

**Değişmez üç kural:** istek yolunda Riot çağrısı yok · admin hariç her sayfa
sunucu-öncelikli · sorgu gövdeleri yalnız `gqlOps.server.ts`'te.

## Komutlar

```bash
docker compose up -d                  # Redis + Mongo (reportgg/ kökünden)
cd backend && go run ./cmd/server     # :8080 public + :8081 admin
cd frontend && npm run dev            # :3000
cd backend && go test ./...           # rate limiter testleri dahil
cd backend && go run github.com/99designs/gqlgen generate   # şema değişince
```

⚠️ **gqlgen generate, `schema.resolvers.go`'yu YENİDEN YAZAR ve resolver-dışı
fonksiyonları düşürebilir** (2026-07-07'de championStats/championDetail gövdeleri
böyle kayboldu, transkriptten kurtarıldı). Yardımcı fonksiyonlar ve sorgu gövdeleri
HER ZAMAN `resolver.go`'da yaşamalı; `schema.resolvers.go` içindeki resolver'lar
ince sarmalayıcı kalmalı. Generate sonrası `go build ./...` + champion sorgularını
curl'le doğrula.

- `backend/.env`: RIOT_API_KEY (**prod key**), ADMIN_TOKEN (dev: reportgg-dev-admin), ADMIN_PORT=8081
- `.env.example`'daki RIOT_API_KEY placeholder'dır; gerçek anahtar yalnız `.env`'de.
- Riot dev→prod key farkı yok kod tarafında; limiter header'lardan öğreniyor.

## Dokümanlar (önce bunları oku)

- `docs/graphql-api.md` — API referansı: her alanın veri kaynağı, tetiklenme, TTL
- `docs/research/mobalytics-graphql.md` — mobalytics şema araştırması (Wayback
  bundle'larından verbatim query'ler); şema tasarım kararlarının kaynağı

## Sıradaki işler (öncelik sırasıyla)

~~0. DDragon sürümünü otomatikleştir~~ ✅ 2026-08-02 (commit 5d329d4):
   `lib/ddVersion.ts` versions.json'u 24 saat önbellekle çözer, layout
   `setDdPatch` + `window.__DD_PATCH` ile iki tarafa dağıtır, varlık URL'leri
   `ddPatch()` ile çağrı anında okur. **Varyant tuzağı:** champion.json'da
   `Jade_*` gibi mod girdileri var (16.15.1'de 233 girdinin 60'ı) —
   `isRealChampionId` (alt çizgi yok) filtreler, yoksa sitemap 60 sahte
   şampiyonla şişerdi. KALAN (rakip paritesi): yeni şampiyonda veri birikene
   dek "ilk veriler toplanıyor" bandı + DDragon skill/lore iskeleti —
   pre-release SEO cephesi.
   Rakip paritesi için bir adım ötesi: yeni şampiyon çıkışlarında veri
   birikene dek sayfada "ilk veriler toplanıyor" bandı (boş durum yerine
   DDragon skill/lore içerikli iskelet) — pre-release SEO cephesi.

~~1. Eski maç kompaksiyonu~~ ✅ 2026-07-08: `internal/compact`, 310k maç işlendi,
   GraphQL çıktısı birebir doğrulandı, 78KB→12.5KB/belge.
~~2. Worker paralelleştirme + bölgesel kuyruklar~~ ✅ 2026-07-08: interaktif havuz
   + bölge başına cold/seed kuyruk ve havuz; 4 bölge paralel 988 maç/dk doğrulandı.
~~3. Leaderboard isim çözümü~~ ✅ 2026-07-08: fetch_account iş tipi — crawler
   taradığı her kimliksiz oyuncuyu kuyruklar (yalnız top-100 değil, tüm ladder
   zamanla çözülür); E2E doğrulandı (kr #1 "Calix"). Dolum, crawler+drain açık
   olduğunda doğal olarak ilerler.
~~4. Skor v2 — timeline-faz tabanlı puanlama~~ ✅ 2026-07-16 (v1 canlı kod
   tabanında; detay aşağıda "Skor v2" bölümünde). Kalan: eski maçlara geriye
   dönük skor için tla/tlq reset + timeline yeniden indirme kararı (Riot
   bütçesi; yeni inen maçlar zaten skorlu doğar).
5. Profil okuma yolu stale-while-revalidate: 30dk'dan bayat profilde eskiyi hemen
   dön, Riot tazelemesini arka plana at. (Maç backfill'i artık her profil
   yenilemesinde otomatik + asenkron kuyruklanıyor — 2026-07-08.)
6. kontrol.report.gg host-rewrite middleware'i (Host header → /admin rewrite)
7. Maç detayına timeline'lı altın grafiği (matchTimeline hazır) + maç detay
   Build/Team Analysis sekmeleri (handoff'ta var)
8. Canlı oyun ekranı (liveGame query hazır, UI bağlanmadı)
9. Handoff kalanları: arama önerileri/favoriler/bölge seçici (home + nav);
   matchup-specific build varyantları (eşleşme seçince rün/item değişimi —
   kardinalite tasarımı ister). (~~Weak against~~ ✅ + workbench ✅ 2026-07-08;
   ~~ability order + item stage süreleri~~ ✅ 2026-07-09 timeline hattıyla.)
   Skor v2 (madde 4) artık aynı timeline ingest'ini paylaşabilir — derivedTl
   çıkarımı RunTimelines'a eklenebilir.
9b. **op.gg SEO paritesi — eksik facet/kategori sayfaları (2026-07-11 tespiti;
    her biri açılınca sitemap kategorisi `sitemap/[file]/route.ts`'e eklenir).
    Kolaydan zora:**
    - **Şampiyon leaderboard'ları** `/leaderboard/champions/[name]` (op.gg:
      /lol/leaderboards/champions/garen): veri HAZIR (championDetail.topPlayers,
      player_champion_stats) — yalnız sayfa + metadata gerek. En ucuz kazanım.
    - **Jungle paths** `/champions/[name]/jungle-paths`: `jgr.<rota>` sayaçları
      champion_stats'ta BİRİKİYOR (T/B/E/R bölge dizisi + jl4 tempo) — GraphQL
      alanı aç + rota görselleştirme UI'sı (mini harita çizimi).
    - **Trends** `/champions/[name]/trends`: patch anahtarı zaten kovada —
      son N patch'in WR/PR/BR serisini dönen GraphQL alanı + çizgi grafik.
      Ban oranı var (bans sayacı). Ek veri gerekmez, sorgu çoklu-patch okur.
    - **Synergies** `/champions/[name]/synergies` (op.gg: birlikte iyi oynayan
      şampiyonlar): YENİ sayaç ister — aggregate.Run'da takım-içi ikililer
      (champ|ally anahtarı, matchup'ın ayna hali). Kardinalite matchup'la aynı;
      agg bayrak resetiyle geriye dönük sayılır (ham maçlar dururken ucuz).
    - **Modes** (ARAM öncelikli; Arena/URF/Nexus Blitz patch'e bağlı):
      bucketMatch queue filtresi zaten var — crawl/backfill ranked-only
      (queue 420/440); ARAM (450) toplanmıyor. Karar ister: ARAM maçları da
      indir (bütçe+disk artar) → champion_stats'a queue=450 kovaları doğal
      düşer, /aram/champions sayfaları açılır.
    - **Skins** istatistiği: Match-V5 `skinId` YOK — op.gg başka kaynak
      kullanıyor (muhtemelen spectator/istemci verisi). Bizde şimdilik
      yapılamaz; DDragon skin galerisi (statik, istatistiksiz) ara çözüm olur.
    - **Game updates** (patch notları içerik sayfaları): veri değil içerik
      işi — AdSense onayı için özgün metin değeri yüksek, lansman sonrası.
10. `lp_snapshots` hacim takibi: crawler ladder değişimlerine snapshot atıyor —
   büyüme hızını admin'den izle, gerekirse TTL/downsample kararı ver
   (maça gömülen atıflar snapshot'a bağımlı değil).
11. **Sürekli maç ingesti (sezon backfill bitince kritik):** backfill_player her
    oyuncuya BİR kez atılıyor; sonrasında yeni maçlar yalnızca profil ziyaretiyle
    iniyor. Crawler'ın "wins+losses değişti" sinyali (SnapshotLadderChanges) doğal
    tetikleyici: değişen oyuncunun son maç sayfasını kuyruğa at. Dikkat: cold
    kuyruk FIFO — taze maçlar için ayrı öncelik kademesi (jobs:fresh) şart.
~~12. Git ilk commit + prod key placeholder~~ ✅ 2026-07-11: key
    `.env.example`'da placeholder, ilk commit f3a544d, private GitHub
    reposu github.com/tursucu/reportgg'ye push'landı (gh CLI `tursucu`
    hesabıyla yetkili; büyük push'ta http.postBuffer büyütüldü).
13. **Recap UI + sezon sonu toplu işi:** player satırlarındaki rec/spells/ks/
    st/jgr verisinden paylaşılabilir "sezon özeti" kartları (Instagram formatı,
    og-image üretimi) + bölge-geneli üstünlük hesaplayan batch (viral büyüme
    stratejisi — kullanıcı vizyonu 2026-07-09). GraphQL recap alanlarını da
    o fazda aç.
14. **Masaüstü app** (web sonrası): Riot client'a en popüler rün sayfası/item
    seti aktarımı — veri sözleşmesi hazır (championDetail.runePages/statShards/
    buildOrders/itemSlots/starterItems).
15. **RSO (Riot Sign-On) entegrasyonu:** kullanıcı production app kaydını
    başlattı (App ID 342199, client REPORTGG, 2026-07-19). Yasal sayfalar
    (/privacy, /terms — sabit İngilizce, `components/legal.tsx`) bu kayıt
    için açıldı ve canlıda. **Hesap işleri ayrı subdomain'de (kullanıcı
    kararı 2026-07-19, op.gg deseni: member.op.gg):** kayıtta verilecek
    redirect URI `https://member.report.gg/oauth/rso/callback`, post-logout
    `https://report.gg`. **Üyelik yüzeyi HAZIR (2026-07-19):**
    `src/app/member/` — proxy.ts member host'u /member ağacına rewrite eder
    (x-member başlığı: linkler member host'unda öneksiz), rotalar:
    `/accounts/login` (op.gg paritesi; redirect_url open-redirect korumalı;
    NEXT_PUBLIC_RSO_CLIENT_ID env'i YOKSA buton "onay bekleniyor" modunda —
    onay gelince imaja env vermek yeter, authorize URL'i hazır), hesap kökü
    (boş durum), `/oauth/rso/callback` stub (302→login). Nav/Footer
    member'da gizli, sayfalar noindex. KALAN (RSO onayı gelince): backend
    code→token değişimi + PUUID çözümü + oturum çerezi + hesap sayfasına
    bağlı profil. Cloudflare member A kaydı + Caddy `member.report.gg {
    reverse_proxy localhost:3000 }` bloğu [kullanıcıda].
    Scope'lar op.gg ile aynı: openid cpid offline_access.
    contact@report.gg forwarding'i Cloudflare Email Routing'den kurulmalı
    [kullanıcıda].

## Çalışma tarzı notları

- Kullanıcıyla Türkçe konuşulur; **UI 14 dilli (2026-07-11):** op.gg desenli
  path-prefix locale'ler (/tr /ko /ja /de /fr /es /it /pt /ru /pl /zh-tw /vi
  /th; öneksiz=en, /en→308). Next 16 `proxy.ts` (middleware'in yeni adı!)
  prefix'i rewrite edip x-locale header'ı basar; dil çözümü URL > cookie >
  Accept-Language. Sözlükler SUNUCUDA çözülür (`i18nServer.resolveStrings` —
  en+tr `i18n.ts`'te, 12 dil `lib/locales/*.ts`'te 253'er anahtar; eksik
  anahtar EN'e düşer; client bundle tek dil taşır). Dil değişimi locale-URL'e
  tam navigasyon (Nav dropdown). Head SEO şablonları `seoStrings.ts` (14 dil;
  şampiyon+facet title/description istek dilinde, canonical HEP dilsiz —
  op.gg deseni), hreflang kümesi yalnız ana sayfada. DDragon yükleyicileri
  `localeDef(lang).dd` ile oyun verisini istek dilinde çeker. YENİ UI metni
  eklerken: `i18n.ts` en+tr'ye ekle; diğer 12 sözlükte eksik kalırsa EN
  görünür (sorun değil, toplu çeviri turunda tamamlanır).
- Riftline token'ları globals.css'te CSS değişkeni; inline style + var(--token) deseni
- Prototipten ekran taşırken Riftline.dc.html'in ilgili satırlarını oku, birebir taşı
- Her önemli değişiklikte: build + gerçek veriyle curl/preview doğrulaması yap

## Ana Yol Haritası (2026-07-28 — kullanıcıyla revize; tam liste)

**A. Web (aktif geliştirme, lokal — deploy kullanıcı isteyince):**
~~A1. DNA faz 2~~ ✅ 2026-08-02 (commit 11cdc00): /lol/dna şeffaflık sayfası +
radar benchmark katmanı + odak önerisi — detay aşağıdaki oturum bölümünde.
KALAN: marka adı kararı [kullanıcı]. A2. DDragon sürüm otomasyonu (#0). A3. Maç detay sekmeleri + timeline altın grafiği (#7). A4. Canlı oyun UI (#8). A5. Sihirdar arama önerileri + bölge seçici (nav euw-sabit!). A6. SEO facet'leri (#9b: şampiyon leaderboard'ları en ucuz). A7. Recap UI (#13). A8. Sürekli maç ingesti (#11). A9. 12 dile toplu çeviri turu. A10. Profil stale-while-revalidate (#5).

**B. Masaüstü App (WEB'DEN FARKLI MODEL — kullanıcı tanımı 2026-07-28):
oyun-içi canlı bağlantı + otomatik/manuel rün-eşya aktarımı.**
B1. Teknoloji: Tauri (hafif) vs Electron kararı; Windows öncelikli, auto-update.
B2. LCU entegrasyonu: League Client lockfile auth → champ select tespiti,
seçilen şampiyon+rakip için rün sayfası/summoner/item seti OTOMATİK yazımı
(ayarlardan: otomatik | tek-tık manuel | kapalı; kaynak: en popüler | en
yüksek WR | matchup-özel). Veri sözleşmesi HAZIR: championDetail.runePages/
statShards/buildOrders/itemSlots/starterItems (#14).
B3. Canlı maç: Live Client Data API (127.0.0.1:2999) → oyun içi canlı veri,
maç sonunda otomatik Skor v2 + DNA güncellemesi bildirimi.
B4. RSO ile hesap bağlama → web profiliyle senkron.

**C. Mobil App (planlamaya alındı 2026-07-28):** Expo/RN (kullanıcının
Superstone deneyimi). Model: takip yoldaşı — bildirimler (maç analizi hazır,
LP kilometre taşı, DNA değişimi), build arama, leaderboard, Recap paylaşımı.
RSO girişi B4 ile ortak. Web'in responsive kopyası DEĞİL.

**D. Altyapı/Ops:** D1. AX52 dedicated taşınma (disk %62↑ — EN ACİL).
D2. GitHub Actions faturası → CI/CD + DEPLOY_ENABLED (elle deploy biter).
D3. git push (commit'ler lokalde birikiyor). D4. Yedekleme (Storage Box).
D5. contact@report.gg routing [kullanıcı].

**E. Büyüme:** E1. GSC günlük ~10 dizin isteği [kullanıcı]. E2. Locke veri
hikâyesi + Reddit/X hesapları. E3. Creator outreach (TR). E4. AdSense
incelemesi. E5. Organization sameAs (sosyal hesaplar açılınca). E6. RSO
onayı gelince: member backend akışı + DNA derin katmanı login'e bağlama.
