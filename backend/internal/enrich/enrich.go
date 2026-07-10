// Package enrich computes derived per-participant metrics (kp, cspm, csDiff10,
// mvpScore) from a raw Match-V5 payload. It runs once at ingestion so readers
// never recompute; resolvers fall back to it for matches stored before the
// derived block existed.
package enrich

import (
	"encoding/json"
	"math"

	"go.mongodb.org/mongo-driver/bson"
)

// Derived holds one participant's ingestion-time computed metrics.
type Derived struct {
	Kp       *float64 `bson:"kp,omitempty" json:"kp,omitempty"`
	Cspm     float64  `bson:"cspm" json:"cspm"`
	CsDiff10 *float64 `bson:"csDiff10,omitempty" json:"csDiff10,omitempty"`
	MvpScore float64  `bson:"mvp" json:"mvp"`
}

// payload is the slice of Match-V5 the metric formulas need. Dual tags let the
// same struct decode from Riot JSON (ingestion) and stored BSON (fallback).
type payload struct {
	Info struct {
		GameDuration int           `json:"gameDuration" bson:"gameDuration"`
		Participants []participant `json:"participants" bson:"participants"`
	} `json:"info" bson:"info"`
}

type participant struct {
	PUUID                       string `json:"puuid" bson:"puuid"`
	TeamID                      int    `json:"teamId" bson:"teamId"`
	TeamPosition                string `json:"teamPosition" bson:"teamPosition"`
	Kills                       int    `json:"kills" bson:"kills"`
	Deaths                      int    `json:"deaths" bson:"deaths"`
	Assists                     int    `json:"assists" bson:"assists"`
	TotalMinionsKilled          int    `json:"totalMinionsKilled" bson:"totalMinionsKilled"`
	NeutralMinionsKilled        int    `json:"neutralMinionsKilled" bson:"neutralMinionsKilled"`
	TotalDamageDealtToChampions int    `json:"totalDamageDealtToChampions" bson:"totalDamageDealtToChampions"`
	VisionScore                 int    `json:"visionScore" bson:"visionScore"`
	Challenges                  struct {
		KillParticipation         float64 `json:"killParticipation" bson:"killParticipation"`
		LaneMinionsFirst10Minutes float64 `json:"laneMinionsFirst10Minutes" bson:"laneMinionsFirst10Minutes"`
	} `json:"challenges" bson:"challenges"`
}

// FromJSON computes derived metrics for every participant of a raw Riot payload.
func FromJSON(raw json.RawMessage) (map[string]Derived, error) {
	var p payload
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, err
	}
	return compute(p), nil
}

// FromBSON is the read-path fallback for matches ingested before enrichment.
func FromBSON(raw bson.Raw) (map[string]Derived, error) {
	var p payload
	if err := bson.Unmarshal(raw, &p); err != nil {
		return nil, err
	}
	return compute(p), nil
}

func compute(p payload) map[string]Derived {
	durMin := math.Max(1, float64(p.Info.GameDuration)/60)

	teamKills := map[int]int{}
	maxDamage, maxVision := 1, 1
	laneCs := map[string]float64{} // team|position → laneMinions10
	for _, pp := range p.Info.Participants {
		teamKills[pp.TeamID] += pp.Kills
		if pp.TotalDamageDealtToChampions > maxDamage {
			maxDamage = pp.TotalDamageDealtToChampions
		}
		if pp.VisionScore > maxVision {
			maxVision = pp.VisionScore
		}
		if pp.TeamPosition != "" {
			laneCs[laneKey(pp.TeamID, pp.TeamPosition)] = pp.Challenges.LaneMinionsFirst10Minutes
		}
	}

	out := make(map[string]Derived, len(p.Info.Participants))
	for _, pp := range p.Info.Participants {
		cs := pp.TotalMinionsKilled + pp.NeutralMinionsKilled

		// kp: Riot's own number when present, else (k+a)/team kills
		var kp *float64
		if pp.Challenges.KillParticipation > 0 {
			v := pp.Challenges.KillParticipation
			kp = &v
		} else if tk := teamKills[pp.TeamID]; tk > 0 {
			v := float64(pp.Kills+pp.Assists) / float64(tk)
			kp = &v
		}

		var csDiff10 *float64
		if pp.TeamPosition != "" {
			otherTeam := 100
			if pp.TeamID == 100 {
				otherTeam = 200
			}
			if opp, ok := laneCs[laneKey(otherTeam, pp.TeamPosition)]; ok {
				v := pp.Challenges.LaneMinionsFirst10Minutes - opp
				csDiff10 = &v
			}
		}

		// mvpScore 1-10: KDA + damage share + KP + vision blend
		kdaScore := math.Min(1, (float64(pp.Kills)+float64(pp.Assists))/(3*math.Max(1, float64(pp.Deaths)))/2)
		dmgScore := float64(pp.TotalDamageDealtToChampions) / float64(maxDamage)
		visScore := float64(pp.VisionScore) / float64(maxVision)
		kpScore := 0.0
		if kp != nil {
			kpScore = *kp
		}
		mvp := 1 + 9*(0.35*kdaScore+0.3*dmgScore+0.2*kpScore+0.15*visScore)

		out[pp.PUUID] = Derived{
			Kp:       kp,
			Cspm:     math.Round(float64(cs)/durMin*10) / 10,
			CsDiff10: csDiff10,
			MvpScore: math.Round(mvp*10) / 10,
		}
	}
	return out
}

func laneKey(teamID int, pos string) string {
	if teamID == 100 {
		return "A|" + pos
	}
	return "B|" + pos
}
