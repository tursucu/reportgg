// Canlı veri doğrulaması (DNA faz 2): gerçek Mongo'daki maçlardan eksenleri
// yeniden hesaplar, champion_stats'taki dna.* sayaçlarının değişmezlerini
// denetler ve eksen dağılımlarını (doygunluk/taban çökmesi) raporlar.
//
// Varsayılan `go test ./...` koşusunda ATLANIR — Mongo gerektirir. Çalıştırmak:
//
//	DNA_VERIFY=1 go test ./internal/insight -run TestLive -v
//
// Env: MONGO_URI (default mongodb://localhost:27017), MONGO_DB (default reportgg),
// DNA_VERIFY_SAMPLE (default 2000 maç).
package insight

import (
	"context"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/tursucu/reportgg/backend/internal/storage"
)

func liveDB(t *testing.T) (*mongo.Database, func()) {
	t.Helper()
	if os.Getenv("DNA_VERIFY") == "" {
		t.Skip("DNA_VERIFY boş — canlı Mongo doğrulaması atlandı")
	}
	uri := os.Getenv("MONGO_URI")
	if uri == "" {
		uri = "mongodb://localhost:27017"
	}
	name := os.Getenv("MONGO_DB")
	if name == "" {
		name = "reportgg"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cl, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		t.Fatalf("mongo connect: %v", err)
	}
	if err := cl.Ping(ctx, nil); err != nil {
		t.Fatalf("mongo ping: %v", err)
	}
	return cl.Database(name), func() { _ = cl.Disconnect(context.Background()) }
}

// dist: bir eksenin örneklem dağılımı (doygunluk teşhisi).
type dist struct {
	vals []float64
}

func (d *dist) add(v float64) { d.vals = append(d.vals, v) }

// report: 0-1 aralığındaki eksen katkıları için doygunluk yüzdeleriyle,
// ham girdiler (unit01=false) için yalnız yüzdeliklerle raporlar.
func (d *dist) report(t *testing.T, name string, unit01 bool) {
	t.Helper()
	if len(d.vals) == 0 {
		t.Logf("%-11s örneklem yok", name)
		return
	}
	s := append([]float64(nil), d.vals...)
	sort.Float64s(s)
	q := func(p float64) float64 { return s[int(math.Min(float64(len(s)-1), p*float64(len(s))))] }
	var sum, cap1, floor0 float64
	for _, v := range s {
		sum += v
		if v >= 0.995 {
			cap1++
		}
		if v <= 0.005 {
			floor0++
		}
	}
	n := float64(len(s))
	tail := ""
	if unit01 {
		tail = fmt.Sprintf("  tavanda(≥1)=%.1f%% tabanda(=0)=%.1f%%", 100*cap1/n, 100*floor0/n)
	}
	t.Logf("%-11s n=%-6d ort=%.3f  p05=%.3f p25=%.3f p50=%.3f p75=%.3f p95=%.3f%s",
		name, len(s), sum/n, q(0.05), q(0.25), q(0.50), q(0.75), q(0.95), tail)
}

type liveParticipant struct {
	PUUID                string `bson:"puuid"`
	TeamPosition         string `bson:"teamPosition"`
	ChampionName         string `bson:"championName"`
	Deaths               int    `bson:"deaths"`
	TotalMinionsKilled   int    `bson:"totalMinionsKilled"`
	NeutralMinionsKilled int    `bson:"neutralMinionsKilled"`
	VisionScore          int    `bson:"visionScore"`
	Win                  bool   `bson:"win"`
}

type liveMatch struct {
	Info struct {
		GameDuration int               `bson:"gameDuration"`
		QueueID      int               `bson:"queueId"`
		Participants []liveParticipant `bson:"participants"`
	} `bson:"info"`
}

// TestLiveAxisDistribution: gerçek maçlardan eksen katkılarını yeniden
// hesaplar. Amaç iki soru: (1) hesap gerçek veride çalışıyor mu, (2) eksenler
// ayırt edici mi yoksa tavana/tabana yapışık mı (radar okunabilirliği).
func TestLiveAxisDistribution(t *testing.T) {
	db, done := liveDB(t)
	defer done()

	limit := int64(2000)
	if v := os.Getenv("DNA_VERIFY_SAMPLE"); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			limit = n
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	// $natural:-1 (ters ekleme sırası) örneklem: matches'ta genel gameEndTs
	// indeksi YOK (yalnız kısmi indeksler var) — gameEndTs'e göre sort
	// istemek 1.2M dokümanı belleğe çeker ve zaman aşımına uğrar. Ters
	// doğal sıra EN SON İNEN maçları verir; sv:2 blokları oradadır
	// (ileri doğal sıra en eski maçları verir, onlarda sv yok).
	cur, err := db.Collection("matches").Find(ctx,
		bson.M{"tla": true, "derivedTl": bson.M{"$exists": true}},
		options.Find().SetSort(bson.D{{Key: "$natural", Value: -1}}).SetLimit(limit))
	if err != nil {
		t.Fatalf("find matches: %v", err)
	}
	defer cur.Close(ctx)

	var sums BenchSums
	dists := map[string]*dist{
		AxAggression: {}, AxObjective: {}, AxDiscipline: {},
		AxEconomy: {}, AxVision: {}, AxTempo: {},
	}
	coreSec := &dist{}
	// Ham girdiler: eksen kalibrasyonunun dayandığı büyüklükler. Doygunluk
	// çıkarsa suçlu formül mü yoksa varsayılan bant mı, buradan görülür.
	rawDeathPm, rawD1, rawObj, rawEarlyKA := &dist{}, &dist{}, &dist{}, &dist{}
	var matches, rows, noTempo, noKp int
	for cur.Next(ctx) {
		var doc storage.MatchDoc
		if err := cur.Decode(&doc); err != nil {
			t.Fatalf("decode: %v", err)
		}
		var m liveMatch
		if err := bson.Unmarshal(doc.Data, &m); err != nil {
			continue
		}
		if m.Info.GameDuration < 300 {
			continue
		}
		matches++
		for _, p := range m.Info.Participants {
			blk, ok := doc.DerivedTl[p.PUUID]
			if !ok || blk.Sv < 2 {
				continue
			}
			role := p.TeamPosition
			if role == "" {
				role = "UNKNOWN"
			}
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
			c := ContribsFor(&tlf, role, durMin, cspm,
				float64(p.VisionScore)/durMin, float64(p.Deaths)/durMin, kp, blk.CoreSec)
			sums.Add(c, p.Win, durMin)
			rows++
			rawDeathPm.add(float64(p.Deaths) / durMin)
			rawD1.add(float64(tlf.D1))
			rawObj.add(float64(tlf.Ob1 + tlf.Ob2 + tlf.Ob3))
			rawEarlyKA.add(float64(tlf.K1) + 0.6*float64(tlf.A1) + 0.7*float64(tlf.Rk))
			dists[AxAggression].add(c.Agg)
			dists[AxObjective].add(c.Obj)
			dists[AxDiscipline].add(c.Disc)
			dists[AxEconomy].add(c.Eco)
			dists[AxVision].add(c.Vis)
			if c.HasTempo {
				dists[AxTempo].add(c.Tempo)
				coreSec.add(float64(blk.CoreSec))
			} else {
				noTempo++
			}
			if !c.HasKp {
				noKp++
			}
			// Değişmez: her katkı 0-1 aralığında olmalı.
			for name, v := range map[string]float64{
				"agg": c.Agg, "obj": c.Obj, "disc": c.Disc,
				"eco": c.Eco, "vis": c.Vis, "tempo": c.Tempo,
			} {
				if v < 0 || v > 1 {
					t.Fatalf("%s katkısı aralık dışı: %v (maç %s)", name, v, doc.MatchID)
				}
			}
		}
	}
	if rows == 0 {
		t.Fatal("sv2'li katılımcı bulunamadı — DNA hattı beslenmiyor")
	}
	t.Logf("örneklem: %d maç, %d sv2 katılımcı (tempo yok: %d, kp yok: %d)", matches, rows, noTempo, noKp)
	for _, k := range []string{AxAggression, AxTempo, AxObjective, AxDiscipline, AxEconomy, AxVision} {
		dists[k].report(t, k, true)
	}
	coreSec.report(t, "coreSec(sn)", false)
	rawDeathPm.report(t, "ham ölüm/dk", false)
	rawD1.report(t, "ham d1", false)
	rawObj.report(t, "ham obj", false)
	rawEarlyKA.report(t, "ham erkenKA", false)

	axes := AxesFromSums(sums)
	for _, a := range axes {
		t.Logf("eksen %-11s = %d", a.Key, a.Value)
		if a.Value < 0 || a.Value > 100 {
			t.Fatalf("eksen aralık dışı: %s=%d", a.Key, a.Value)
		}
	}
	if sums.N != rows {
		t.Fatalf("BenchSums.N (%d) katılımcı sayısıyla (%d) uyuşmuyor", sums.N, rows)
	}
}

// TestLiveDnaCounterInvariants: champion_stats'taki dna.* sayaçlarının
// tutarlılığı. Çift sayım, taşma ya da yanlış payda buradan yakalanır:
// her toplam 0..1000*n aralığında (katkılar 0-1, ×1000 ölçekli) ve
// alt sayaçlar paydayı aşamaz.
func TestLiveDnaCounterInvariants(t *testing.T) {
	db, done := liveDB(t)
	defer done()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	cur, err := db.Collection("champion_stats").Find(ctx,
		bson.M{"dna.n": bson.M{"$gt": 0}}, options.Find().SetLimit(5000))
	if err != nil {
		t.Fatalf("find champion_stats: %v", err)
	}
	defer cur.Close(ctx)

	type dnaDoc struct {
		ID    string `bson:"_id"`
		Games int64  `bson:"games"`
		Dna   struct {
			N   int64 `bson:"n"`
			Ag  int64 `bson:"ag"`
			Ob  int64 `bson:"ob"`
			Di  int64 `bson:"di"`
			Ec  int64 `bson:"ec"`
			Vi  int64 `bson:"vi"`
			Tp  int64 `bson:"tp"`
			Tpn int64 `bson:"tpn"`
			Kp  int64 `bson:"kp"`
			Kpn int64 `bson:"kpn"`
			W   int64 `bson:"w"`
			Sw  int64 `bson:"sw"`
		} `bson:"dna"`
	}
	var checked int
	for cur.Next(ctx) {
		var d dnaDoc
		if err := cur.Decode(&d); err != nil {
			t.Fatalf("decode: %v", err)
		}
		checked++
		n := d.Dna.N
		for name, v := range map[string]int64{
			"ag": d.Dna.Ag, "ob": d.Dna.Ob, "di": d.Dna.Di,
			"ec": d.Dna.Ec, "vi": d.Dna.Vi,
		} {
			if v < 0 || v > 1000*n {
				t.Fatalf("%s: dna.%s=%d, n=%d — 0..1000n dışında", d.ID, name, v, n)
			}
		}
		if d.Dna.Tpn > n || d.Dna.Kpn > n {
			t.Fatalf("%s: tpn=%d kpn=%d > n=%d", d.ID, d.Dna.Tpn, d.Dna.Kpn, n)
		}
		if d.Dna.Tp > 1000*d.Dna.Tpn || d.Dna.Kp > 1000*d.Dna.Kpn {
			t.Fatalf("%s: tp/kp toplamı kendi paydasını aşıyor", d.ID)
		}
		if d.Dna.W > n || d.Dna.Sw > d.Dna.W {
			t.Fatalf("%s: w=%d sw=%d n=%d — kazanç sayaçları tutarsız", d.ID, d.Dna.W, d.Dna.Sw, n)
		}
		// dna.n bucket'ın toplam maç sayısını AŞAMAZ (çift sayım kanıtı).
		if d.Games > 0 && n > d.Games {
			t.Fatalf("%s: dna.n=%d > games=%d — timeline katlaması çift saymış", d.ID, n, d.Games)
		}
	}
	if checked == 0 {
		t.Fatal("dna.n>0 olan champion_stats satırı yok — benchmark beslenmiyor")
	}
	t.Logf("%d champion_stats satırının dna.* değişmezleri doğrulandı", checked)
}
