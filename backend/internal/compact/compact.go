// Package compact shrinks old raw Match-V5 payloads down to the fields the
// read path actually uses. A match becomes eligible once champion aggregates
// have consumed it (agg:true) and it is older than the retention window
// (~2 patches): from then on nothing ever reads the dropped fields — the
// challenges block alone is ~100+ fields per participant and dominates
// payload size. Derived metrics are computed from the full payload BEFORE
// pruning when the doc predates ingestion-time enrichment, so the read-path
// fallback is never needed on a compacted doc.
//
// The pruned payload keeps the exact BSON structure (metadata/info/teams/
// participants), so every existing reader works unchanged.
package compact

import (
	"context"
	"log"
	"time"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

const (
	batchSize    = 500
	loopInterval = 10 * time.Minute
)

type Service struct {
	store *storage.Store
	errs  *errlog.Logger
	after time.Duration // maç bitişi bundan eskiyse compact edilir
}

func New(store *storage.Store, errs *errlog.Logger, afterDays int) *Service {
	if afterDays < 1 {
		afterDays = 28
	}
	return &Service{store: store, errs: errs, after: time.Duration(afterDays) * 24 * time.Hour}
}

// Run drains the compaction backlog forever. One instance only.
func (s *Service) Run(ctx context.Context) {
	log.Printf("compact: starting (batch %d, matches older than %s, every %s when idle)",
		batchSize, s.after, loopInterval)
	var totalDocs, totalSaved int64
	for ctx.Err() == nil {
		n, saved, err := s.ProcessBatch(ctx)
		if err != nil {
			s.errs.Capture(ctx, "compact", "process_batch", err, nil)
		}
		totalDocs += int64(n)
		totalSaved += saved
		if n == batchSize {
			continue // backlog var, hemen devam
		}
		if totalDocs > 0 {
			log.Printf("compact: idle — toplam %d maç, ~%.1f MB kazanıldı", totalDocs, float64(totalSaved)/1e6)
			totalDocs, totalSaved = 0, 0
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(loopInterval):
		}
	}
}

// ProcessBatch compacts up to batchSize eligible matches and reports how many
// docs it touched and how many payload bytes were shed.
func (s *Service) ProcessBatch(ctx context.Context) (int, int64, error) {
	docs, err := s.store.CompactableMatches(ctx, time.Now().Add(-s.after), batchSize)
	if err != nil {
		return 0, 0, err
	}
	if len(docs) == 0 {
		return 0, 0, nil
	}

	var saved int64
	ups := make([]storage.CompactedUpdate, 0, len(docs))
	for _, doc := range docs {
		pruned, derived, err := Compress(doc)
		if err != nil {
			// Bozuk payload: veriye dokunma, bayrağı işaretle ki döngüye girmesin
			// (okuma yolu da bu belgeyi zaten çözemiyordur).
			s.errs.Capture(ctx, "compact", "compress", err, map[string]string{"matchId": doc.MatchID})
			ups = append(ups, storage.CompactedUpdate{MatchID: doc.MatchID})
			continue
		}
		saved += int64(len(doc.Data) - len(pruned))
		ups = append(ups, storage.CompactedUpdate{MatchID: doc.MatchID, Data: pruned, Derived: derived})
	}
	if err := s.store.ApplyCompaction(ctx, ups); err != nil {
		return 0, 0, err
	}
	return len(docs), saved, nil
}

// compactPayload is the whitelist: the union of every field the read path and
// the aggregate engine touch (see graph/resolver.go matchPayload, internal/
// aggregate matchPayload, storage MatchesPage/PlayerActivity), plus a few
// cheap scoreboard extras (multikills, early-surrender) worth keeping.
// Anything absent here is dropped forever for compacted matches.
type compactPayload struct {
	Metadata struct {
		MatchID string `bson:"matchId"`
	} `bson:"metadata"`
	Info struct {
		GameVersion      string        `bson:"gameVersion"`
		QueueID          int           `bson:"queueId"`
		GameDuration     int           `bson:"gameDuration"`
		GameEndTimestamp int64         `bson:"gameEndTimestamp"`
		Teams            []compactTeam `bson:"teams"`
		Participants     []compactPart `bson:"participants"`
	} `bson:"info"`
}

type objective struct {
	First bool `bson:"first"`
	Kills int  `bson:"kills"`
}

type compactTeam struct {
	TeamID int  `bson:"teamId"`
	Win    bool `bson:"win"`
	Bans   []struct {
		ChampionID int `bson:"championId"`
		PickTurn   int `bson:"pickTurn"`
	} `bson:"bans"`
	Objectives struct {
		Champion   objective `bson:"champion"`
		Tower      objective `bson:"tower"`
		Inhibitor  objective `bson:"inhibitor"`
		Baron      objective `bson:"baron"`
		Dragon     objective `bson:"dragon"`
		RiftHerald objective `bson:"riftHerald"`
	} `bson:"objectives"`
}

type compactPart struct {
	PUUID          string `bson:"puuid"`
	RiotIDGameName string `bson:"riotIdGameName"`
	RiotIDTagline  string `bson:"riotIdTagline"`
	ChampionName   string `bson:"championName"`
	ChampionID     int    `bson:"championId"`
	ChampLevel     int    `bson:"champLevel"`
	SummonerLevel  int    `bson:"summonerLevel"`
	TeamID         int    `bson:"teamId"`
	TeamPosition   string `bson:"teamPosition"`

	Kills                       int `bson:"kills"`
	Deaths                      int `bson:"deaths"`
	Assists                     int `bson:"assists"`
	TotalMinionsKilled          int `bson:"totalMinionsKilled"`
	NeutralMinionsKilled        int `bson:"neutralMinionsKilled"`
	GoldEarned                  int `bson:"goldEarned"`
	TotalDamageDealtToChampions int `bson:"totalDamageDealtToChampions"`
	TotalDamageTaken            int `bson:"totalDamageTaken"`
	VisionScore                 int `bson:"visionScore"`

	DoubleKills int `bson:"doubleKills"`
	TripleKills int `bson:"tripleKills"`
	QuadraKills int `bson:"quadraKills"`
	PentaKills  int `bson:"pentaKills"`

	Summoner1ID int `bson:"summoner1Id"`
	Summoner2ID int `bson:"summoner2Id"`
	Item0       int `bson:"item0"`
	Item1       int `bson:"item1"`
	Item2       int `bson:"item2"`
	Item3       int `bson:"item3"`
	Item4       int `bson:"item4"`
	Item5       int `bson:"item5"`
	Item6       int `bson:"item6"`

	Perks struct {
		StatPerks struct {
			Defense int `bson:"defense"`
			Flex    int `bson:"flex"`
			Offense int `bson:"offense"`
		} `bson:"statPerks"`
		Styles []struct {
			Description string `bson:"description"`
			Style       int    `bson:"style"`
			Selections  []struct {
				Perk int `bson:"perk"`
			} `bson:"selections"`
		} `bson:"styles"`
	} `bson:"perks"`

	Win                       bool `bson:"win"`
	GameEndedInEarlySurrender bool `bson:"gameEndedInEarlySurrender"`
}

// Compress prunes one match's payload to the whitelist. When the doc lacks the
// ingestion-time derived block, it is computed here from the FULL payload
// (challenges are needed for kp/csDiff10 and are about to be dropped); the
// returned map is nil when the doc already carries one.
func Compress(doc storage.MatchDoc) (bson.Raw, map[string]enrich.Derived, error) {
	var derived map[string]enrich.Derived
	if doc.Derived == nil {
		d, err := enrich.FromBSON(doc.Data)
		if err != nil {
			return nil, nil, err
		}
		derived = d
	}

	var p compactPayload
	if err := bson.Unmarshal(doc.Data, &p); err != nil {
		return nil, nil, err
	}
	pruned, err := bson.Marshal(p)
	if err != nil {
		return nil, nil, err
	}
	return pruned, derived, nil
}
