// DNA benchmark backfill: fold-time dna.* sayaçları yalnız YENİ katlanan
// timeline'lardan akar — bu tek seferlik tarama, deploy'dan önce katlanmış
// (tla:true) maçların gömülü derivedTl (sv:2) bloklarından aynı sayaçları
// doldurur. Ham timeline gerekmez; formül insight.ContribsFor'da yaşar.
// Çift sayım koruması: maç başına dnab claim'i (fold ile paylaşılır),
// bitiş işareti agg_meta "dna_backfill".
package aggregate

import (
	"context"
	"fmt"
	"log"
	"math"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/tursucu/reportgg/backend/internal/insight"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

const dnaBackfillBatch = 500

// RunDnaBackfill runs once per deployment history (agg_meta marker) in the
// background; safe to call at every startup.
func (s *Service) RunDnaBackfill(ctx context.Context) {
	if err := s.meta.FindOne(ctx, bson.M{"_id": "dna_backfill"}).Err(); err == nil {
		return // daha önce tamamlanmış
	}
	// Geçici kısmi indeks: tarama yalnız tla:true dokümanlarını okusun
	// (indekssiz hali her batch'te koleksiyonu baştan yürüyordu).
	if err := s.store.EnsureDnaBackfillIndex(ctx); err != nil {
		s.errs.Capture(ctx, "aggregate", "dna_index", err, nil)
		return
	}
	log.Printf("aggregate/dna: backfill starting (batch %d)", dnaBackfillBatch)
	var after string
	var total int
	for ctx.Err() == nil {
		docs, err := s.store.DnaBackfillBatch(ctx, after, dnaBackfillBatch)
		if err != nil {
			s.errs.Capture(ctx, "aggregate", "dna_backfill", err, nil)
			select {
			case <-ctx.Done():
				return
			case <-time.After(30 * time.Second):
			}
			continue
		}
		if len(docs) == 0 {
			break
		}
		incs := make(map[string]bson.M)
		for _, doc := range docs {
			after = doc.MatchID
			claimed, err := s.store.ClaimDnaBench(ctx, doc.MatchID)
			if err != nil || !claimed {
				continue
			}
			if err := s.foldDna(ctx, doc, incs); err != nil {
				s.errs.Capture(ctx, "aggregate", "dna_fold", err, map[string]string{"matchId": doc.MatchID})
			}
		}
		if err := s.flush(ctx, s.stats, incs); err != nil {
			s.errs.Capture(ctx, "aggregate", "dna_flush", err, nil)
		}
		total += len(docs)
		if total%25000 == 0 {
			log.Printf("aggregate/dna: backfill progress %d matches", total)
		}
		// Arka plan nezaketi: kullanıcı yolunu boğmadan yavaşça tara.
		select {
		case <-ctx.Done():
			return
		case <-time.After(200 * time.Millisecond):
		}
	}
	if ctx.Err() != nil {
		return // yarıda kesildi: işaret koyma, sonraki açılış kaldığı yerden sürer
	}
	_, err := s.meta.UpdateOne(ctx, bson.M{"_id": "dna_backfill"},
		bson.M{"$set": bson.M{"doneAt": time.Now()}}, options.Update().SetUpsert(true))
	if err != nil {
		s.errs.Capture(ctx, "aggregate", "dna_backfill", err, nil)
	}
	if err := s.store.DropDnaBackfillIndex(ctx); err != nil {
		s.errs.Capture(ctx, "aggregate", "dna_index", err, nil)
	}
	log.Printf("aggregate/dna: backfill done (%d matches scanned)", total)
}

// DnaBench: bir tier'ın (opsiyonel rol filtresiyle) toplam DNA sayaçları —
// benchmark radar katmanının okuma yolu. Patch filtresi YOK: davranış
// eksenleri patch'ler arasında kararlı, geniş örneklem > tazelik. tier ""
// = tüm tier'lar, role "" = tüm roller. Dönen BenchSums
// insight.AxesFromSums ile eksene çevrilir (oyuncuyla AYNI karışım).
func (s *Service) DnaBench(ctx context.Context, queue int, tier, role string) (insight.BenchSums, error) {
	match := bson.M{"queue": queue, "dna.n": bson.M{"$gt": 0}}
	if tier != "" {
		match["tier"] = tier
	}
	if role != "" {
		match["role"] = role
	}
	cur, err := s.stats.Aggregate(ctx, []bson.M{
		{"$match": match},
		{"$group": bson.M{
			"_id": nil,
			"n":   bson.M{"$sum": "$dna.n"},
			"ag":  bson.M{"$sum": "$dna.ag"},
			"ob":  bson.M{"$sum": "$dna.ob"},
			"di":  bson.M{"$sum": "$dna.di"},
			"ec":  bson.M{"$sum": "$dna.ec"},
			"vi":  bson.M{"$sum": "$dna.vi"},
			"tp":  bson.M{"$sum": "$dna.tp"},
			"tpn": bson.M{"$sum": "$dna.tpn"},
			"kp":  bson.M{"$sum": "$dna.kp"},
			"kpn": bson.M{"$sum": "$dna.kpn"},
			"w":   bson.M{"$sum": "$dna.w"},
			"sw":  bson.M{"$sum": "$dna.sw"},
		}},
	})
	if err != nil {
		return insight.BenchSums{}, err
	}
	var out []bson.M
	if err := cur.All(ctx, &out); err != nil || len(out) == 0 {
		return insight.BenchSums{}, err
	}
	g := out[0]
	i64 := func(k string) int64 {
		switch v := g[k].(type) {
		case int64:
			return v
		case int32:
			return int64(v)
		case float64:
			return int64(v)
		}
		return 0
	}
	f := func(k string) float64 { return float64(i64(k)) / 1000 }
	return insight.BenchSums{
		N:         int(i64("n")),
		Agg:       f("ag"),
		Obj:       f("ob"),
		Disc:      f("di"),
		Eco:       f("ec"),
		Vis:       f("vi"),
		Tempo:     f("tp"),
		TempoN:    int(i64("tpn")),
		Kp:        f("kp"),
		KpN:       int(i64("kpn")),
		Wins:      int(i64("w")),
		ShortWins: int(i64("sw")),
	}, nil
}

// PlayerTier: oyuncunun güncel solo ladder tier'ı (benchmark seçimi için;
// ladder'da yoksa boş döner).
func (s *Service) PlayerTier(ctx context.Context, puuid string) (string, error) {
	tiers, err := s.store.TiersByPUUIDs(ctx, []string{puuid})
	if err != nil {
		return "", err
	}
	return tiers[puuid], nil
}

// foldDna: tek maçın derivedTl bloklarından dna.* katkıları (fold-time
// bloğun derivedTl'den beslenen ikizi).
func (s *Service) foldDna(ctx context.Context, doc storage.MatchDoc, incs map[string]bson.M) error {
	var m matchPayload
	if err := bson.Unmarshal(doc.Data, &m); err != nil {
		return fmt.Errorf("unmarshal match: %w", err)
	}
	if !aggQueues[m.Info.QueueID] || m.Info.GameDuration < 300 || len(doc.DerivedTl) == 0 {
		return nil
	}
	patch := patchOf(m.Info.GameVersion)
	tier := s.matchTier(ctx, doc.Participants)
	prefix := fmt.Sprintf("%s|%d|%s|%s|", patch, m.Info.QueueID, tier, platformOf(doc.MatchID))

	inc := func(id, field string, by int64) {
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

	for _, p := range m.Info.Participants {
		if p.ChampionName == "" || p.PUUID == "" {
			continue
		}
		blk, ok := doc.DerivedTl[p.PUUID]
		if !ok || blk.Sv < 2 {
			continue
		}
		role := p.TeamPosition
		if role == "" {
			role = "UNKNOWN"
		}
		id := prefix + p.ChampionName + "|" + role
		durMin := math.Max(1, float64(m.Info.GameDuration)/60)
		cspm := float64(p.TotalMinionsKilled+p.NeutralMinionsKilled) / durMin
		kp := -1.0
		if d, ok := doc.Derived[p.PUUID]; ok {
			cspm = d.Cspm
			if d.Kp != nil {
				kp = *d.Kp
			}
		}
		tlf := blk.TlFeatures
		c := insight.ContribsFor(&tlf, role, durMin, cspm,
			float64(p.VisionScore)/durMin, float64(p.Deaths)/durMin, kp, blk.CoreSec)
		sc := func(v float64) int64 { return int64(math.Round(v * 1000)) }
		inc(id, "dna.n", 1)
		inc(id, "dna.ag", sc(c.Agg))
		inc(id, "dna.ob", sc(c.Obj))
		inc(id, "dna.di", sc(c.Disc))
		inc(id, "dna.ec", sc(c.Eco))
		inc(id, "dna.vi", sc(c.Vis))
		if c.HasTempo {
			inc(id, "dna.tp", sc(c.Tempo))
			inc(id, "dna.tpn", 1)
		}
		if c.HasKp {
			inc(id, "dna.kp", sc(c.Kp))
			inc(id, "dna.kpn", 1)
		}
		if p.Win {
			inc(id, "dna.w", 1)
			if durMin < 28 {
				inc(id, "dna.sw", 1)
			}
		}
	}
	return nil
}
