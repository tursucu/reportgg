# reportgg GraphQL API Referansı

Endpoint: `POST http://localhost:8080/query` · Playground: `http://localhost:8080/`
Analitik toplama: `POST http://localhost:8080/events` (GraphQL değil, ayrı REST ucu)
Admin alanları `X-Admin-Token` başlığı ister (`.env` → `ADMIN_TOKEN`; boşsa admin API kapalı).

## Veri kaynakları ve tetiklenme mantığı

Her alanın verisi üç kaynaktan birinden gelir; okuma sırası hep **ucuzdan pahalıya**:

| Katman | Ne zaman | Tazelik |
|---|---|---|
| 1. Redis cache | her istekte önce | profil 5 dk, canlı oyun 30 sn |
| 2. MongoDB | cache boşsa | profil <30 dk ise doğrudan döner |
| 3. Riot API | ikisi de yoksa/bayatsa | rate limiter arkasında (limitler yanıt header'larından öğrenilir) |

Riot'tan gelen her veri **önce Mongo'ya yazılır** (gerçeğin kaynağı), sonra cache'lenir.
Maç indirme hiçbir zaman istek yolunda yapılmaz: `updateSummoner` maç ID'lerini Redis'teki
**kalıcı kuyruğa** atar, arka plan worker'ı (BLMOVE + processing listesi) indirir.
Çökmede iş kaybolmaz; açılışta `RequeueStuck` takılı işleri geri alır.

---

## Query

### `player(gameName, tagLine, region): PlayerResult!` — v2 kök obje

Önerilen giriş noktası. Veri + tipli hata birlikte döner; GraphQL `errors` yalnızca
sistem hataları içindir.

```graphql
{
  player(gameName: "Hide on bush", tagLine: "KR1", region: "kr") {
    error { code message }        # PLAYER_NOT_FOUND | UNKNOWN_REGION
    player {
      profile { gameName tagLine profileIconId summonerLevel updatedAt
                leagueEntries { queueType tier rank leaguePoints wins losses } }
      matches(queueId: 420, skip: 0, top: 10) {
        hasNext                   # offset sayfalama: top+1 çekilir, fazlası atılır
        items {
          matchId queueId gameDurationSec gameEndTs
          subject {               # SORGULANAN oyuncunun katılımcısı — frontend find() yapmaz
            championName kills deaths assists cs items win
            kp cspm csDiff10 mvpScore
            lp {                  # maçın LP etkisi — yalnızca subject'te, ranked kuyruklar
              diff                # aynı kademede +/-N; tier/kademe değiştiyse null
              beforeLp beforeTier beforeRank
              afterLp afterTier afterRank
              promoted demoted
            }
          }
          teams { teamId win championKills towerKills inhibitorKills
                  baronKills dragonKills heraldKills }
          participants { ... }    # 10 kişilik tam scoreboard
        }
      }
      lpHistory(queueType: "RANKED_SOLO_5x5", days: 30) {
        ts tier rank leaguePoints
      }
      activity(days: 120) { date games wins durationSec }   # heatmap: UTC gün başına
    }
  }
}
```

- **Tetiklenme:** `profile` cache→Mongo→Riot akışını izler (ilk aramada 3 Riot çağrısı:
  Account-V1 → Summoner-V4 → League-V4). `matches` **yalnızca Mongo okur**.
  `lpHistory` yalnızca Mongo okur.
- **Türetilmiş metrikler** (ham Match-V5 payload'ından, ekstra Riot çağrısı yok):
  - `kp` — kill participation; Riot `challenges.killParticipation`, yoksa (k+a)/takım killi
  - `cspm` — cs / dakika
  - `csDiff10` — `challenges.laneMinionsFirst10Minutes`, aynı pozisyondaki rakiple fark
  - `mvpScore` — 1-10; %35 KDA + %30 hasar payı + %20 KP + %15 görüş bileşimi
  - Hesap **ingestion'da bir kez** yapılır (`internal/enrich`, maç belgesinde `derived`
    bloğu); enrichment öncesi eski belgelerde resolver aynı formüle fallback yapar.
- **`subject.lp`** (maç başına LP etkisi): `lp_snapshots` serisinden çözülür ve ilk
  okumada maç belgesine gömülür (`lp.<puuid>`). Atıf KESİNDİR: maçı saran iki
  snapshot'ın wins+losses toplamı tam 1 fark etmeli — pencereye birden çok maç
  düşüyorsa ya da maç takip başlangıcından eskiyse kalıcı `ambiguous` işareti yazılır
  ve alan null döner. "Sonrası" snapshot henüz yoksa null döner ama sonraki
  okumalarda yeniden denenir. Tier/kademe değişiminde `diff` null, `promoted`/
  `demoted` set edilir.

### `matchRanks(matchId: ID!): [ParticipantRank!]!` — skorbord rank satırı

Katılımcıların **maç anındaki** rank'leri: her oyuncu için maç bitişinden önceki
son `lp_snapshots` kaydı (yoksa sonrasındaki ilk kayıt, o da yoksa güncel ladder
satırı). İlk çözümde sonuç maç belgesine `ranks` olarak gömülür — tekrar okuma
bedava. Derecesiz kuyruklar boş liste döner; sinyalsiz oyuncular listede yer
almaz (frontend `summonerLevel`'a düşer). Maç kartı expand edilince çağrılır.

### `leaderboard(region, queue, limit): [LeaderboardRow!]!`

Takip edilen ladder'ın en yüksek LP'li oyuncuları (Challenger→GM→Master
sırasıyla, `Store.TopLadder`). `gameName/tagLine` yalnızca players
koleksiyonunda bilinen (profili en az bir kez görüntülenmiş) oyuncularda dolu;
gerisi null döner — frontend maskeli puuid gösterir. Salt Mongo okuma.

### `player.ladderRank: LadderRank` — başlık sıralama satırı

Oyuncunun solo-queue konumu: tier > kademe > LP sıralamasıyla daha iyi
oyuncu sayısı + 1 (3 count sorgusu) ve toplam takip edilen oyuncu. Ladder
Platin+ kapsadığı için konum o havuz içindir; derecesiz/ladder dışı → null.

### `adSlots(keys: [String!]!): [AdSlot!]!` — public reklam alanları

Sitenin çekeceği uç. Yalnızca `enabled: true` VE tarih penceresi (startsAt/endsAt)
şu anı kapsayan slotlar döner. `kind: "image"` (imageUrl+linkUrl) veya `kind: "html"`
(ör. AdSense snippet'i). Yerleşim anahtarları frontend'de sabittir:
`home_top`, `home_bottom`, `profile_sidebar`, `profile_inline`, `champions_top`.

### `admin: Admin!` — dashboard sorguları (token zorunlu)

| Alan | Ne döndürür | Kaynak |
|---|---|---|
| `liveVisitors` | son 2 dk sinyal göndermiş oturum sayısı | Redis ZSET |
| `analytics(days)` | oturum sayısı, pageview, ort. süre (sn), sayfa/oturum | Mongo `web_sessions` aggregate |
| `topPages(days, limit)` | en çok gezilen path'ler | Mongo `web_pageviews` (path×gün sayaçları) |
| `queueStats` | bekleyen + işlenen iş sayısı | Redis LLEN |
| `adSlots` | TÜM slotlar (pasifler dahil) | Mongo `ad_slots` |
| `players(limit)` | en son güncellenen kayıtlı oyuncular | Mongo `players` |

### Eski (v1) alanlar — geriye uyumluluk

`summoner`, `matches(puuid, region, count)`, `liveGame(puuid, region)` aynen çalışır;
mevcut frontend bunları kullanıyor. Yeni geliştirme `player` ağacını kullanmalı.
`liveGame` Spectator-V5 ham JSON'u string döndürür (30 sn cache; maçta değilse null).

---

## Mutation

### `updateSummoner(gameName, tagLine, region): Summoner`

Zorla yenileme: Riot'tan profil + lig çeker, LP snapshot yazar, son 20 maç ID'sini
tarayıp **Mongo'da olmayanları** kuyruğa atar. **Sunucu taraflı 60 sn cooldown**
(Redis SETNX) — ihlalde `"update cooldown"` hatası döner. Maçlar birkaç saniye
içinde worker tarafından iner; frontend kısa gecikmeyle yeniden sorgular.

### Admin mutation'ları (token zorunlu)

| Mutation | İş |
|---|---|
| `adminUpsertAdSlot(input)` | reklam alanı oluştur/güncelle (tarihler RFC3339) |
| `adminDeleteAdSlot(key)` | reklam alanını sil |
| `adminTriggerUpdate(...)` | cooldown'suz manuel oyuncu güncelleme |
| `adminRequeueStuck` | processing'de takılı işleri kuyruğa geri al (dönen sayı = taşınan iş) |

---

## Analitik toplama: `POST /events`

Frontend'deki `AnalyticsBeacon` bileşeni gönderir; anonim (çerez yok, kişisel veri yok):

```json
{ "sessionId": "<localStorage'daki rastgele uuid>", "type": "pageview" | "heartbeat", "path": "/summoners/kr/..." }
```

- **pageview:** her route değişiminde → oturum pageview sayacı + path×gün sayacı artar
- **heartbeat:** sekme görünürken 30 sn'de bir → oturumun `lastSeen`'i güncellenir
- Her iki tip de Redis canlı ziyaretçi ZSET'ini tazeler (2 dk pencere)
- Oturum süresi = `lastSeen - firstSeen` → `analytics.avgDurationSec` buradan hesaplanır
- Yanıt her zaman `204`; 1 KB üstü gövde reddedilir

## LP snapshot mekanizması

İki kaynak `lp_snapshots` serisini besler:

1. **Profil yenilemesi** (`summoner` bayat okuma, `updateSummoner`, `adminTriggerUpdate`):
   kuyruk başına bir kayıt — son snapshot'la aynıysa atlanır (gürültü yok).
2. **Ladder crawler** (`SnapshotLadderChanges`): her League-EXP sayfasında, ladder'daki
   önceki durumla karşılaştırıp DEĞİŞEN oyunculara snapshot atar (upsert'ten ÖNCE okur).
   Apex 15 dk'da bir gözlendiği için tüm apex ladder'ın LP serisi kendiliğinden oluşur.

Snapshot'lar `wins`/`losses` taşır — maç-başına LP atfının kesinlik anahtarı bu:
iki snapshot arasında tam 1 oyun varsa fark o maça aittir. `lpHistory` bu seriyi
döndürür; `subject.lp` bu seriden çözülüp maç belgesine gömülür (yukarıya bak).

## MongoDB koleksiyonları

| Koleksiyon | İçerik |
|---|---|
| `players` | profil + lig girişleri (`updatedAt` tazelik kontrolü) |
| `matches` | **ham** Match-V5 payload (`data`) + indeks alanları + `derived` (ingestion metrikleri) + `lp` (LP atfı, lazy) |
| `lp_snapshots` | puuid × kuyruk × zaman → tier/rank/LP/wins/losses |
| `web_sessions` | oturum: firstSeen, lastSeen, pageviews |
| `web_pageviews` | path × gün → sayaç |
| `ad_slots` | reklam alanları |

## Planlanan (henüz yok)

- `leaderboard` — agregat düzlem; `Store.TopLadder` hazır, public query bekliyor
- Match-V5 **timeline** UI'ı (dakika bazlı altın grafiği) — `matchTimeline` query hazır
- Cursor sayfalama (`first/after`) — mobalytics'in yeni nesil deseni
