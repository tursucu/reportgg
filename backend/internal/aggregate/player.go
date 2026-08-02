// Per-player career aggregates: the profile "Champions" tab and player
// matchup analysis read these instead of scanning raw matches. Every ranked
// match is folded exactly once (pagg flag) into:
//
//	player_champion_stats  one doc per puuid|queue|champ|role — games/wins,
//	                       K/D/A, cs/gold/dmg/vision sums, laning (csDiff10),
//	                       kill participation, MVP score, multikill counters.
//	player_matchups        one doc per puuid|queue|champ|opp (same-lane
//	                       opponent) — the same stat block, so "your Yasuo vs
//	                       Akali" carries full detail, not just W/L.
//
// Sums, not averages, are stored ($inc); readers divide by games. Floats
// (csDiff10, kp, mvp) are stored as scaled int64 tenths/thousandths so the
// whole pipeline stays integer $inc. Raw matches can therefore age out —
// the career analysis survives them (kullanıcı kararı, 2026-07-08).
package aggregate

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

// seasons maps ranked seasons to their start (ms epoch, UTC). Career rows are
// keyed by season; pre-season matches are skipped entirely — eski sezonların
// analizi yapılmaz (kullanıcı kararı, 2026-07-08). Yeni sezon başlarken buraya
// bir satır ekle; pagg sıfırlamak GEREKMEZ (eski satırlar eski sezon anahtarında
// kalır, yeni maçlar yeni anahtara akar).
var seasons = []struct {
	Label   string
	StartMs int64
}{
	{"S2026", time.Date(2026, 1, 8, 0, 0, 0, 0, time.UTC).UnixMilli()},
}

// CurrentSeason is the newest season label (query-side default).
func CurrentSeason() string { return seasons[len(seasons)-1].Label }

// seasonOf buckets a match-end timestamp; "" = before tracked seasons (skip).
func seasonOf(endMs int64) string {
	for i := len(seasons) - 1; i >= 0; i-- {
		if endMs >= seasons[i].StartMs {
			return seasons[i].Label
		}
	}
	return ""
}

// RunPlayers drains the pagg:false backlog forever (companion of Run).
func (s *Service) RunPlayers(ctx context.Context) {
	log.Printf("aggregate/players: starting (batch %d, every %s when idle)", batchSize, loopInterval)
	for ctx.Err() == nil {
		n, err := s.ProcessPlayerBatch(ctx)
		if err != nil {
			s.errs.Capture(ctx, "aggregate", "player_batch", err, nil)
		}
		if n == batchSize {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(loopInterval):
		}
	}
}

// ProcessPlayerBatch folds up to batchSize matches into player aggregates.
func (s *Service) ProcessPlayerBatch(ctx context.Context) (int, error) {
	docs, err := s.store.UnplayerAggregatedMatches(ctx, batchSize)
	if err != nil {
		return 0, err
	}
	if len(docs) == 0 {
		return 0, nil
	}

	incs := make(map[string]bson.M)   // player_champion_stats _id → $inc
	muIncs := make(map[string]bson.M) // player_matchups _id → $inc
	recs := make([]recCand, 0, len(docs)*10)
	done := make([]string, 0, len(docs))

	for _, doc := range docs {
		done = append(done, doc.MatchID)
		if err := s.foldPlayerMatch(doc, incs, muIncs, &recs); err != nil {
			s.errs.Capture(ctx, "aggregate", "player_fold", err, map[string]string{"matchId": doc.MatchID})
		}
	}

	if err := s.flushPlayer(ctx, s.pstats, incs, 5); err != nil {
		return 0, err
	}
	if err := s.flushPlayer(ctx, s.pmatchups, muIncs, 6); err != nil {
		return 0, err
	}
	// Rekorlar satırlar oluştuktan SONRA (pipeline update, upsert yok).
	if err := s.flushRecords(ctx, recs); err != nil {
		return 0, err
	}
	if err := s.store.MarkPlayerAggregated(ctx, done); err != nil {
		return 0, err
	}
	return len(docs), nil
}

// recCand is one match's record candidates for a player+champion row —
// "bu şampiyondaki en yüksek kill/altın/CS" recap kartları maç id'siyle
// saklanır ki paylaşım anında maçın detayı yeniden okunabilsin.
type recCand struct {
	id      string
	matchID string
	endTs   int64
	vals    map[string]int64
}

// flushRecords applies $max-with-matchId semantics via pipeline updates:
// rec.<metric> = {v, m, t} yalnız yeni değer büyükse değişir.
func (s *Service) flushRecords(ctx context.Context, cands []recCand) error {
	if len(cands) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, 0, len(cands))
	for _, c := range cands {
		set := bson.M{}
		for metric, v := range c.vals {
			f := "rec." + metric
			set[f] = bson.M{"$cond": bson.A{
				bson.M{"$gt": bson.A{v, bson.M{"$ifNull": bson.A{"$" + f + ".v", -1}}}},
				bson.M{"v": v, "m": c.matchID, "t": c.endTs},
				"$" + f,
			}}
		}
		models = append(models, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": c.id}).
			SetUpdate(mongo.Pipeline{{{Key: "$set", Value: set}}}))
	}
	_, err := s.pstats.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

func (s *Service) foldPlayerMatch(doc storage.MatchDoc, incs, muIncs map[string]bson.M, recs *[]recCand) error {
	var m matchPayload
	if err := bson.Unmarshal(doc.Data, &m); err != nil {
		return fmt.Errorf("unmarshal: %w", err)
	}
	if !aggQueues[m.Info.QueueID] || m.Info.GameDuration < 300 {
		return nil // yalnız ranked solo/flex; remake'ler kariyere girmez
	}
	season := seasonOf(doc.GameEndTs)
	if season == "" {
		return nil // sezon öncesi maç: kariyer analizine girmez
	}

	derived := doc.Derived
	if derived == nil {
		if d, err := enrich.FromBSON(doc.Data); err == nil {
			derived = d
		}
	}

	inc := func(m map[string]bson.M, id, field string, by int64) {
		d, ok := m[id]
		if !ok {
			d = bson.M{}
			m[id] = d
		}
		if cur, ok := d[field]; ok {
			d[field] = cur.(int64) + by
		} else {
			d[field] = by
		}
	}

	// stat block appliers — identical for champion rows and matchup rows.
	fold := func(target map[string]bson.M, id string, p aggParticipant) {
		inc(target, id, "games", 1)
		if p.Win {
			inc(target, id, "wins", 1)
		}
		inc(target, id, "k", int64(p.Kills))
		inc(target, id, "d", int64(p.Deaths))
		inc(target, id, "a", int64(p.Assists))
		inc(target, id, "cs", int64(p.TotalMinionsKilled+p.NeutralMinionsKilled))
		inc(target, id, "gold", int64(p.GoldEarned))
		inc(target, id, "dmg", int64(p.TotalDamageDealtToChampions))
		inc(target, id, "vision", int64(p.VisionScore))
		inc(target, id, "durSec", m.Info.GameDuration)
		inc(target, id, "dbl", int64(p.DoubleKills))
		inc(target, id, "tpl", int64(p.TripleKills))
		inc(target, id, "quad", int64(p.QuadraKills))
		inc(target, id, "penta", int64(p.PentaKills))
		if d, ok := derived[p.PUUID]; ok {
			if d.CsDiff10 != nil {
				inc(target, id, "csd10x10", int64(*d.CsDiff10*10))
				inc(target, id, "csdN", 1)
			}
			if d.Kp != nil {
				inc(target, id, "kp1000", int64(*d.Kp*1000))
				inc(target, id, "kpN", 1)
			}
			inc(target, id, "mvp10", int64(d.MvpScore*10))
			inc(target, id, "mvpN", 1)
		}
	}

	queue := m.Info.QueueID
	// Aynı koridordaki rakip: takım + rol eşlemesi.
	opp := make(map[string]aggParticipant, len(m.Info.Participants)) // "team|role" → p
	for _, p := range m.Info.Participants {
		if p.TeamPosition != "" {
			opp[fmt.Sprintf("%d|%s", p.TeamID, p.TeamPosition)] = p
		}
	}

	for _, p := range m.Info.Participants {
		if p.PUUID == "" || p.ChampionName == "" {
			continue
		}
		role := p.TeamPosition
		if role == "" {
			role = "UNKNOWN"
		}
		rowID := fmt.Sprintf("%s|%d|%s|%s|%s", p.PUUID, queue, season, p.ChampionName, role)
		fold(incs, rowID, p)

		// Recap sayaçları: en çok kullanılan spell çifti + keystone (yalnız
		// şampiyon satırında — matchup satırlarını şişirmeye gerek yok).
		s1, s2 := p.Summoner1ID, p.Summoner2ID
		if s1 > s2 {
			s1, s2 = s2, s1
		}
		inc(incs, rowID, fmt.Sprintf("spells.%d_%d.g", s1, s2), 1)
		if len(p.Perks.Styles) > 0 && len(p.Perks.Styles[0].Selections) > 0 {
			inc(incs, rowID, fmt.Sprintf("ks.%d.g", p.Perks.Styles[0].Selections[0].Perk), 1)
		}

		// Rekor adayları (maç id'siyle — "en yüksek kill'in bu maçtaydı").
		*recs = append(*recs, recCand{
			id: rowID, matchID: doc.MatchID, endTs: doc.GameEndTs,
			vals: map[string]int64{
				"kills": int64(p.Kills),
				"gold":  int64(p.GoldEarned),
				"cs":    int64(p.TotalMinionsKilled + p.NeutralMinionsKilled),
				"dmg":   int64(p.TotalDamageDealtToChampions),
				"kda":   int64(p.Kills+p.Assists) * 100 / int64(maxi(1, p.Deaths)),
				"dur":   m.Info.GameDuration,
			},
		})

		if role == "UNKNOWN" {
			continue
		}
		otherTeam := 100
		if p.TeamID == 100 {
			otherTeam = 200
		}
		if o, ok := opp[fmt.Sprintf("%d|%s", otherTeam, role)]; ok && o.ChampionName != "" {
			// Anahtara ROL eklendi (2026-08-02 kullanıcı bulgusu): eskiden
			// puuid|queue|sezon|champ|opp'ydi, yani Shen'in TOP ve MID
			// maçlarındaki rakipler AYNI satır kümesine düşüyordu — kartı
			// hangi koridordan açarsan aç aynı "vs" listesi geliyordu.
			fold(muIncs, fmt.Sprintf("%s|%d|%s|%s|%s|%s", p.PUUID, queue, season, p.ChampionName, role, o.ChampionName), p)
		}
	}
	return nil
}

// flushPlayer bulk-upserts player aggregate $incs, splitting the composite
// _id (puuid|queue|part3|part4) back into query fields on insert.
func (s *Service) flushPlayer(ctx context.Context, coll *mongo.Collection, incs map[string]bson.M, parts int) error {
	if len(incs) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, 0, len(incs))
	for id, inc := range incs {
		fields := splitN(id, '|', parts)
		if len(fields) != parts {
			continue
		}
		setOnInsert := bson.M{
			"puuid": fields[0], "queue": atoi(fields[1]),
			"season": fields[2], "champ": fields[3],
		}
		if coll == s.pstats {
			setOnInsert["role"] = fields[4]
		} else {
			// player_matchups: puuid|queue|sezon|champ|ROL|opp
			setOnInsert["role"] = fields[4]
			setOnInsert["opp"] = fields[5]
		}
		models = append(models, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": id}).
			SetUpdate(bson.M{"$inc": inc, "$setOnInsert": setOnInsert}).
			SetUpsert(true))
	}
	if len(models) == 0 {
		return nil
	}
	_, err := coll.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

func maxi(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// splitN splits on sep into exactly n fields (the last field never splits —
// champion names contain no '|', puuids neither, so this is belt-and-braces).
func splitN(s string, sep byte, n int) []string {
	out := make([]string, 0, n)
	start := 0
	for i := 0; i < len(s) && len(out) < n-1; i++ {
		if s[i] == sep {
			out = append(out, s[start:i])
			start = i + 1
		}
	}
	out = append(out, s[start:])
	return out
}

// --- query side ---

// PlayerChampionRow is one aggregated champion+role career bucket.
type PlayerChampionRow struct {
	Champ  string `bson:"champ"`
	Role   string `bson:"role"`
	Opp    string `bson:"opp"`
	Queue  int    `bson:"queue"`
	Season string `bson:"season"`
	Games  int64  `bson:"games"`
	Wins   int64  `bson:"wins"`
	K      int64  `bson:"k"`
	D      int64  `bson:"d"`
	A      int64  `bson:"a"`
	CS     int64  `bson:"cs"`
	Gold   int64  `bson:"gold"`
	Dmg    int64  `bson:"dmg"`
	Vision int64  `bson:"vision"`
	DurSec int64  `bson:"durSec"`
	Dbl    int64  `bson:"dbl"`
	Tpl    int64  `bson:"tpl"`
	Quad   int64  `bson:"quad"`
	Penta  int64  `bson:"penta"`
	Csd10  int64  `bson:"csd10x10"`
	CsdN   int64  `bson:"csdN"`
	Kp1000 int64  `bson:"kp1000"`
	KpN    int64  `bson:"kpN"`
	Mvp10  int64  `bson:"mvp10"`
	MvpN   int64  `bson:"mvpN"`
}

// PlayerChampionStats returns a player's career rows for one season,
// most-played first. queueID nil = both ranked queues (rows stay split;
// caller may merge). season "" = current season.
func (s *Service) PlayerChampionStats(ctx context.Context, puuid string, queueID *int, season string) ([]PlayerChampionRow, error) {
	return s.playerRows(ctx, s.pstats, puuid, queueID, season, "", "")
}

// PlayerMatchups returns a player's per-opponent rows for one champion.
//
// role verilirse yalnız o koridorun satırları döner. Rol anahtara 2026-08-02'de
// eklendiği için ESKİ satırlarda `role` alanı yok: rol filtreli sorgu boş
// dönerse rolsüz satırlara düşülür (liste kaybolmasın) — o satırlar `Role`
// alanı BOŞ geldiğinden okuyan taraf "tüm koridorlar birleşik" olduğunu
// söyleyebilir. Tam rol kırılımı için tek seferlik yeniden katlama gerekir
// (RunPlayerMatchupRebuild).
func (s *Service) PlayerMatchups(ctx context.Context, puuid, champion string, queueID *int, season, role string) ([]PlayerChampionRow, error) {
	if role != "" {
		rows, err := s.playerRows(ctx, s.pmatchups, puuid, queueID, season, champion, role)
		if err != nil || len(rows) > 0 {
			return rows, err
		}
	}
	return s.playerRows(ctx, s.pmatchups, puuid, queueID, season, champion, "")
}

// PlayerTopOpponents maps each champion to its most-faced lane opponent
// (tablodaki "vs X" satır altı etiketi — tek sorgu, şampiyon başına değil).
func (s *Service) PlayerTopOpponents(ctx context.Context, puuid string, queueID *int, season string) (map[string]string, error) {
	rows, err := s.playerRows(ctx, s.pmatchups, puuid, queueID, season, "", "")
	if err != nil {
		return nil, err
	}
	// Rol anahtara eklendikten sonra aynı champ+opp birden çok rolde
	// görünebilir: "en çok karşılaşılan rakip" roller TOPLANARAK bulunur,
	// yoksa üç koridorda 2'şer oynanan bir rakip tek koridordaki 5'e yenilir.
	sum := make(map[string]int64)
	for _, row := range rows {
		sum[row.Champ+"|"+row.Opp] += row.Games
	}
	top := make(map[string]string)
	best := make(map[string]int64)
	for key, games := range sum {
		i := strings.LastIndexByte(key, '|')
		champ, opp := key[:i], key[i+1:]
		if games > best[champ] {
			best[champ] = games
			top[champ] = opp
		}
	}
	return top, nil
}

func (s *Service) playerRows(ctx context.Context, coll *mongo.Collection, puuid string, queueID *int, season, champ, role string) ([]PlayerChampionRow, error) {
	if season == "" {
		season = CurrentSeason()
	}
	filter := bson.M{"puuid": puuid, "season": season}
	if queueID != nil {
		filter["queue"] = *queueID
	}
	if champ != "" {
		filter["champ"] = champ
	}
	if role != "" {
		filter["role"] = role
	}
	cur, err := coll.Find(ctx, filter,
		options.Find().SetSort(bson.D{{Key: "games", Value: -1}}).SetLimit(400))
	if err != nil {
		return nil, err
	}
	var rows []PlayerChampionRow
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	return rows, nil
}
