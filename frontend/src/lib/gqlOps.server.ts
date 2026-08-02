/**
 * Sunucu-taraflı GraphQL operasyon kayıt defteri.
 *
 * Sorgu GÖVDELERİ yalnızca burada yaşar; tarayıcı /api/gql'e sadece operasyon
 * ADI + değişken gönderir. Böylece şema/sorgu yapımız istemci bundle'ında ve
 * network sekmesinde görünmez (rakip analizi zorlaşır). Yeni istemci sorgusu
 * eklerken buraya kaydet, bileşende `op()` ile çağır — inline query yazma.
 *
 * Bu dosya yalnızca route handler'dan import edilir (server-only).
 */

const PROFILE_FIELDS = `puuid gameName tagLine region profileIconId summonerLevel updatedAt
  leagueEntries{queueType tier rank leaguePoints wins losses}`;

const CHAMP_STAT_FIELDS = `champion role games wins winrate pickrate banrate kda
  avgKills avgDeaths avgAssists cspm goldPerMin damagePerMin`;

const PARTICIPANT_FIELDS = `puuid gameName tagLine championName champLevel summonerLevel teamId teamPosition
  kills deaths assists cs goldEarned damageToChampions damageTaken visionScore items
  spell1Id spell2Id keystoneId subStyleId win`;

const MATCH_FIELDS = `matchId queueId gameDurationSec gameEndTs
  teams{teamId win championKills towerKills inhibitorKills baronKills dragonKills heraldKills}
  participants{${PARTICIPANT_FIELDS}}
  subject{${PARTICIPANT_FIELDS} kp cspm csDiff10 mvpScore
    phaseScore{laning mid late comeback total}
    lp{diff beforeLp beforeTier beforeRank afterLp afterTier afterRank promoted demoted}}`;

export const GQL_OPS: Record<string, string> = {
  // Parmak İzi + LP Reçetesi (profil DNA kartı)
  playerFingerprint: `query($g:String!,$t:String!,$r:String!){
    player(gameName:$g,tagLine:$t,region:$r){
      player{ fingerprint{ games archetype axes{key value} recipes{kind wrA wrB nA nB extra}
        benchmark{ tier role games axes{key value} } } }
    }
  }`,

  // Sitemap champions-vs.xml + vs sayfası iç linkleri: yüksek örneklemli çiftler.
  matchupPairs: `query($min:Int!,$per:Int!){
    matchupPairs(minGames:$min,perChamp:$per){champion opponent games}
  }`,

  // Profil ilk yükü: sunucu bileşeni (SSR/SEO) doğrudan bu gövdeyle çağırır.
  playerBootstrap: `query($g:String!,$t:String!,$r:String!,$top:Int!){
    player(gameName:$g,tagLine:$t,region:$r){
      error{code message}
      player{
        profile{${PROFILE_FIELDS}}
        ladderRank{position total}
        matches(skip:0,top:$top){hasNext items{${MATCH_FIELDS}}}
      }
    }
  }`,

  matchPage: `query($g:String!,$t:String!,$r:String!,$q:Int,$skip:Int!,$top:Int!){
    player(gameName:$g,tagLine:$t,region:$r){
      player{matches(queueId:$q,skip:$skip,top:$top){hasNext items{${MATCH_FIELDS}}}}
    }
  }`,

  updateSummoner: `mutation($g:String!,$t:String!,$r:String!){
    updateSummoner(gameName:$g,tagLine:$t,region:$r){${PROFILE_FIELDS}}
  }`,

  playerChampionStats: `query($g:String!,$t:String!,$r:String!,$q:Int){
    player(gameName:$g,tagLine:$t,region:$r){
      player{ championStats(queueId:$q){
        champion role games wins winrate avgKills avgDeaths avgAssists kda
        cspm goldPerMin damagePerMin visionPerGame avgCsDiff10 avgKp avgScore
        doubleKills tripleKills quadraKills pentaKills
      } }
    }
  }`,

  playerChampionMatchups: `query($g:String!,$t:String!,$r:String!,$c:String!,$q:Int,$role:String){
    player(gameName:$g,tagLine:$t,region:$r){
      player{ championMatchups(champion:$c,queueId:$q,role:$role){
        opponent role games wins winrate avgKills avgDeaths avgAssists kda
        cspm damagePerMin visionPerGame avgCsDiff10 avgScore
        doubleKills tripleKills quadraKills pentaKills
      } }
    }
  }`,

  // champions / tiers sayfaları (SSR ilk yük + istemci filtre değişimleri)
  championStatsPage: `query($tier:String!,$patch:String,$region:String!){
    patches
    championStats(queue:420,tier:$tier,patch:$patch,region:$region){
      patch tier totalMatches updatedAt
      items{${CHAMP_STAT_FIELDS} counters{opponent role games winrate}}
    }
  }`,

  championDetailPage: `query($champ:String!,$tier:String!,$patch:String,$region:String!,$role:String){
    patches
    championDetail(champion:$champ,queue:420,tier:$tier,patch:$patch,region:$region,role:$role){
      champion patch tier totalMatches
      roles{${CHAMP_STAT_FIELDS}}
      items{itemId games wins}
      runes{keystone subStyle games wins}
      spells{spell1 spell2 games wins}
      perks{perk games wins}
      builds{items games wins}
      matchups{opponent role games wins winrate}
      topPlayers{puuid gameName tagLine region tier games wins winrate}
      timelineGames
      skillLevels{level slot games}
      maxOrders{slots games}
      starterItems{itemId games wins}
      itemTimings{itemId count avgSec}
      buildOrders{items games wins}
      itemSlots{slot itemId games wins}
    }
    championStats(queue:420,tier:$tier,patch:$patch,region:$region){
      items{champion role games winrate pickrate}
    }
  }`,

  // Top-players seçimi: oyuncunun o şampiyondaki alışkanlık build'i
  playerChampionBuild: `query($p:String!,$c:String!){
    playerChampionBuild(puuid:$p,champion:$c){
      games wins spell1 spell2 starters
      skillLevels{level slot games}
      runePage{primaryStyle primary subStyle secondary}
      shards{offense flex defense}
      items{itemId games wins}
    }
  }`,

  leaderboardTop: `query($r:String!,$n:Int!){
    leaderboard(region:$r,limit:$n){
      position puuid gameName tagLine tier division leaguePoints wins losses
    }
  }`,

  // Şampiyon leaderboard'ı (/lol/leaderboard/champions/<ad>) — player_champion_stats
  // sezon satırlarından; championDetail.topPlayers ile aynı agregat, uzun hali.
  championLeaderboard: `query($c:String!,$n:Int!){
    championLeaderboard(champion:$c,limit:$n){
      puuid gameName tagLine region tier games wins winrate
      avgKills avgDeaths avgAssists kda
    }
  }`,

  // Anlık arama (yazarken öneri) — kendi oyuncu veritabanımızdan, Riot'a
  // istek YOK. Her tuş vuruşunda değil, debounce'lu çağrılır (SmartSearch).
  searchPlayers: `query($q:String!,$r:String,$n:Int!){
    searchPlayers(query:$q,region:$r,limit:$n){
      puuid gameName tagLine region profileIconId summonerLevel tier division leaguePoints
    }
  }`,

  // Blog: panelden yazılan yayımlanmış içerik (statik yazılarla birleştirilir,
  // lib/blog/source.ts). Tek sorgu hem index'i hem detayı besler — yazı sayısı
  // küçük, ayrı slug sorgusu ek gecikmeden başka bir şey getirmez.
  blogPosts: `query{
    blogPosts{ slug title description date updated tags minutes cover blocks published }
  }`,

  // profil bileşenleri
  matchRanks: `query($id:ID!){matchRanks(matchId:$id){puuid tier division leaguePoints}}`,

  profileInsights: `query($g:String!,$t:String!,$r:String!){
    player(gameName:$g,tagLine:$t,region:$r){
      player{
        matches(queueId:420,skip:0,top:50){items{matchId
          subject{championName win lp{diff beforeLp beforeTier beforeRank afterLp afterTier afterRank promoted demoted}}}}
        activity(days:120){date games wins durationSec}
      }
    }
  }`,

  lpGains: `query($g:String!,$t:String!,$r:String!){
    player(gameName:$g,tagLine:$t,region:$r){
      player{matches(queueId:420,skip:0,top:100){items{matchId gameEndTs
        subject{championName win lp{diff beforeLp beforeTier beforeRank afterLp afterTier afterRank promoted demoted}}}}}
    }
  }`,
};
