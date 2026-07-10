package compact

import (
	"encoding/json"
	"testing"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

// rawSample mimics a Match-V5 payload: the whitelist fields plus the bulky
// blocks compaction must drop (challenges, pings, perk vars, metadata list).
const rawSample = `{
  "metadata": {"matchId": "TR1_123", "participants": ["p1", "p2"], "dataVersion": "2"},
  "info": {
    "gameVersion": "16.13.596.7996",
    "queueId": 420,
    "gameDuration": 1800,
    "gameEndTimestamp": 1751000000000,
    "gameCreation": 1750999000000,
    "gameMode": "CLASSIC",
    "tournamentCode": "",
    "teams": [
      {"teamId": 100, "win": true,
       "bans": [{"championId": 266, "pickTurn": 1}],
       "objectives": {
         "champion": {"first": true, "kills": 30},
         "tower": {"first": false, "kills": 9},
         "inhibitor": {"first": false, "kills": 2},
         "baron": {"first": true, "kills": 1},
         "dragon": {"first": false, "kills": 3},
         "riftHerald": {"first": true, "kills": 1},
         "horde": {"first": false, "kills": 4}
       }}
    ],
    "participants": [
      {"puuid": "p1", "riotIdGameName": "Hide on bush", "riotIdTagline": "KR1",
       "championName": "Ahri", "championId": 103, "champLevel": 18, "summonerLevel": 500,
       "teamId": 100, "teamPosition": "MIDDLE",
       "kills": 10, "deaths": 2, "assists": 8,
       "totalMinionsKilled": 200, "neutralMinionsKilled": 20,
       "goldEarned": 15000, "totalDamageDealtToChampions": 30000,
       "totalDamageTaken": 18000, "visionScore": 25,
       "doubleKills": 2, "tripleKills": 1, "quadraKills": 0, "pentaKills": 0,
       "summoner1Id": 4, "summoner2Id": 14,
       "item0": 1, "item1": 2, "item2": 3, "item3": 4, "item4": 5, "item5": 6, "item6": 7,
       "perks": {
         "statPerks": {"defense": 5002, "flex": 5008, "offense": 5005},
         "styles": [
           {"description": "primaryStyle", "style": 8100,
            "selections": [{"perk": 8112, "var1": 1000, "var2": 0, "var3": 0}]},
           {"description": "subStyle", "style": 8300,
            "selections": [{"perk": 8345, "var1": 3, "var2": 0, "var3": 0}]}
         ]
       },
       "win": true, "gameEndedInEarlySurrender": false,
       "challenges": {"killParticipation": 0.6, "laneMinionsFirst10Minutes": 80,
                      "damagePerMinute": 1000.5, "soloKills": 3, "abilityUses": 250},
       "allInPings": 4, "assistMePings": 2, "totalAllyJungleMinionsKilled": 12}
    ]
  }
}`

func docFromJSON(t *testing.T, raw string, derived map[string]enrich.Derived) storage.MatchDoc {
	t.Helper()
	var data bson.Raw
	if err := bson.UnmarshalExtJSON(json.RawMessage(raw), false, &data); err != nil {
		t.Fatalf("sample payload: %v", err)
	}
	return storage.MatchDoc{MatchID: "TR1_123", Data: data, Derived: derived}
}

func TestCompressKeepsReadPathFields(t *testing.T) {
	doc := docFromJSON(t, rawSample, map[string]enrich.Derived{"p1": {Cspm: 7.3}})

	pruned, derived, err := Compress(doc)
	if err != nil {
		t.Fatalf("Compress: %v", err)
	}
	if derived != nil {
		t.Error("doc already had derived; Compress must not recompute it")
	}
	if len(pruned) >= len(doc.Data) {
		t.Errorf("pruned payload no smaller: %d → %d bytes", len(doc.Data), len(pruned))
	}

	// Decode the pruned payload with the same shapes the readers use.
	var p compactPayload
	if err := bson.Unmarshal(pruned, &p); err != nil {
		t.Fatalf("unmarshal pruned: %v", err)
	}
	if p.Metadata.MatchID != "TR1_123" {
		t.Errorf("matchId = %q", p.Metadata.MatchID)
	}
	if p.Info.QueueID != 420 || p.Info.GameDuration != 1800 ||
		p.Info.GameEndTimestamp != 1751000000000 || p.Info.GameVersion != "16.13.596.7996" {
		t.Errorf("info fields mangled: %+v", p.Info)
	}
	team := p.Info.Teams[0]
	if !team.Win || team.Objectives.Dragon.Kills != 3 || !team.Objectives.Baron.First ||
		len(team.Bans) != 1 || team.Bans[0].ChampionID != 266 {
		t.Errorf("team fields mangled: %+v", team)
	}
	pp := p.Info.Participants[0]
	if pp.PUUID != "p1" || pp.ChampionName != "Ahri" || pp.ChampionID != 103 ||
		pp.SummonerLevel != 500 || pp.TotalDamageTaken != 18000 || pp.Item6 != 7 ||
		pp.Summoner2ID != 14 || pp.TripleKills != 1 || !pp.Win {
		t.Errorf("participant fields mangled: %+v", pp)
	}
	if len(pp.Perks.Styles) != 2 || pp.Perks.Styles[0].Selections[0].Perk != 8112 ||
		pp.Perks.Styles[1].Style != 8300 || pp.Perks.StatPerks.Offense != 5005 {
		t.Errorf("perks mangled: %+v", pp.Perks)
	}

	// The bulky blocks must be gone.
	for _, path := range [][]string{
		{"info", "participants", "0", "challenges"},
		{"info", "participants", "0", "allInPings"},
		{"info", "participants", "0", "perks", "styles", "0", "selections", "0", "var1"},
		{"metadata", "participants"},
		{"info", "gameCreation"},
		{"info", "teams", "0", "objectives", "horde"},
	} {
		if v, err := bson.Raw(pruned).LookupErr(path...); err == nil {
			t.Errorf("%v survived compaction: %v", path, v)
		}
	}
}

func TestCompressComputesMissingDerived(t *testing.T) {
	doc := docFromJSON(t, rawSample, nil) // enrichment öncesi eski belge

	_, derived, err := Compress(doc)
	if err != nil {
		t.Fatalf("Compress: %v", err)
	}
	if derived == nil {
		t.Fatal("derived not computed for pre-enrichment doc")
	}
	d, ok := derived["p1"]
	if !ok {
		t.Fatal("no derived entry for p1")
	}
	// kp Riot'un kendi değerinden gelmeli (challenges compact'te düşse de
	// hesap orijinal payload üzerinden yapılır).
	if d.Kp == nil || *d.Kp != 0.6 {
		t.Errorf("kp = %v, want 0.6", d.Kp)
	}
	if d.Cspm != 7.3 { // 220 cs / 30 dk
		t.Errorf("cspm = %v, want 7.3", d.Cspm)
	}
}
