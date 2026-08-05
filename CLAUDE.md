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

## Mimari (karar verildi, değiştirme)

```
Next.js 16 (frontend :3000)
  └─GraphQL→ Go backend
              ├─ :8080 public  (oyun API + POST /events analitik + playground)
              ├─ :8081 admin   (SADECE localhost bind; X-Admin-Token zorunlu;
              │                 admin alanları public porttan ctx-kanal işaretiyle reddedilir)
              ├─ Redis  (cache + kalıcı kuyruklar: jobs (interaktif) +
              │          bölge başına jobs:cold:<cluster> (indirme: fetch_match/
              │          fetch_timeline) ve jobs:seed:<cluster> (keşif:
              │          backfill_player/fetch_account) +
              │          kuyruk dedup işaretleri reportgg:queued:* (SETNX, 7g TTL) +
              │          crawl cursor/status + canlı ziyaretçi ZSET)
              ├─ MongoDB (gerçeğin kaynağı; Match-V5 payload'ları HAM saklanır;
              │           ladder + crawl_log + error_logs koleksiyonları)
              ├─ Crawler (League-EXP: 15 platform paralel, apex 15dk'da tam tur,
              │           Diamond→Platinum sürekli sweep, cursor Redis'te;
              │           her cycle sezon backfill besler: apex-önce, 2000/cycle)
              ├─ Aggregate (yeni maçları champion_stats'a katlar: patch|queue|tier|
              │             champ|rol; item/rün/spell sayaçları + matchup'lar;
              │             agg:false partial index'iyle artımlı)
              └─ Riot API (PROD key; rate limiter limitleri X-App/Method-Rate-Limit
                           yanıt header'larından öğrenir — hardcode YOK.
                           RATE_HEADROOM=0.95: limitin %95'i kullanılır, %5
                           tampon 429'a hiç yaklaştırmaz — bugüne dek 0 adet
                           429. Admin→Crawler'da canlı doluluk paneli var:
                           host başına pencere doluluğu + bekleyen + backoff)
```

**Domain planı:** report.gg (public) + kontrol.report.gg (admin) — CORS/bind
env'leri (PUBLIC_ORIGIN, ADMIN_ORIGIN, ADMIN_BIND) ve Caddy örneği:
`docs/deployment.md`. Crawler env: CRAWL_ENABLED / CRAWL_PLATFORMS / CRAWL_MIN_TIER.
Sezon backfill: SEASON_START (default 2026-01-08; "off" = kapalı) — backfill_player
işleri sezon başından bugüne tüm ranked solo id sayfalarını (queue=420, 100'lük,
oyuncu başına 1000 maç tavanı) cold kuyruğa döker. Maç upsert'ü insert-only
(immutable; agg bayrağı sıfırlanmaz → çift sayım yok). Timeline'larda 30 gün TTL.

**Veri saklama politikası:** agregatlar (champion_stats/champion_matchups) kalıcı.
**Kompaksiyon AKTİF (2026-07-08):** `internal/compact` — agg:true + bitişi
COMPACT_AFTER_DAYS'ten (default 28 ≈ 2 patch) eski maçların `data` alanı okuma
yolunun kullandığı alanlara indirgenir (challenges/ping/perk-var blokları düşer;
78KB→12.5KB, ~%84). `derived` yoksa kompaksiyondan ÖNCE tam payload'dan hesaplanıp
gömülür. Whitelist `internal/compact/compact.go`'daki compactPayload — okuma yoluna
YENİ alan eklersen oraya da ekle (compact edilmiş eski maçlarda geri gelmez!).
GraphQL çıktısı birebir doğrulandı (baseline diff). Bayrak: `compact` (partial
index agg+gameEndTs, filter compact:false).

**Veri akışı:** istek → Redis cache (profil 5dk, canlı 30sn) → Mongo (<30dk tazeyse) →
Riot → önce Mongo'ya yaz, sonra cache'le. Maç indirme asla istek yolunda değil:
kuyruk + worker. Ekstra Riot çağrısı yasak refleksi koru. Profil yenileme yanıtı
maç backfill'ini BEKLEMEZ: refreshSummoner kimliği dönince backfill goroutine'de
interaktif kuyruğa atılır (ilk kez aranan oyuncu dahil).

**Worker mimarisi (2026-07-08 revizyonu — kullanıcı kararı):**
- **İnteraktif havuz** (WORKERS_INTERACTIVE=4): SADECE `jobs` kuyruğu. Kullanıcı
  istekleri arka plan backlog'unun arkasında asla beklemez.
- **Limiter'da kullanıcı önceliği (2026-07-08):** worker/crawler ctx'leri
  `riot.Background()` işaretli — slot beklerken +120ms geç uyanırlar, boşalan
  slotu her zaman kullanıcı isteği kapar (rezervasyon yok = bütçe israfı yok).
  Soğuk profil SSR'ı tam yükte ~1.7s (leaderboard→profil gecikme olayı çözümü).
  Frontend tarafı: tüm rotalarda loading.tsx + profil SSR fetch'inde 6s tavan.
- **Bölgesel havuzlar** (WORKERS_PER_REGION=8 × 4 küme = 32): cluster başına
  `jobs:cold:<r>` (indirme) + `jobs:seed:<r>` (keşif). Havuzda 1 worker seed'i
  tercih eder (isim çözümü + maç keşfi hep akar), kalanlar cold'u; kendi kuyruğu
  boşsa diğerine düşer. Neden iki kademe: backfill_player işleri fetch_match
  ÜRETİR — tek FIFO'da milyonlarca keşif işi indirmeleri günlerce açlığa
  bırakıyordu (ölçüldü: 2dk pencerede yalnız sea indirdi; split sonrası 4 bölge
  birden 988 maç/dk).
- **fetch_account** iş tipi: crawler taradığı her sayfada kimliği bilinmeyen
  VEYA 7 günden bayat (`identityAt`) oyuncular için kuyruklar (dedup:
  `reportgg:queued:acct:<puuid>`); worker Account-V1 by-puuid →
  `UpsertPlayerIdentity` (mevcut profili EZMEZ, updatedAt sıfır kalır → ilk
  ziyaret tam yenileme tetikler). Leaderboard isimleri buradan.
- **Riot ID el değiştirmesi (Agurin olayı, 2026-07-08):** profil yenilemesi
  ismin YENİ sahibini çözünce `ClearStaleNames` aynı isim+tag+bölgedeki diğer
  puuid'lerin kimliğini boşaltır (bayat isim leaderboard'da yanlış oyuncuya
  yazılmaz; maskeli görünür, crawler taraması gerçek adını yeniden çözer).
  Kimlik tazeliği `identityAt` alanında; haftalık yeniden doğrulama crawler'da.
- Eski tek `jobs:cold` FIFO'su açılışta otomatik taşınır (MigrateLegacyColdQueue,
  arka plan) + tek seferlik cold/seed ayrıştırması (SplitColdQueues, Redis bayrağı
  `reportgg:queues:v2`; worker'lardan ÖNCE senkron çalışmalı). 9.09M iş 47sn'de
  taşındı, 1.17M keşif işi ayrıştırıldı, sıfır kayıp (dead-letter: jobs:cold:dead).

**Kuyruk dedup (2026-07-07):** aynı maç id'si kuyruğa iki kez giremez — enqueue
öncesi `MarkQueued` (SETNX `reportgg:queued:<id>`, 7 gün TTL), maç kaydedilince
`UnmarkQueued`. Fetch hatasında işaret bilerek kalır (iş processing'de retry
bekler, kopya girmesin); TTL kayıp işaretlerin sonsuza dek bloklamasını önler.
Worker ayrıca fetch_match'i işlemeden önce `HasMatch` bakar — işaret öncesi
kuyruklanmış eski kopyalar Riot çağrısı yakmadan düşer.

**Recap + masaüstü veri planı (2026-07-09, kullanıcı kararları):**
- **Masaüstü app** (gelecek faz) rün/eşya otomatik aktarımı `championDetail`'den
  beslenir — import sözleşmesi: `runePages` (TAM sayfa kombosu, `pages.<style_
  k_p2_p3_p4_sub_s1_s2>` sayacı) + `statShards` (`shards.<off_flex_def>`) +
  spells + starterItems/buildOrders/itemSlots. Satır-bazlı değil sayfa-bazlı
  istatistik (kullanıcı kararı).
- **Ham timeline saklanmaz** (kullanıcı onayı): katla-ve-sil kalıcı; silmeden
  önce maça `derivedTl.<puuid>` gömülür: {st: starter listesi, core: ilk
  çekirdek item, coreSec, l4: seviye-4 sn, route: jungle rota kodu}. Maç-maç
  timeline görünümleri + skor v2 bu bloktan okur. Pencere 28g ≈ son 2 patch.
- **Jungle rotası YAKLAŞIK** (kullanıcı "tam kamp sırası" istedi; timeline'da
  kamp olayı yok): dakika frame pozisyonlarından bölge dizisi (T/B/E/R —
  kendi üst/alt orman, rakip yarı, nehir; kırmızı taraf aynalanır),
  `jgr.<kod>` sayacı champion_stats (rota popülerliği) + player satırı.
  `jl4.s/n` seviye-4 tempo ortalaması.
- **Recap (sezon özeti, viral paylaşım):** player_champion_stats satırlarına
  eklendi: `spells.<pair>/ks.<id>/st.<item>/jgr.<kod>` sayaçları + **rekorlar**
  `rec.{kills,gold,cs,dmg,kda,dur}` = {v, m: maçId, t: bitiş} — pipeline
  update ($cond, yalnız büyükse değişir; flushRecords). Maç id'si sayesinde
  "en yüksek kill'in şu maçtaydı" kartı maçı yeniden okuyup detaylanabilir.
  Sunucu-geneli üstünlükler ("en çok oynayan sensin") sezon sonunda toplu
  sorgu + cache olarak ayrı faz. GraphQL recap alanları henüz açılmadı —
  UI fazında eklenecek (veri şimdiden birikiyor).
- 2026-07-09: tüm türevler drop + 926k maçın agg/pagg/tla/tlq bayrakları
  sıfırlandı — üç motor da yeni sayaçlarla baştan sayıyor (4. timeline turu).

**Oyuncu kariyer agregatları (2026-07-08 — kullanıcı kararı):** her ranked maç
`pagg` bayrağıyla BİR kez `player_champion_stats` (puuid|queue|champ|role:
W/L, K/D/A, cs/gold/dmg/vision, laning csDiff10, kp, MVP skoru, multikill
sayaçları — float'lar ölçekli int olarak; okuma yolunda bölünür) ve
`player_matchups`'a (puuid|queue|champ|opp — koridor rakibi, aynı stat bloğu)
katlanır (`internal/aggregate/player.go`, RunPlayers döngüsü). Compact
belgelerle de çalışır (derived gömülü). Doğrulama: 820 maçlık satır bağımsız
yeniden hesapla 10 metrikte birebir tutdu. GraphQL: `player.championStats
(queueId)` + `player.championMatchups(champion,queueId)` (queueId null =
solo+flex birleşik). Frontend Şampiyonlar sekmesi artık BU agregattan
(`components/profile/ChampionsTab.tsx`) — yüklü maçlardan değil. SONUÇ:
kariyer analizi ham maçlardan bağımsız kalıcı; ham maçlar ileride tamamen
silinebilir (maç listesi UI'si için compact belgeler yeter). **Sezon anahtarlı
(2026-07-08):** anahtar puuid|queue|SEZON|champ|role; sezon tablosu
`player.go`'daki `seasons` (S2026=2026-01-08) — sezon öncesi maçlar HİÇ
katlanmaz (eski sezon analizi yapılmaz, kullanıcı kararı). Yeni sezonda
tabloya satır ekle, pagg sıfırlama GEREKMEZ. GraphQL season parametresi
default güncel sezon; `topOpponent` alanı en çok karşılaşılan rakibi verir.

**Ingestion zenginleştirme (2026-07-07):** türetilmiş metrikler (kp, cspm, csDiff10,
mvpScore) maç İNERKEN bir kez hesaplanır (`internal/enrich`) ve belgeye `derived`
bloğu olarak gömülür; resolver eski belgeler için aynı pakete fallback yapar —
formül İKİ YERDE DEĞİL, yalnızca enrich'te yaşar. **Maç başına LP** (`subject.lp`):
`lp_snapshots` artık wins/losses taşır ve crawler her sayfada değişen ladder
satırlarına snapshot atar (`SnapshotLadderChanges`, upsert'ten önce); maçı saran iki
snapshot tam 1 oyun farkındaysa diff o maça atfedilir ve maç belgesine `lp.<puuid>`
olarak gömülür (çözülemezse kalıcı `ambiguous`; "sonrası" yoksa sonraki okumada
tekrar denenir). Karar mantığı `computeLpChange` — testli.

## Dev modu: CHALLENGER-ONLY TAM GÜÇ (2026-07-08 akşamından beri)

Tüm veri sıfırlandı (Mongo dropDatabase + Redis FLUSHALL, kullanıcı kararı) ve
sistem temiz kurulumdan tam güçte koşuyor: `.env`'de `CRAWL_MIN_TIER=CHALLENGER`
(crawler apex listesi de MinTier'a göre kesilir — yalnız Challenger taranır;
sweep boşsa cycle erken döner), `SEASON_START=2026-01-08`,
`WORKERS_PER_REGION=16`. Canlıda `CRAWL_MIN_TIER` satırı kaldırılır (default
PLATINUM = tüm league-exp). Eski dev sessiz modu istenirse: CRAWL_ENABLED=false
+ COLD_DRAIN=off + SEASON_START=off.

**Temiz kurulum testinin bulguları/düzeltmeleri (2026-07-08):**
- Account-V1 `sea` kümesinde YOK (403) → `accountHost()` sea'yı asia'ya yönlendirir.
- Geçici hatada iş processing'de restart'a dek kilitleniyordu → runJob artık
  ack + Retries sayacıyla yeniden kuyruklar (5'te düşürür + queued-mark açar).
- Default http.Transport host başına 2 idle bağlantı tutuyordu → 64 worker'da
  TLS el sıkışma fırtınası/timeout'lar; MaxIdleConnsPerHost=64 + timeout 15s
  yapıldı → **4.688 maç/dk, 5 dakikada 0 hata** (öncesi: 4.043/dk + 778 timeout).
- Ölçülen throughput (laptop): 4 bölge paralel ~4.7k maç/dk ≈ 280k maç/saat;
  ilk 25 dakikada 2.920 Challenger keşfi, ~85k maç, tüm isimler çözüldü,
  agregatlar gerçek zamanlı yetişti.

## Throughput ölçümü (2026-07-08 — sunucu/paralellik kararlarının dayanağı)

Eski yapı (4 worker, tek FIFO): zirve 1.059 maç/dk ve zirvenin %100'ü tek küme —
diğer 3 bütçe boşta. Darboğaz CPU/disk DEĞİL: worker × ~240ms RTT; limiter'a
(50/sn/bölge) hiç çarpmıyorduk. **Yeni yapı (32 bölgesel worker + cold/seed
ayrımı) doğrulandı: 2.5dk pencerede 4 bölge BİRDEN indirdi, 988 maç/dk**
(limiter soğuk başlangıçlı, laptop'ta). Prod bütçe: 30k istek/10dk × 4 küme ≈
120k maç/10dk teorik tavan. Sunucu seçiminde kritik: NVMe + RAM + network;
AX52 planı doğru, CPU önemsiz. Not: limiter yeniden başlatmada seed limitlerle
başlar, ilk yanıt header'larından gerçek limitleri saniyeler içinde öğrenir.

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
- ⚠️ Prod key şu an `.env.example`'da da duruyor — **ilk commit'ten önce placeholder'a çevir**
  (kullanıcıya söylendi, onayı alınmadı henüz). Git deposu var ama hiç commit atılmadı.
- Riot dev→prod key farkı yok kod tarafında; limiter header'lardan öğreniyor.

## Dokümanlar (önce bunları oku)

- `docs/graphql-api.md` — API referansı: her alanın veri kaynağı, tetiklenme, TTL
- `docs/research/mobalytics-graphql.md` — mobalytics şema araştırması (Wayback
  bundle'larından verbatim query'ler); şema tasarım kararlarının kaynağı

## Kod düzeni

```
backend/
  cmd/server/main.go        iki HTTP sunucu (public+admin), CORS, graceful shutdown
  graph/                    gqlgen; schema.graphqls + schema.resolvers.go (elle) +
                            resolver.go (DI + dönüştürücüler + türetilmiş metrik hesabı)
  graph/custom/             elle yazılmış backing modeller (PlayerModel, AdminModel —
                            import döngüsü nedeniyle ayrı paket)
  internal/riot/            client (7 endpoint: account/summoner/league/league-exp/
                            match/timeline/spectator) + header-öğrenen rate limiter (testli)
  internal/service/         cache→mongo→riot orkestrasyon; worker havuzları:
                            RunInteractiveWorker (jobs) + RunRegionalWorker
                            (cluster başına cold/seed, preferSeed bayraklı;
                            fetch_match/fetch_timeline/backfill_player/
                            fetch_account; 404 → drop), 60sn update cooldown
  internal/compact/         eski maç kompaksiyonu: compactPayload whitelist'i +
                            Run döngüsü (batch 500, 10dk idle); yeni okuma alanı
                            eklerken whitelist'i güncelle!
  internal/crawler/         League-EXP ladder crawler: platform başına goroutine,
                            apex (Chall/GM/Master) her 15dk tam, alt tier'lar
                            cursor'lı sürekli sweep; keşifler → ladder + crawl_log,
                            apex keşifleri → cold kuyruğa backfill_player
  internal/errlog/          merkezi hata havuzu: fingerprint gruplaması + saatlik
                            kova sayaçları (count1h/count24h — hata dinince 0'a
                            düşer, kullanıcı isteği 2026-07-08; 7g sessiz grup
                            otomatik silinir); admin errorGroups bunu okur
  internal/storage/         mongo.go (players/matches/lp_snapshots/timelines/ladder/
                            crawl_log; TopLadder leaderboard için hazır) +
                            redis.go (cache, jobs + jobs:cold kuyrukları, cooldown,
                            crawl cursor/status)
  internal/analytics/       POST /events → Redis canlı ZSET + Mongo web_sessions/web_pageviews
  internal/ads/             ad_slots CRUD (key: home_top, profile_sidebar, profile_inline)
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

## GraphQL özet (detay: docs/graphql-api.md)

- **Kullan:** `player(gameName,tagLine,region)` → `{error{code}, player{profile,
  ladderRank{position total}, matches(queueId,skip,top){items{subject{kp cspm csDiff10
  mvpScore lp{diff promoted demoted ...}}...} hasNext}, lpHistory, activity(days),
  championStats(queueId){...}, championMatchups(champion,queueId){...}}}`
  (activity: heatmap için gün başına maç/galibiyet/süre; ladderRank: takip edilen
  ladder'daki konum — 3 count sorgusu) · Participant artık `summonerLevel damageTaken
  spell1Id spell2Id keystoneId subStyleId` de taşır (payload'dan) · `matchRanks(matchId)`
  (skorbord: katılımcıların maç anı rank'i — lp_snapshots'tan çözülür, maça `ranks`
  olarak gömülür; derecesiz kuyrukta boş) · `leaderboard(region,queue,limit)` (TopLadder
  + players isim join'i; isimsizler puuid maskesiyle döner) · `matchTimeline(region,matchId)`
  (ham JSON; on-demand Riot→Mongo) · `adSlots(keys)` · mutation `updateSummoner` (60sn cooldown)
- **Şampiyon analitiği:** `championStats(queue,tier,patch,role,region)` (tier:
  ALL | tekil tier adı [CHALLENGER..IRON — bucketMatch tam eşleşme] | GOLD+ |
  PLATINUM+ | EMERALD+ | DIAMOND+ | MASTER+ [tierSets]; op.gg filtre paritesi
  2026-07-09; region: GLOBAL veya platform id tr1/kr/...;
  patch boş = en güncel; sayfa `updatedAt` + item başına `counters` [en kötü 3
  eşleşme, tek matchup-taramasıyla — WorstMatchups] taşır) ·
  `championDetail(champion,...,region,role)` (roller + item/rün/spell + matchup +
  **perks** [rün-başına g/w] + **builds** [ilk 3 slot üçlüsü, id sıralı] +
  **topPlayers** [player_champion_stats games desc + isim/tier join; isimsizler
  atlanır]; `role` builds/runes/perks/spells/matchups/topPlayers'ı filtreler,
  `roles` hep tam döner; matchup'lar bölgesiz/global tutulur — kardinalite) ·
  `patches`. Agregat anahtarı: patch|queue|tier|region|champ|rol (region = maç
  id önekinden). 2026-07-08: perks/builds sayaçları eklenince champion_stats/
  champion_matchups drop + tüm agg bayrakları sıfırlanıp yeniden sayıldı
  (kaynak: ham maçlar). Son agregasyon anı `agg_meta` koleksiyonunda.
- **Timeline hattı (2026-07-09, kullanıcı kararı — champion analytics gerçek
  veriye bağlandı):** `RunTimelineBackfill` (service) son TL_WINDOW_DAYS=28
  günün ranked maçlarına `fetch_timeline` kuyruklar (maç `tlq` bayrağı +
  redis `tl:<id>` dedup; maç başına +1 Riot isteği, cold kuyruğu paylaşır;
  TL_INGEST=off kapatır). `aggregate.RunTimelines` inen timeline'ları
  champion_stats'a katlar (`internal/aggregate/timeline.go`): `sk.<lvl>_<slot>`
  (seviye başına basılan yetenek), `maxo.<a>_<b>_<c>` (Q/W/E max sırası),
  `st.<item>` (ilk 90 sn alımları), `it.<item>.n/.ts` (ilk alım ort. saniyesi),
  `bo.<a>_<b>_<c>` (alım-SIRALI çekirdek üçlü — final'da tutulan, starter
  penceresi <90sn HARİÇ ilk 3 farklı alım [Doran's core slotu yemesin];
  ITEM_UNDO işlenir), `tlg` (payda). Çift sayım koruması: maç dokümanının
  `tla` bayrağı kalıcı. GraphQL: `championDetail.timelineGames/skillLevels/
  maxOrders/starterItems/itemTimings/buildOrders`. Frontend: ability order
  matrisi + Items "Time target" süreleri + build listesi buildOrders tercihli.
  **⚠️ KATLA-VE-SİL (2026-07-09 disk olayı):** ham timeline ~400KB; ilk sürüm
  30g TTL ile SAKLIYORDU — 1 saatte 54k timeline = 8.2GB birikti, Docker VM
  diski (58GB) doldu, Mongo `FileStreamFailed` ile çöktü. Şimdi
  ProcessTimelineBatch katladığı batch'i `DeleteTimelines` ile SİLER — depoda
  yalnız ~2 dk'lık geçiş stoğu yaşar, davranış tla + champion_stats'ta kalıcı.
  Maç detayı altın grafiği (backlog) timeline'ı on-demand yeniden fetch'ler.
  Prod diski planlarken timeline'ı KALICI sanma. Dev notu: Docker Desktop VM
  diski 58GB — matches büyüyor (12.6GB), sıkışırsa Docker Desktop disk
  limitini büyüt; `docker builder prune -af` de VM'de yer açar (2026-07-09:
  21GB kazandırdı). **Geri-basınç (2026-07-09 2. disk olayı):** katlama
  (tek döngü, batch 150) indirmeye (~2.6k/dk) yetişemeyince 92k doc / 9.2GB
  birikti, disk %94'e vurdu. RunTimelineBackfill artık her turda
  `CountTimelines` bakar; stok TL_MAX_BACKLOG'u (default 5000) aşarsa
  kuyruklamayı duraklatır (30sn'de bir yeniden dener) — indirme ortalamada
  katlama hızına kilitlenir, disk sınırlı kalır. **Yeni timeline-türevi sayaç eklerken:** ham timeline'lar
  silindiğinden alan geriye dönük dolamaz — tüm timeline türevlerini unset +
  tla/tlq:false reset → yeniden indirme gerekir (3 kez yapıldı; Riot bütçesi
  kaldırıyor ama ekleyeceklerini topluca ekle). `i4/i5/i6.<item>.g/w`
  sayaçları (4./5./6. eşya seçenekleri, alım pozisyonundan; GraphQL
  `itemSlots`) bu desenle eklendi.
  Okuma yolu 60sn in-memory memoize edilir (resolver.memoized — soğuk ~200ms,
  cache ~1.5ms); agregasyon istek yolunda DEĞİL: her maç arka planda BİR kez
  katlanır (agg:false → 500'lük batch → $inc → agg:true), istekler yalnızca
  hazır sayaçları okur. Frontend'te üç sayfada da Global default'lu bölge dropdown'ı.
- **Admin (:8081):** `admin{liveVisitors, analytics(days), topPages, queueStats{pending
  processing cold}, adSlots, players, crawlerStatus, errorGroups(days,limit),
  registrationLog(limit), ladderSize}` + `adminUpsertAdSlot/adminDeleteAdSlot/
  adminTriggerUpdate/adminRequeueStuck`
- **Eski v1** (`summoner/matches/liveGame`): frontend artık `player` (v2) kullanıyor;
  v1'den yalnızca `liveGame` + `updateSummoner` aktif kullanılıyor.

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

## ⚠️ player_matchups rol kırılımı (2026-08-02, kullanıcı bulgusu)

**Sorun:** matchup anahtarı `puuid|queue|sezon|champ|opp` idi — **rol yoktu**.
Shen'i hem TOP hem MID oynayan oyuncuda kartı hangi koridordan açarsan aç AYNI
"vs" listesi geliyordu (TOP'ta Orianna görünüyordu). Başlık sayıları rol bazlı
olduğundan (2W1L vs 1W0L) tutarsızlık gözle yakalanabiliyordu.

**Yapılan:** anahtara rol eklendi → `puuid|queue|sezon|champ|ROL|opp`.
`PlayerMatchups(..., role)` rol filtreli okur; GraphQL
`championMatchups(champion, queueId, season, role)` + satırda `role` alanı.
`PlayerTopOpponents` rolleri TOPLAYARAK en çok karşılaşılan rakibi bulur
(yoksa üç koridorda 2'şer oynanan rakip, tek koridordaki 5'e yenilirdi).

**Eski satırlar geriye dönük bölünemez** (maçların yeniden okunması gerekir):
- Okuma yolu rol filtresi boş dönerse ROLSÜZ satırlara düşer; o satırlar
  `role: ""` taşır ve UI dürüst bir bant gösterir ("bu liste tüm koridorların
  birleşimi").
- Tek seferlik yeniden kurma: `internal/aggregate/matchup_rebuild.go`,
  **`PLAYER_MATCHUP_REBUILD=on`** ile açılır (varsayılan KAPALI).
  `MatchesAfterID` ile _id sırasında tarar, imleç agg_meta
  `pmatchup_role_rebuild`'de → yarıda kesilirse kaldığı yerden devam eder,
  maç iki kez katlanmaz. **Maçlara bayrak alanı EKLEMEZ** (1.5M dokümana yeni
  alan yazmak bedava değil).
- **GEÇİCİ koleksiyona yazar, bitince renameCollection ile TAKAS eder.** İlk
  sürüm canlıyı düşürüp dolduruyordu: ölçüldü, laptop'ta ~65k maç/dk hızla
  bile bu, iş boyunca TÜM "vs" listelerinin boş görünmesi demekti.
- Ölçülen hız (laptop, compact maçlar): **~65k maç/dk** → 1.54M maç ≈ 25 dk
  laptop hızında; CX23'te daha yavaş olur. `pagg` bayrağı SIFIRLANMAZ —
  kariyer tablosu (player_champion_stats) hiç etkilenmez, Şampiyonlar sekmesi
  boşalmaz.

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

## Skor v2 — timeline-faz tabanlı ŞEFFAF puan (2026-07-16, roadmap #4 ✅)

Rakip farkının merkezi: op.gg'nin kapalı kutusu yerine faz kırılımı gösterilen
puan. Uçtan uca doğrulandı (DK Nevid#동두천왕, kr — rozet + tooltip preview'da).

- **Özellik çıkarımı** (`internal/aggregate/timeline.go`, foldTimeline): ham
  timeline silinmeden önce her katılımcının `derivedTl` bloğuna skor v2
  özellikleri gömülür (`sv:2` işaretli): koridor rakibine karşı `gd10/xd10/
  gd15/xd15` (dakika frame'lerinden; rakip = karşı takımda aynı teamPosition,
  çözülürse `lok:true`), faz başına `k1-3/d1-3/a1-3` (CHAMPION_KILL),
  objektif katkısı `ob1-3` (ELITE_MONSTER/BUILDING/TURRET_PLATE'te killer|
  asist), `rk` (laning'de kendi koridoru dışı kill/asist — laneZone
  sınıflaması, testli), `td` (takımın maç içi en büyük altın açığı).
  Sıfır değerler yazılmaz (omitempty simetrisi).
- **Formül TEK yerde:** `internal/enrich/score.go` `PhaseScoresFor(features,
  role, win, durSec)` → laning (0-14dk) / mid (14-25) / late (25+) her biri
  1-10; bileşenler faz başına diff/agresyon/hayatta-kalma/objektif, ağırlıklar
  rol sınıfına göre (LANER/JUNGLE/UTILITY tabloları). Geri dönüş bonusu:
  kazanılan maçta td≥3k → son faza +1.5×min(1,td/8k). Total = fazların GERÇEK
  süreleriyle ağırlıklı ortalama. 8 testli (`score_test.go`); ağırlık ayarı
  yalnız bu dosyada yapılır.
- **Okuma yolu:** `Participant.phaseScore{laning,mid,late,comeback,total}`
  (GraphQL PhaseScore tipi; resolver toModelMatch doc.DerivedTl sv≥2 ise
  hesaplar, yoksa null → UI mvpScore'a düşmez, rozeti hiç göstermez — iki
  ölçeği karıştırmama kararı). `storage.DerivedTlBlock` artık
  `enrich.TlFeatures`'ı inline gömer.
- **UI:** MatchCard KDA kolonunda renk bantlı "N.N Skor" rozeti (≥8 accent,
  ≥6 win, ≥4 sub, <4 loss); hover tooltip faz kırılımı: "Koridor 6.1 · Orta
  oyun 8.7 · Geç oyun 5.9 (· Geri dönüş +1.2)". i18n anahtarları scoreLabel/
  scoreLaning/scoreMid/scoreLate/scoreComeback (en+tr; 12 dil EN'e düşer).
- **Geriye dönük doldurma:** eski maçların derivedTl'inde sv yok → skor null.
  İstenirse desen bilinen reset: timeline türev alanlarını unset + tla/tlq
  false → yeniden indirme (Riot bütçesi maç başına +1 istek). Yeni katlanan
  her timeline skoru otomatik taşır. derivedTl doc kökünde — kompaksiyon
  `data`'yı budar, skoru ETKİLEMEZ.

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

## Hosting planı (2026-07-07 kararı)

Ölçümler: maç ham 78KB, diskte ~39KB (WiredTiger 2x); Plat+ kapsamda ~1M tekil
maç/gün → kompaksiyonsuz ~15TB/yıl, kompaksiyonlu ~2-2.5TB/yıl. Yol haritası:
şu anki CX23 (2vCPU/4GB/40GB) yalnızca kısıtlı demo taşır (CRAWL_PLATFORMS=tr1,
CRAWL_MIN_TIER=MASTER, SEASON_START=off) → lansmanda Hetzner **dedicated**
(cloud paneli değil, hetzner.com/dedicated-rootserver veya /sb auction):
AX52/AX42 + **2×1.92TB NVMe konfigürasyonu şart**, Falkenstein, önünde Cloudflare
(EU+TR pazarı; veri toplama her zaman 15 bölge/tam kapasite) → büyüyünce Mongo
ayrı makineye → ABD/KR/MENA pazarına edge cache/replica. GCP/AWS aynı iş için
6-8x pahalı (disk+egress). Yedek: yalnızca yeri doldurulamazlar (agregat, ladder,
lp_snapshots, analytics) Storage Box'a — ham maç Riot'tan geri gelir.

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
