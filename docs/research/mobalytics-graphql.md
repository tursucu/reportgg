# Mobalytics GraphQL API — Yapı Araştırması

*Kaynak: mobalytics.gg'nin Wayback Machine'de arşivlenmiş sayfalarındaki (2025-12 / 2026-06 build'leri)
JS bundle'larından çıkarılan gerçek query/fragment metinleri ve SSR Apollo cache'i.
Site Cloudflare arkasında olduğundan canlı yakalama yapılamadı; metinler bundle'lardan verbatim alındı.*

- **Endpoint:** `https://app.mobalytics.gg/api/lol/graphql/v1/query` (tek endpoint, POST)
- İki veri düzlemi var: **CMS/statik** (`queryChampionsV1Contents` gibi `query*V1Contents` alanları —
  şampiyon meta, item, rün verisi) ve **oyun istatistikleri** (`lol { player ... }` ağacı).

---

## 1. Kök tasarım: oyun namespace'i + player objesi

Her şey `lol { ... }` namespace'i altında; oyuncu tek bir parametreli obje:

```graphql
lol {
  player(region: $region, tagLine: $tagLine, gameName: $gameName) {
    aId                    # hesap kimliği
    match(matchId: Int!)   # tek maç detayı
    championsMatchups(...) # şampiyon havuzu + matchup'lar
    challenges             # Riot Challenges
    recommendedChallenges(filter: {limit, skill})
  }
}
```

`Region` bir enum (NA, EUW, KR, TR...). Riot ID = `gameName` + `tagLine` ayrık argümanlar (bizimkiyle aynı).

## 2. Maç listesi vs maç detayı — iki fragment seviyesi

Liste görünümü `MatchFragment`, açılan detay `PostGameMatchFragment` kullanıyor;
katılımcı alanları `Base` + `Detailed` diye ikiye bölünmüş ve detay
`@include(if: $withMatchParticipantDetailed)` ile koşullu:

```graphql
fragment MatchFragment on LolMatch {
  matchId: id
  seasonId
  queue
  startedAt
  duration
  patch
  teams { ...MatchTeamFragment }
  subject { ...MatchSubjectFragment }        # "benim" katılımcım ayrı alan!
  participants { ...MatchParticipantFragment }
  avgTier { tier division }                  # maç ortalama tier'ı
  laneMatchup { championId }                 # koridor rakibi
}

fragment PostGameMatchFragment on LolMatch {
  matchId: id
  seasonId queue startedAt duration patch
  teams {
    ...MatchTeamFragment
    bans { turn championId }                 # ban listesi sıra bilgisiyle
  }
  subject { ...MatchSubjectFragment }
  participants {
    ...MatchParticipantBaseFragment
    ...MatchParticipantDetailedFragment
    cspm
    damageDealt
    damageTaken
    perks { IDs style subStyle }             # rün: ID listesi + 2 stil
  }
  highlights { ...MatchHighlightsFragment }  # öne çıkan anlar
}
```

### Katılımcı detay alanları (bizim için altın liste)

```graphql
fragment MatchParticipantDetailedFragment on LolMatchParticipant {
  mvpScore                 # kendi hesapladıkları maç içi skor (1-10)
  cs
  csDiff10                 # 10. dakika CS farkı (koridor rakibine göre!)
  kp                       # kill participation
  controlWardsPlaced
  farsightWardsPlaced
  sightWardsPlaced
  wardsCleared
  wardsPlaced              # ward'lar 5 ayrı metrik
  gold
  kda { k: kills  d: deaths  a: assists }   # KDA her yerde alt obje
  finalBuild               # item id listesi
  build { id type queue spells perks { IDs style subStyle } }
  rank { tier division }   # maç ANINDAKİ rank
  damageToChampions
  lp {                     # LP takibi — maç öncesi/sonrası!
    before { lp rank { tier division } promotionProgress }
    after  { lp rank { tier division } promotionProgress }
    lpDiff
    promoted
  }
}
```

## 3. Şampiyon havuzu — filtre/sıralama/sayfalama deseni

```graphql
query MyChampionsPoolQuery(
  $region: Region! $tagLine: String! $gameName: String!
  $cSeasonId: LolSeasonId  $cQueue: VirtualQueue  $cRolename: Rolename  $cChampionId: Int
  $skip: Int!  $top: Int = 10
  $cSortDirection: LolPlayerSort!  $cSortField: LolPlayerSortField!
  $mode: LolPlayerChampionMatchupType = Best
) {
  lol { player(...) {
    championsMatchups(
      filter: { seasonId: $cSeasonId, queue: $cQueue, rolename: $cRolename, championId: $cChampionId }
      sort:   { items: [{ sort: $cSortDirection, field: $cSortField }] }
      mode: $mode  top: $top  skip: $skip
    ) {
      filters {
        actual  { ... }    # uygulanmış filtreler
        options { ... }    # UI'ın çizeceği filtre SEÇENEKLERİ — sunucu söylüyor!
      }
      items { role championId wins looses kda { k d a } lp }
      hasNext              # offset sayfalamada "devamı var" bayrağı
    }
  }}
}
```

Champions sayfası varsayılan filtreleri (SSR store'dan): `rank: EmeraldPlus`,
`cSortField: GAMES`, `cSortDirection: DESC`, patch seçimi.

## 4. Arama

```graphql
query LolSearchQuery($region: Region!, $text: ID!, $withChampions: Boolean!) {
  search(region: $region, text: $text) {
    summoners { ...SummonerSearchResultFragment }
    champions @include(if: $withChampions) {
      champion { ...ChampionFragment }
      winRate
      pickRate
    }
  }
}
```

Tek arama ucu hem sihirdar hem şampiyon döndürüyor (Riftline tasarımındaki
"Summoners / Champions" gruplu arama paneliyle birebir örtüşüyor).

## 5. Statik/CMS verisi — chunk'lı toplu çekim

`LolCommonDataQuery` tek istekte tüm statik veriyi alıyor; 200'lük sayfalarla alias'lanmış:

```graphql
gameItemsChunk1: queryGameItemsV1Contents(top: 200, skip: 0)   { ... }
gameItemsChunk2: queryGameItemsV1Contents(top: 200, skip: 200) { ... }
...
champions: queryChampionsV1Contents(top: 200) { flatData { ...ChampionCommonFragment } }
perks: queryRunesV1Contents(top: 200) { ... }
seasons: querySeasonsV1Contents { ... }
gameState: queryGameStateDataV1Contents { flatData { currentPatch lastReleasedChampionSlug } }
```

Şampiyon CMS objesi örneği (SSR cache'ten):
`ChampionsV1DataFlatDto { slug, riotId, name, title, isInFreeRotation, type[] (rol), difficulty[] (renk+seviye) }`

## 6. Yeni nesil desenler (TFT sayfasından — LoL'e de geliyor)

```graphql
tft {
  profile(filter: $filter) {
    profile { ...TftProfileFragment }
    error {                          # HATA, veri yanında TİPLİ union olarak dönüyor
      ...TftErrorFragment
      ...TftInvalidParameterErrorFragment
      ...TftSummonerNotFoundErrorFragment
      ...TftNeedPremiumErrorFragment
    }
  }
}

# Sonsuz kaydırma: Relay tarzı cursor
matches(first: $first, after: $after) { ...TftMatchesInfiniteScrollFragment }
```

Ayrıca sayfa bölümleri `$withSummonerInfo: Boolean!` gibi bayraklarla `@include` ediliyor —
tek query, UI hangi bölümü gösterecekse onu istiyor.

---

## reportgg şeması için çıkarımlar

1. **`lol { player(...) }` kök objesi**: bizim düz `summoner/matches/liveGame` alanlarımızı
   `player` altında toplamak hem tutarlı hem genişleyebilir.
2. **`subject` alanı**: maçta "istenen oyuncunun katılımcısını" ayrıca döndürmek
   frontend'deki `participants.find(puuid)` aramasını bitirir.
3. **KDA alt objesi** `{k,d,a}` + `kp`, `cspm`, `csDiff10`, `mvpScore` gibi türetilmiş metrikler
   backend'de hesaplanmalı (ham Match-V5 payload'ımızda hepsinin ham verisi zaten var).
4. **LP before/after**: League-V4 anlık LP'yi maç zamanıyla eşleyerek üretilebilir —
   update anında LP snapshot'ı alıp matches'e bağlayacağız (op.gg'nin "+24 LP" özelliği).
5. **`hasNext` + `skip/top`** offset sayfalama (basit) veya `first/after` cursor (gelecek).
6. **Filtre `options`'ı sunucudan döndürmek**: UI filtre menülerini hardcode etmez.
7. **Tipli hata union'ı**: `SummonerNotFound` gibi hataları GraphQL error yerine
   data içinde döndürmek frontend'i basitleştirir.
8. **Perks yapısı** `{IDs, style, subStyle}` — rün gösterimi için bizim de saklamamız gereken minimum.
9. **Statik veri chunk'ları**: biz ddragon'u frontend'den çekiyoruz; alternatif olarak
   backend'de cache'leyip tek `commonData` query'siyle verebiliriz (patch sürümü sunucu kontrolünde olur).

## Yakalanan operasyon kataloğu

`LolSearchQuery, LolMatchDetailsQuery, MyChampionsPoolQuery, MyChampionsPoolSynergiesQuery,
LolPlayerChallengesQuery, LolChampionsListDynamicQuery, LolCommonDataQuery, LolGameItems,
LolGameItemsPageQuery, LolPerks, LolSummonerSpellBySlug, LolChampionAbilityBySlug,
PostGameStaticDataQuery, LolGpiChallengesListQuery, LolGpiWikiQuery, LolPremiumIntroPageQuery,
TftProfilePageQuery, TftProfilePageMoreMatchesQuery` (+ Deadlock/Destiny2/ZZZ eşdeğerleri —
çok oyunlu tek şema mimarisi).
