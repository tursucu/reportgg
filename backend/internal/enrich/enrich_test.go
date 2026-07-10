package enrich

import (
	"encoding/json"
	"testing"

	"go.mongodb.org/mongo-driver/bson"
)

// two-participant match: mid laners on opposite teams, 30 min game
const sampleMatch = `{
  "info": {
    "gameDuration": 1800,
    "participants": [
      {
        "puuid": "p1", "teamId": 100, "teamPosition": "MIDDLE",
        "kills": 10, "deaths": 2, "assists": 8,
        "totalMinionsKilled": 200, "neutralMinionsKilled": 40,
        "totalDamageDealtToChampions": 30000, "visionScore": 20,
        "challenges": {"killParticipation": 0.75, "laneMinionsFirst10Minutes": 80}
      },
      {
        "puuid": "p2", "teamId": 200, "teamPosition": "MIDDLE",
        "kills": 3, "deaths": 10, "assists": 2,
        "totalMinionsKilled": 150, "neutralMinionsKilled": 10,
        "totalDamageDealtToChampions": 15000, "visionScore": 10,
        "challenges": {"killParticipation": 0, "laneMinionsFirst10Minutes": 65}
      }
    ]
  }
}`

func TestFromJSON(t *testing.T) {
	d, err := FromJSON(json.RawMessage(sampleMatch))
	if err != nil {
		t.Fatal(err)
	}
	p1, ok := d["p1"]
	if !ok {
		t.Fatal("p1 missing from derived map")
	}

	if p1.Cspm != 8.0 { // 240 cs / 30 min
		t.Errorf("cspm = %v, want 8.0", p1.Cspm)
	}
	if p1.Kp == nil || *p1.Kp != 0.75 {
		t.Errorf("kp = %v, want 0.75 (from challenges)", p1.Kp)
	}
	if p1.CsDiff10 == nil || *p1.CsDiff10 != 15 { // 80 - 65
		t.Errorf("csDiff10 = %v, want 15", p1.CsDiff10)
	}
	// p1 tops damage and vision, kda 18/2=9 capped → mvp near ceiling
	if p1.MvpScore < 9 || p1.MvpScore > 10 {
		t.Errorf("mvpScore = %v, want in [9,10]", p1.MvpScore)
	}

	// p2: no challenges kp → fallback (k+a)/team kills = 5/3
	p2 := d["p2"]
	if p2.Kp == nil || *p2.Kp < 1.6 || *p2.Kp > 1.7 {
		t.Errorf("p2 kp = %v, want ≈5/3 fallback", p2.Kp)
	}
	if p2.CsDiff10 == nil || *p2.CsDiff10 != -15 {
		t.Errorf("p2 csDiff10 = %v, want -15", p2.CsDiff10)
	}
}

// The BSON fallback path must produce identical numbers to the JSON path.
func TestFromBSONMatchesJSON(t *testing.T) {
	fromJSON, err := FromJSON(json.RawMessage(sampleMatch))
	if err != nil {
		t.Fatal(err)
	}
	var raw bson.Raw
	if err := bson.UnmarshalExtJSON([]byte(sampleMatch), false, &raw); err != nil {
		t.Fatal(err)
	}
	fromBSON, err := FromBSON(raw)
	if err != nil {
		t.Fatal(err)
	}
	for puuid, j := range fromJSON {
		b := fromBSON[puuid]
		if j.Cspm != b.Cspm || j.MvpScore != b.MvpScore ||
			(j.Kp == nil) != (b.Kp == nil) || (j.Kp != nil && *j.Kp != *b.Kp) ||
			(j.CsDiff10 == nil) != (b.CsDiff10 == nil) ||
			(j.CsDiff10 != nil && *j.CsDiff10 != *b.CsDiff10) {
			t.Errorf("%s: bson %+v != json %+v", puuid, b, j)
		}
	}
}
