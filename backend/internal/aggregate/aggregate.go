// Package aggregate folds raw Match-V5 payloads into per-champion statistics —
// the data source for champions / tier list pages. It runs incrementally: a
// background loop picks up matches flagged agg:false, updates the aggregate
// collections, then marks them processed. Aggregates survive raw-match
// compaction: once a match is folded in, its payload is no longer needed here.
//
// Collections (all keyed by patch|queue|tier so old patches age out naturally):
//   champion_stats    one doc per patch|queue|tier|champion|role — games, wins,
//                     kda/cs/gold/dmg sums, item/rune/spell counters.
//                     Special rows: role "_BAN" (ban counts) and the
//                     champion "_TOTAL" row (match count denominator).
//   champion_matchups one doc per patch|queue|role|champA|champB (A<B), with
//                     games + winsA. Tiers combined to bound cardinality.
//   champion_ids      championId → name map, learned from participants.
package aggregate

import (
	"context"
	"fmt"
	"log"
	"sort"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

const (
	batchSize    = 500
	loopInterval = 2 * time.Minute
)

// aggQueues are the queues worth aggregating (ranked solo + flex).
var aggQueues = map[int]bool{420: true, 440: true}

var tierOrder = []string{"IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"}

func tierOrdinal(t string) int {
	for i, name := range tierOrder {
		if name == t {
			return i
		}
	}
	return -1
}

type Service struct {
	store     *storage.Store
	errs      *errlog.Logger
	stats     *mongo.Collection
	matchups  *mongo.Collection
	champIDs  *mongo.Collection
	meta      *mongo.Collection // agg_meta: lastRun timestamp'i (champions "Last updated")
	pstats    *mongo.Collection // player_champion_stats (kariyer, oyuncu başına)
	pmatchups *mongo.Collection // player_matchups (oyuncunun şampiyonu vs rakip)
}

func New(ctx context.Context, store *storage.Store, errs *errlog.Logger) (*Service, error) {
	db := store.Database()
	s := &Service{
		store:     store,
		errs:      errs,
		stats:     db.Collection("champion_stats"),
		matchups:  db.Collection("champion_matchups"),
		champIDs:  db.Collection("champion_ids"),
		meta:      db.Collection("agg_meta"),
		pstats:    db.Collection("player_champion_stats"),
		pmatchups: db.Collection("player_matchups"),
	}
	// Player career reads: all rows of one player (optionally one queue/champ).
	_, err := s.pstats.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "puuid", Value: 1}, {Key: "queue", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	// Champion detail "Top players": one champion's rows across all players.
	_, err = s.pstats.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{
			{Key: "champ", Value: 1}, {Key: "queue", Value: 1},
			{Key: "season", Value: 1}, {Key: "games", Value: -1},
		},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.pmatchups.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "puuid", Value: 1}, {Key: "queue", Value: 1}, {Key: "champ", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.stats.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{
			{Key: "patch", Value: 1}, {Key: "queue", Value: 1},
			{Key: "tier", Value: 1}, {Key: "region", Value: 1}, {Key: "champ", Value: 1},
		},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.matchups.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "patch", Value: 1}, {Key: "queue", Value: 1}, {Key: "champA", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.matchups.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "patch", Value: 1}, {Key: "queue", Value: 1}, {Key: "champB", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	return s, nil
}

// Run drains the agg:false backlog forever. One instance only (like the crawler).
func (s *Service) Run(ctx context.Context) {
	log.Printf("aggregate: starting (batch %d, every %s when idle)", batchSize, loopInterval)
	for ctx.Err() == nil {
		n, err := s.ProcessBatch(ctx)
		if err != nil {
			s.errs.Capture(ctx, "aggregate", "process_batch", err, nil)
		}
		if n == batchSize {
			continue // backlog var, hemen devam
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(loopInterval):
		}
	}
}

// ProcessBatch folds up to batchSize unprocessed matches into the aggregates.
func (s *Service) ProcessBatch(ctx context.Context) (int, error) {
	docs, err := s.store.UnaggregatedMatches(ctx, batchSize)
	if err != nil {
		return 0, err
	}
	if len(docs) == 0 {
		return 0, nil
	}

	incs := make(map[string]bson.M)      // champion_stats _id → $inc doc
	muIncs := make(map[string]bson.M)    // champion_matchups _id → $inc doc
	champNames := make(map[int]string)   // learned championId → name
	done := make([]string, 0, len(docs)) // processed match ids (incl. skipped)

	for _, doc := range docs {
		done = append(done, doc.MatchID)
		if err := s.foldMatch(ctx, doc, incs, muIncs, champNames); err != nil {
			// Bozuk payload: logla ve işlenmiş say — sonsuz döngüye girmesin.
			s.errs.Capture(ctx, "aggregate", "fold_match", err, map[string]string{"matchId": doc.MatchID})
		}
	}

	if err := s.flush(ctx, s.stats, incs); err != nil {
		return 0, err
	}
	if err := s.flush(ctx, s.matchups, muIncs); err != nil {
		return 0, err
	}
	if err := s.storeChampIDs(ctx, champNames); err != nil {
		return 0, err
	}
	if err := s.store.MarkAggregated(ctx, done); err != nil {
		return 0, err
	}
	// Champions sayfasındaki "Last updated" bu damgayı okur.
	_, err = s.meta.UpdateOne(ctx,
		bson.M{"_id": "champion_stats"},
		bson.M{"$set": bson.M{"ts": time.Now()}},
		options.Update().SetUpsert(true))
	if err != nil {
		return 0, err
	}
	return len(docs), nil
}

// LastAggregatedAt returns when the champion aggregates last advanced
// (zero time if never).
func (s *Service) LastAggregatedAt(ctx context.Context) (time.Time, error) {
	var doc struct {
		TS time.Time `bson:"ts"`
	}
	err := s.meta.FindOne(ctx, bson.M{"_id": "champion_stats"}).Decode(&doc)
	if err == mongo.ErrNoDocuments {
		return time.Time{}, nil
	}
	return doc.TS, err
}

// matchPayload is the slice of Match-V5 we aggregate over (bson tags: the raw
// payload is stored as BSON verbatim).
type matchPayload struct {
	Info struct {
		GameVersion  string `bson:"gameVersion"`
		QueueID      int    `bson:"queueId"`
		GameDuration int64  `bson:"gameDuration"`
		Teams        []struct {
			TeamID int `bson:"teamId"`
			Bans   []struct {
				ChampionID int `bson:"championId"`
			} `bson:"bans"`
		} `bson:"teams"`
		Participants []aggParticipant `bson:"participants"`
	} `bson:"info"`
}

// aggParticipant is the participant slice both aggregate engines read
// (champion meta + player career). Compacted docs retain every field here.
type aggParticipant struct {
	PUUID                       string `bson:"puuid"`
	ChampionName                string `bson:"championName"`
	ChampionID                  int    `bson:"championId"`
	TeamPosition                string `bson:"teamPosition"`
	TeamID                      int    `bson:"teamId"`
	Win                         bool   `bson:"win"`
	Kills                       int    `bson:"kills"`
	Deaths                      int    `bson:"deaths"`
	Assists                     int    `bson:"assists"`
	TotalMinionsKilled          int    `bson:"totalMinionsKilled"`
	NeutralMinionsKilled        int    `bson:"neutralMinionsKilled"`
	GoldEarned                  int    `bson:"goldEarned"`
	TotalDamageDealtToChampions int    `bson:"totalDamageDealtToChampions"`
	VisionScore                 int    `bson:"visionScore"`
	DoubleKills                 int    `bson:"doubleKills"`
	TripleKills                 int    `bson:"tripleKills"`
	QuadraKills                 int    `bson:"quadraKills"`
	PentaKills                  int    `bson:"pentaKills"`
	Item0                       int    `bson:"item0"`
	Item1                       int    `bson:"item1"`
	Item2                       int    `bson:"item2"`
	Item3                       int    `bson:"item3"`
	Item4                       int    `bson:"item4"`
	Item5                       int    `bson:"item5"`
	Summoner1ID                 int    `bson:"summoner1Id"`
	Summoner2ID                 int    `bson:"summoner2Id"`
	Perks                       struct {
		StatPerks struct {
			Defense int `bson:"defense"`
			Flex    int `bson:"flex"`
			Offense int `bson:"offense"`
		} `bson:"statPerks"`
		Styles []struct {
			Style      int `bson:"style"`
			Selections []struct {
				Perk int `bson:"perk"`
			} `bson:"selections"`
		} `bson:"styles"`
	} `bson:"perks"`
}

// Patch reduces "16.13.596.7996" to "16.13".
func patchOf(gameVersion string) string {
	parts := strings.SplitN(gameVersion, ".", 3)
	if len(parts) < 2 {
		return gameVersion
	}
	return parts[0] + "." + parts[1]
}

// platformOf derives the platform from a match id ("TR1_123..." → "tr1").
func platformOf(matchID string) string {
	if i := strings.IndexByte(matchID, '_'); i > 0 {
		return strings.ToLower(matchID[:i])
	}
	return "unknown"
}

func (s *Service) foldMatch(ctx context.Context, doc storage.MatchDoc, incs, muIncs map[string]bson.M, champNames map[int]string) error {
	var m matchPayload
	if err := bson.Unmarshal(doc.Data, &m); err != nil {
		return fmt.Errorf("unmarshal: %w", err)
	}
	if !aggQueues[m.Info.QueueID] || m.Info.GameDuration < 300 {
		return nil // aram/arena/remake: agregata girmez
	}
	patch := patchOf(m.Info.GameVersion)
	queue := m.Info.QueueID
	tier := s.matchTier(ctx, doc.Participants)
	region := platformOf(doc.MatchID)

	inc := func(id string, field string, by int64) {
		d, ok := incs[id]
		if !ok {
			d = bson.M{}
			incs[id] = d
		}
		if cur, ok := d[field]; ok {
			d[field] = cur.(int64) + by
		} else {
			d[field] = by
		}
	}

	prefix := fmt.Sprintf("%s|%d|%s|%s|", patch, queue, tier, region)

	// Denominator: one row per bucket counting matches.
	inc(prefix+"_TOTAL|_TOTAL", "games", 1)

	// Bans (by championId; names resolved via champion_ids at query time).
	for _, t := range m.Info.Teams {
		for _, b := range t.Bans {
			if b.ChampionID <= 0 {
				continue
			}
			inc(fmt.Sprintf("%sid:%d|_BAN", prefix, b.ChampionID), "games", 1)
		}
	}

	type pick struct {
		champ string
		role  string
		win   bool
		team  int
	}
	picks := make([]pick, 0, 10)

	dur := m.Info.GameDuration // seconds
	for _, p := range m.Info.Participants {
		if p.ChampionName == "" {
			continue
		}
		champNames[p.ChampionID] = p.ChampionName
		role := p.TeamPosition
		if role == "" {
			role = "UNKNOWN"
		}
		id := prefix + p.ChampionName + "|" + role
		inc(id, "games", 1)
		if p.Win {
			inc(id, "wins", 1)
		}
		inc(id, "k", int64(p.Kills))
		inc(id, "d", int64(p.Deaths))
		inc(id, "a", int64(p.Assists))
		inc(id, "cs", int64(p.TotalMinionsKilled+p.NeutralMinionsKilled))
		inc(id, "gold", int64(p.GoldEarned))
		inc(id, "dmg", int64(p.TotalDamageDealtToChampions))
		inc(id, "durSec", dur)

		// Final build items (slot 0-5), keystone + secondary style, spell pair.
		for _, item := range []int{p.Item0, p.Item1, p.Item2, p.Item3, p.Item4, p.Item5} {
			if item <= 0 {
				continue
			}
			inc(id, fmt.Sprintf("items.%d.g", item), 1)
			if p.Win {
				inc(id, fmt.Sprintf("items.%d.w", item), 1)
			}
		}
		if len(m.Info.Participants) > 0 && len(p.Perks.Styles) > 0 && len(p.Perks.Styles[0].Selections) > 0 {
			key := p.Perks.Styles[0].Selections[0].Perk
			sub := 0
			if len(p.Perks.Styles) > 1 {
				sub = p.Perks.Styles[1].Style
			}
			inc(id, fmt.Sprintf("runes.%d_%d.g", key, sub), 1)
			if p.Win {
				inc(id, fmt.Sprintf("runes.%d_%d.w", key, sub), 1)
			}
		}
		// Tekil rün seçimleri (keystone dahil primary 4 + secondary 2): rün
		// ağacı görünümündeki rün-başına WR/PR bunlardan okunur.
		for _, st := range p.Perks.Styles {
			for _, sel := range st.Selections {
				if sel.Perk <= 0 {
					continue
				}
				inc(id, fmt.Sprintf("perks.%d.g", sel.Perk), 1)
				if p.Win {
					inc(id, fmt.Sprintf("perks.%d.w", sel.Perk), 1)
				}
			}
		}
		// Tam rün SAYFASI kombosu + stat shard'ları (masaüstü client aktarımı
		// "bu sayfa %X WR" ister — satır bazlı yaklaşım sayfa istatistiği
		// vermez; shard'lar ayrı sayaç: kardinaliteyi sayfayla çarpmasın).
		if len(p.Perks.Styles) > 1 && len(p.Perks.Styles[0].Selections) == 4 && len(p.Perks.Styles[1].Selections) == 2 {
			pri, sec := p.Perks.Styles[0], p.Perks.Styles[1]
			key := fmt.Sprintf("pages.%d_%d_%d_%d_%d_%d_%d_%d",
				pri.Style, pri.Selections[0].Perk, pri.Selections[1].Perk,
				pri.Selections[2].Perk, pri.Selections[3].Perk,
				sec.Style, sec.Selections[0].Perk, sec.Selections[1].Perk)
			inc(id, key+".g", 1)
			if p.Win {
				inc(id, key+".w", 1)
			}
		}
		if sp := p.Perks.StatPerks; sp.Offense > 0 {
			key := fmt.Sprintf("shards.%d_%d_%d", sp.Offense, sp.Flex, sp.Defense)
			inc(id, key+".g", 1)
			if p.Win {
				inc(id, key+".w", 1)
			}
		}
		// Çekirdek build üçlüsü: ilk üç envanter slotu (satın alma sırasına
		// yakındır — eşya satılmadıkça/taşınmadıkça slotlar alım sırasıyla
		// dolar). Sıralı anahtar: aynı üçlü tek sayaçta toplansın.
		if p.Item0 > 0 && p.Item1 > 0 && p.Item2 > 0 {
			t0, t1, t2 := p.Item0, p.Item1, p.Item2
			if t0 > t1 {
				t0, t1 = t1, t0
			}
			if t1 > t2 {
				t1, t2 = t2, t1
			}
			if t0 > t1 {
				t0, t1 = t1, t0
			}
			inc(id, fmt.Sprintf("builds.%d_%d_%d.g", t0, t1, t2), 1)
			if p.Win {
				inc(id, fmt.Sprintf("builds.%d_%d_%d.w", t0, t1, t2), 1)
			}
		}
		s1, s2 := p.Summoner1ID, p.Summoner2ID
		if s1 > s2 {
			s1, s2 = s2, s1
		}
		inc(id, fmt.Sprintf("spells.%d_%d.g", s1, s2), 1)
		if p.Win {
			inc(id, fmt.Sprintf("spells.%d_%d.w", s1, s2), 1)
		}

		picks = append(picks, pick{champ: p.ChampionName, role: role, win: p.Win, team: p.TeamID})
	}

	// Matchups: same role, opposite teams (tiers combined).
	muInc := func(id, field string, by int64) {
		d, ok := muIncs[id]
		if !ok {
			d = bson.M{}
			muIncs[id] = d
		}
		if cur, ok := d[field]; ok {
			d[field] = cur.(int64) + by
		} else {
			d[field] = by
		}
	}
	for i := 0; i < len(picks); i++ {
		for j := i + 1; j < len(picks); j++ {
			a, b := picks[i], picks[j]
			if a.role != b.role || a.team == b.team || a.role == "UNKNOWN" {
				continue
			}
			lo, hi := a, b
			if lo.champ > hi.champ {
				lo, hi = hi, lo
			}
			id := fmt.Sprintf("%s|%d|%s|%s|%s", patch, queue, a.role, lo.champ, hi.champ)
			muInc(id, "games", 1)
			if lo.win {
				muInc(id, "winsA", 1)
			}
		}
	}
	return nil
}

// matchTier buckets a match by the average current ladder tier of its players.
// Players outside the crawled ladder are ignored; if fewer than 4 are known,
// the match lands in the UNRANKED bucket (still visible in tier "ALL").
func (s *Service) matchTier(ctx context.Context, puuids []string) string {
	tiers, err := s.store.TiersByPUUIDs(ctx, puuids)
	if err != nil || len(tiers) < 4 {
		return "UNRANKED"
	}
	sum, n := 0, 0
	for _, t := range tiers {
		if o := tierOrdinal(t); o >= 0 {
			sum += o
			n++
		}
	}
	if n < 4 {
		return "UNRANKED"
	}
	return tierOrder[(sum+n/2)/n]
}

// flush bulk-upserts accumulated $inc docs, splitting the composite _id back
// into query fields on first insert.
func (s *Service) flush(ctx context.Context, coll *mongo.Collection, incs map[string]bson.M) error {
	if len(incs) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, 0, len(incs))
	for id, inc := range incs {
		parts := strings.Split(id, "|")
		setOnInsert := bson.M{}
		if coll == s.stats && len(parts) == 6 {
			setOnInsert = bson.M{"patch": parts[0], "queue": atoi(parts[1]), "tier": parts[2], "region": parts[3], "champ": parts[4], "role": parts[5]}
		} else if coll == s.matchups && len(parts) == 5 {
			setOnInsert = bson.M{"patch": parts[0], "queue": atoi(parts[1]), "role": parts[2], "champA": parts[3], "champB": parts[4]}
		}
		models = append(models, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": id}).
			SetUpdate(bson.M{"$inc": inc, "$setOnInsert": setOnInsert}).
			SetUpsert(true))
	}
	_, err := coll.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

func atoi(s string) int {
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0
		}
		n = n*10 + int(c-'0')
	}
	return n
}

func (s *Service) storeChampIDs(ctx context.Context, names map[int]string) error {
	if len(names) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, 0, len(names))
	for id, name := range names {
		models = append(models, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": id}).
			SetUpdate(bson.M{"$set": bson.M{"name": name}}).
			SetUpsert(true))
	}
	_, err := s.champIDs.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

// --- query side (public GraphQL) ---

// tierSets expands a bucket parameter into stored exact tiers. Listede
// olmayan değerler (CHALLENGER, GOLD...) bucketMatch'te tam eşleşme olarak
// çalışır — op.gg paritesindeki tekil tier filtreleri oradan gelir.
var tierSets = map[string][]string{
	"ALL":       nil, // no tier filter
	"GOLD+":     {"GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"},
	"PLATINUM+": {"PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"},
	"EMERALD+":  {"EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"},
	"DIAMOND+":  {"DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"},
	"MASTER+":   {"MASTER", "GRANDMASTER", "CHALLENGER"},
}

// ChampionRow is one aggregated champion+role bucket.
type ChampionRow struct {
	Champ  string
	Role   string
	Games  int64
	Wins   int64
	K      int64
	D      int64
	A      int64
	CS     int64
	Gold   int64
	Dmg    int64
	DurSec int64
	// Tlg: bu bucket'a katlanmış timeline sayısı (skill/timing paydası).
	Tlg int64
}

// CountRow is a generic keyed counter (items, runes, spells, bans, matchups).
type CountRow struct {
	Key   string
	Games int64
	Wins  int64
}

// LatestPatch returns the newest patch with aggregated data.
func (s *Service) LatestPatch(ctx context.Context, queue int) (string, error) {
	patches, err := s.Patches(ctx)
	if err != nil || len(patches) == 0 {
		return "", err
	}
	return patches[0], nil
}

// Patches lists available patches, newest first.
func (s *Service) Patches(ctx context.Context) ([]string, error) {
	raw, err := s.stats.Distinct(ctx, "patch", bson.M{})
	if err != nil {
		return nil, err
	}
	patches := make([]string, 0, len(raw))
	for _, v := range raw {
		if p, ok := v.(string); ok {
			patches = append(patches, p)
		}
	}
	sort.Slice(patches, func(i, j int) bool { return patchLess(patches[j], patches[i]) })
	return patches, nil
}

func patchLess(a, b string) bool {
	pa := strings.SplitN(a, ".", 2)
	pb := strings.SplitN(b, ".", 2)
	if pa[0] != pb[0] {
		return atoi(pa[0]) < atoi(pb[0])
	}
	if len(pa) < 2 || len(pb) < 2 {
		return a < b
	}
	return atoi(pa[1]) < atoi(pb[1])
}

// bucketMatch builds the $match filter for a patch/queue/tier/region bucket.
// region "" or "GLOBAL" means all platforms combined.
func (s *Service) bucketMatch(patch string, queue int, tier, region string) bson.M {
	m := bson.M{"patch": patch, "queue": queue}
	if set, ok := tierSets[tier]; ok && set != nil {
		m["tier"] = bson.M{"$in": set}
	} else if !ok {
		m["tier"] = tier // exact tier name
	}
	if region != "" && !strings.EqualFold(region, "GLOBAL") {
		m["region"] = strings.ToLower(region)
	}
	return m
}

// TotalMatches returns the match-count denominator for a bucket.
func (s *Service) TotalMatches(ctx context.Context, patch string, queue int, tier, region string) (int64, error) {
	match := s.bucketMatch(patch, queue, tier, region)
	match["champ"] = "_TOTAL"
	cur, err := s.stats.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: match}},
		{{Key: "$group", Value: bson.M{"_id": nil, "games": bson.M{"$sum": "$games"}}}},
	})
	if err != nil {
		return 0, err
	}
	var out []struct {
		Games int64 `bson:"games"`
	}
	if err := cur.All(ctx, &out); err != nil {
		return 0, err
	}
	if len(out) == 0 {
		return 0, nil
	}
	return out[0].Games, nil
}

// ChampionRows returns champion+role aggregates for a bucket (bans excluded),
// optionally filtered to one champion or role.
func (s *Service) ChampionRows(ctx context.Context, patch string, queue int, tier, region, champ, role string) ([]ChampionRow, error) {
	match := s.bucketMatch(patch, queue, tier, region)
	match["champ"] = bson.M{"$nin": bson.A{"_TOTAL"}}
	if champ != "" {
		match["champ"] = champ
	}
	if role != "" {
		match["role"] = role
	} else {
		match["role"] = bson.M{"$ne": "_BAN"}
	}
	cur, err := s.stats.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: match}},
		{{Key: "$group", Value: bson.M{
			"_id":    bson.M{"champ": "$champ", "role": "$role"},
			"games":  bson.M{"$sum": "$games"},
			"wins":   bson.M{"$sum": "$wins"},
			"k":      bson.M{"$sum": "$k"},
			"d":      bson.M{"$sum": "$d"},
			"a":      bson.M{"$sum": "$a"},
			"cs":     bson.M{"$sum": "$cs"},
			"gold":   bson.M{"$sum": "$gold"},
			"dmg":    bson.M{"$sum": "$dmg"},
			"durSec": bson.M{"$sum": "$durSec"},
			"tlg":    bson.M{"$sum": "$tlg"},
		}}},
	})
	if err != nil {
		return nil, err
	}
	var raw []struct {
		ID struct {
			Champ string `bson:"champ"`
			Role  string `bson:"role"`
		} `bson:"_id"`
		Games  int64 `bson:"games"`
		Wins   int64 `bson:"wins"`
		K      int64 `bson:"k"`
		D      int64 `bson:"d"`
		A      int64 `bson:"a"`
		CS     int64 `bson:"cs"`
		Gold   int64 `bson:"gold"`
		Dmg    int64 `bson:"dmg"`
		DurSec int64 `bson:"durSec"`
		Tlg    int64 `bson:"tlg"`
	}
	if err := cur.All(ctx, &raw); err != nil {
		return nil, err
	}
	rows := make([]ChampionRow, len(raw))
	for i, r := range raw {
		rows[i] = ChampionRow{
			Champ: r.ID.Champ, Role: r.ID.Role,
			Games: r.Games, Wins: r.Wins, K: r.K, D: r.D, A: r.A,
			CS: r.CS, Gold: r.Gold, Dmg: r.Dmg, DurSec: r.DurSec, Tlg: r.Tlg,
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Games > rows[j].Games })
	return rows, nil
}

// BanCounts returns ban totals by champion name for a bucket (ids resolved).
func (s *Service) BanCounts(ctx context.Context, patch string, queue int, tier, region string) (map[string]int64, error) {
	match := s.bucketMatch(patch, queue, tier, region)
	match["role"] = "_BAN"
	cur, err := s.stats.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: match}},
		{{Key: "$group", Value: bson.M{"_id": "$champ", "games": bson.M{"$sum": "$games"}}}},
	})
	if err != nil {
		return nil, err
	}
	var raw []struct {
		ID    string `bson:"_id"`
		Games int64  `bson:"games"`
	}
	if err := cur.All(ctx, &raw); err != nil {
		return nil, err
	}

	// Resolve "id:266" keys via champion_ids.
	names, err := s.championNames(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[string]int64, len(raw))
	for _, r := range raw {
		key := r.ID
		if strings.HasPrefix(key, "id:") {
			if n, ok := names[atoi(key[3:])]; ok {
				key = n
			} else {
				continue
			}
		}
		out[key] += r.Games
	}
	return out, nil
}

func (s *Service) championNames(ctx context.Context) (map[int]string, error) {
	cur, err := s.champIDs.Find(ctx, bson.M{})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		ID   int    `bson:"_id"`
		Name string `bson:"name"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	out := make(map[int]string, len(rows))
	for _, r := range rows {
		out[r.ID] = r.Name
	}
	return out, nil
}

// KeyedCounts merges a map field (items/runes/spells/perks/builds) across a
// champion's bucket rows, returning rows sorted by games desc, capped at
// limit. role "" = all roles combined.
func (s *Service) KeyedCounts(ctx context.Context, patch string, queue int, tier, region, champ, role, field string, limit int) ([]CountRow, error) {
	match := s.bucketMatch(patch, queue, tier, region)
	match["champ"] = champ
	if role != "" {
		match["role"] = role
	} else {
		match["role"] = bson.M{"$ne": "_BAN"}
	}
	cur, err := s.stats.Find(ctx, match, options.Find().SetProjection(bson.M{field: 1}))
	if err != nil {
		return nil, err
	}
	var docs []bson.M
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	sums := make(map[string]*CountRow)
	for _, doc := range docs {
		sub, _ := doc[field].(bson.M)
		for key, v := range sub {
			entry, _ := v.(bson.M)
			row, ok := sums[key]
			if !ok {
				row = &CountRow{Key: key}
				sums[key] = row
			}
			row.Games += toInt64(entry["g"])
			row.Wins += toInt64(entry["w"])
		}
	}
	rows := make([]CountRow, 0, len(sums))
	for _, r := range sums {
		rows = append(rows, *r)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Games > rows[j].Games })
	if len(rows) > limit {
		rows = rows[:limit]
	}
	return rows, nil
}

func toInt64(v any) int64 {
	switch n := v.(type) {
	case int32:
		return int64(n)
	case int64:
		return n
	case float64:
		return int64(n)
	}
	return 0
}

// MatchupRow is champion-vs-champion in one role.
type MatchupRow struct {
	Opponent string
	Role     string
	Games    int64
	Wins     int64 // wins of the requested champion
}

// Matchups returns lane matchups for a champion (all tiers combined).
// role "" = all roles.
func (s *Service) Matchups(ctx context.Context, patch string, queue int, champ, role string, minGames int64) ([]MatchupRow, error) {
	filter := bson.M{
		"patch": patch, "queue": queue,
		"$or": bson.A{bson.M{"champA": champ}, bson.M{"champB": champ}},
	}
	if role != "" {
		filter["role"] = role
	}
	cur, err := s.matchups.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	var raw []struct {
		Role   string `bson:"role"`
		ChampA string `bson:"champA"`
		ChampB string `bson:"champB"`
		Games  int64  `bson:"games"`
		WinsA  int64  `bson:"winsA"`
	}
	if err := cur.All(ctx, &raw); err != nil {
		return nil, err
	}
	rows := make([]MatchupRow, 0, len(raw))
	for _, r := range raw {
		if r.Games < minGames {
			continue
		}
		if r.ChampA == champ {
			rows = append(rows, MatchupRow{Opponent: r.ChampB, Role: r.Role, Games: r.Games, Wins: r.WinsA})
		} else {
			rows = append(rows, MatchupRow{Opponent: r.ChampA, Role: r.Role, Games: r.Games, Wins: r.Games - r.WinsA})
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Games > rows[j].Games })
	return rows, nil
}

// WorstMatchups maps every champ|role to its lowest-winrate opponents — the
// champions index "Weak against" column. One matchup-collection scan feeds
// all rows (per-champion queries would be N×); resolver memoizes the result.
func (s *Service) WorstMatchups(ctx context.Context, patch string, queue int, minGames int64, perChamp int) (map[string][]MatchupRow, error) {
	cur, err := s.matchups.Find(ctx, bson.M{
		"patch": patch, "queue": queue, "games": bson.M{"$gte": minGames},
	})
	if err != nil {
		return nil, err
	}
	var raw []struct {
		Role   string `bson:"role"`
		ChampA string `bson:"champA"`
		ChampB string `bson:"champB"`
		Games  int64  `bson:"games"`
		WinsA  int64  `bson:"winsA"`
	}
	if err := cur.All(ctx, &raw); err != nil {
		return nil, err
	}
	byChamp := make(map[string][]MatchupRow)
	for _, r := range raw {
		keyA := r.ChampA + "|" + r.Role
		keyB := r.ChampB + "|" + r.Role
		byChamp[keyA] = append(byChamp[keyA], MatchupRow{Opponent: r.ChampB, Role: r.Role, Games: r.Games, Wins: r.WinsA})
		byChamp[keyB] = append(byChamp[keyB], MatchupRow{Opponent: r.ChampA, Role: r.Role, Games: r.Games, Wins: r.Games - r.WinsA})
	}
	for key, rows := range byChamp {
		sort.Slice(rows, func(i, j int) bool {
			wi := float64(rows[i].Wins) / float64(rows[i].Games)
			wj := float64(rows[j].Wins) / float64(rows[j].Games)
			return wi < wj
		})
		if len(rows) > perChamp {
			rows = rows[:perChamp]
		}
		byChamp[key] = rows
	}
	return byChamp, nil
}

// MatchupPair is one champion-vs-opponent pair (roles combined) — the SEO
// sitemap's /champions/X/vs/Y URL envanteri. WorstMatchups gibi tek koleksiyon
// taramasıyla üretilir; resolver memoize eder.
type MatchupPair struct {
	Champion string
	Opponent string
	Games    int64
}

// TopMatchupPairs lists each champion's highest-sample opponents on one patch.
// Çift yönlü sayılır (A vs B ve B vs A ayrı URL'ler — op.gg paritesi).
func (s *Service) TopMatchupPairs(ctx context.Context, patch string, queue int, minGames int64, perChamp int) ([]MatchupPair, error) {
	cur, err := s.matchups.Find(ctx, bson.M{
		"patch": patch, "queue": queue, "games": bson.M{"$gte": minGames},
	})
	if err != nil {
		return nil, err
	}
	var raw []struct {
		ChampA string `bson:"champA"`
		ChampB string `bson:"champB"`
		Games  int64  `bson:"games"`
	}
	if err := cur.All(ctx, &raw); err != nil {
		return nil, err
	}
	// Rol kırılımlarını çift bazında topla (URL rol taşımaz).
	sum := map[[2]string]int64{}
	for _, r := range raw {
		sum[[2]string{r.ChampA, r.ChampB}] += r.Games
		sum[[2]string{r.ChampB, r.ChampA}] += r.Games
	}
	byChamp := map[string][]MatchupPair{}
	for k, g := range sum {
		byChamp[k[0]] = append(byChamp[k[0]], MatchupPair{Champion: k[0], Opponent: k[1], Games: g})
	}
	out := make([]MatchupPair, 0, len(byChamp)*perChamp)
	for _, rows := range byChamp {
		sort.Slice(rows, func(i, j int) bool { return rows[i].Games > rows[j].Games })
		if len(rows) > perChamp {
			rows = rows[:perChamp]
		}
		out = append(out, rows...)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Champion != out[j].Champion {
			return out[i].Champion < out[j].Champion
		}
		return out[i].Games > out[j].Games
	})
	return out, nil
}

// TopPlayerRow is one high-sample player of a champion (career aggregate +
// resolved identity + current ladder tier).
type TopPlayerRow struct {
	PUUID    string
	GameName string
	TagLine  string
	Region   string
	Tier     string
	Games    int64
	Wins     int64
	// Kariyer toplamları (şampiyon leaderboard'ı maç-başı ortalamaya çevirir).
	Kills   int64
	Deaths  int64
	Assists int64
}

// TopChampionPlayers lists the players with the most tracked games on a
// champion this season (names resolved; unnamed players skipped — they become
// clickable only after identity resolution anyway).
func (s *Service) TopChampionPlayers(ctx context.Context, champ string, queue int, role string, limit int) ([]TopPlayerRow, error) {
	filter := bson.M{"champ": champ, "queue": queue, "season": CurrentSeason()}
	if role != "" {
		filter["role"] = role
	}
	cur, err := s.pstats.Find(ctx, filter,
		options.Find().SetSort(bson.D{{Key: "games", Value: -1}}).SetLimit(int64(limit*8)))
	if err != nil {
		return nil, err
	}
	var rows []struct {
		PUUID string `bson:"puuid"`
		Games int64  `bson:"games"`
		Wins  int64  `bson:"wins"`
		K     int64  `bson:"k"`
		D     int64  `bson:"d"`
		A     int64  `bson:"a"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	// Rol filtresi yokken aynı oyuncunun rol satırlarını birleştir.
	merged := make(map[string]*TopPlayerRow)
	order := make([]string, 0, len(rows))
	for _, r := range rows {
		if m, ok := merged[r.PUUID]; ok {
			m.Games += r.Games
			m.Wins += r.Wins
			m.Kills += r.K
			m.Deaths += r.D
			m.Assists += r.A
			continue
		}
		merged[r.PUUID] = &TopPlayerRow{
			PUUID: r.PUUID, Games: r.Games, Wins: r.Wins,
			Kills: r.K, Deaths: r.D, Assists: r.A,
		}
		order = append(order, r.PUUID)
	}
	names, err := s.store.PlayersByPUUIDs(ctx, order)
	if err != nil {
		return nil, err
	}
	tiers, err := s.store.TiersByPUUIDs(ctx, order)
	if err != nil {
		return nil, err
	}
	out := make([]TopPlayerRow, 0, limit)
	for _, puuid := range order {
		p, ok := names[puuid]
		if !ok || p.GameName == "" {
			continue
		}
		row := *merged[puuid]
		row.GameName, row.TagLine, row.Region = p.GameName, p.TagLine, p.Region
		row.Tier = tiers[puuid]
		out = append(out, row)
		if len(out) == limit {
			break
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Games > out[j].Games })
	return out, nil
}
