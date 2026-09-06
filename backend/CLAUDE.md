# reportgg backend — Go rehberi

`rgg-backend` rolünün ana kaynağı. Kök `../CLAUDE.md` genel mimariyi,
bu dosya backend'in tüm ayrıntısını taşır.

## ⚠️ Önce bunu oku — gqlgen tuzağı

`go run github.com/99designs/gqlgen generate` **`graph/schema.resolvers.go`'yu
YENİDEN YAZAR ve içindeki resolver-DIŞI fonksiyonları düşürebilir.** 2026-07-07'de
`championStats`/`championDetail` gövdeleri böyle kayboldu, eski oturum
transkriptinden kurtarıldı.

Kural: yardımcı fonksiyonlar ve sorgu gövdeleri **her zaman `graph/resolver.go`'da**
yaşar; `schema.resolvers.go` içindeki resolver'lar ince sarmalayıcı kalır.
Generate sonrası `go build ./...` + şampiyon sorgularını curl'le doğrula.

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

