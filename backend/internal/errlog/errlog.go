// Package errlog is the central error sink: every subsystem (crawler, worker,
// resolvers) reports failures here. Errors are grouped by a normalized
// fingerprint (source + kind + message with volatile parts masked), so the
// admin panel shows "this error, N times, first/last seen" instead of a raw
// log stream.
package errlog

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"log"
	"regexp"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Group is one aggregated error bucket.
type Group struct {
	Fingerprint string            `bson:"_id" json:"fingerprint"`
	Source      string            `bson:"source" json:"source"` // crawler | worker | resolver | riot
	Kind        string            `bson:"kind" json:"kind"`     // e.g. league_exp_fetch, match_fetch
	Message     string            `bson:"message" json:"message"`
	Count       int64             `bson:"count" json:"count"`
	FirstSeen   time.Time         `bson:"firstSeen" json:"firstSeen"`
	LastSeen    time.Time         `bson:"lastSeen" json:"lastSeen"`
	LastMeta    map[string]string `bson:"lastMeta" json:"lastMeta"` // platform, matchId... son örneğin bağlamı
	// Hourly: saat kovası ("2026010815") → olay sayısı. Count tüm-zamanlar
	// toplamı olduğundan düzeltilmiş hatalar sonsuza dek korkutucu görünüyordu
	// (kullanıcı geri bildirimi, 2026-07-08) — güncel hız bu kovalardan ölçülür.
	Hourly map[string]int64 `bson:"h,omitempty" json:"-"`
	// Okuma anında kovalardan hesaplanır; hata dindiyse kendiliğinden 0'a düşer.
	Count1h  int64 `bson:"-" json:"count1h"`
	Count24h int64 `bson:"-" json:"count24h"`
}

// hourKey formats a time to its UTC hour bucket key.
func hourKey(t time.Time) string { return t.UTC().Format("2006010215") }

type Logger struct {
	coll *mongo.Collection
}

func New(ctx context.Context, db *mongo.Database) (*Logger, error) {
	coll := db.Collection("error_logs")
	_, err := coll.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "lastSeen", Value: -1}},
	})
	if err != nil {
		return nil, err
	}
	return &Logger{coll: coll}, nil
}

// volatile parts masked out of messages before fingerprinting, so "player
// abc123 not found" and "player xyz789 not found" land in the same group.
var (
	reHex  = regexp.MustCompile(`[A-Za-z0-9_-]{20,}`)      // puuids, tokens
	reNum  = regexp.MustCompile(`\d+`)                     // ids, counts, ports
	reWS   = regexp.MustCompile(`\s+`)                     // collapse whitespace
	rePath = regexp.MustCompile(`https?://[^\s"]+`)        // urls
)

func normalize(msg string) string {
	msg = rePath.ReplaceAllString(msg, "<url>")
	msg = reHex.ReplaceAllString(msg, "<id>")
	msg = reNum.ReplaceAllString(msg, "<n>")
	msg = reWS.ReplaceAllString(msg, " ")
	if len(msg) > 300 {
		msg = msg[:300]
	}
	return msg
}

func fingerprint(source, kind, normMsg string) string {
	h := sha1.Sum([]byte(source + "\x00" + kind + "\x00" + normMsg))
	return hex.EncodeToString(h[:])
}

// Capture records one error occurrence into its group. Never fails the caller:
// logging must not take the data path down with it. Plain context cancellation
// (graceful shutdown aborting in-flight work) is not an error condition and is
// only written to stdout, not grouped.
func (l *Logger) Capture(ctx context.Context, source, kind string, err error, meta map[string]string) {
	if l == nil || err == nil {
		return
	}
	if errors.Is(err, context.Canceled) {
		log.Printf("[%s/%s] (shutdown) %v %v", source, kind, err, meta)
		return
	}
	norm := normalize(err.Error())
	fp := fingerprint(source, kind, norm)
	now := time.Now()

	update := bson.M{
		"$inc": bson.M{"count": 1, "h." + hourKey(now): 1},
		"$set": bson.M{
			"source":   source,
			"kind":     kind,
			"message":  norm,
			"lastSeen": now,
			"lastMeta": meta,
		},
		"$setOnInsert": bson.M{"firstSeen": now},
	}
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if _, e := l.coll.UpdateByID(cctx, fp, update, options.Update().SetUpsert(true)); e != nil {
		log.Printf("errlog: capture failed (%s/%s): %v", source, kind, e)
	}
	log.Printf("[%s/%s] %v %v", source, kind, err, meta)
}

// Groups returns error buckets seen within the last `days`, most recent first,
// with rolling 1h/24h counts computed from the hourly buckets. Housekeeping
// rides along: 7 gün sessiz kalan gruplar silinir, 48 saatten eski saat
// kovaları budanır (belge şişmesin).
func (l *Logger) Groups(ctx context.Context, days int, limit int64) ([]Group, error) {
	now := time.Now()

	// 7 gün hiç görülmemiş gruplar: hata "gitti" — listeyi kirletmesin.
	_, _ = l.coll.DeleteMany(ctx, bson.M{"lastSeen": bson.M{"$lt": now.AddDate(0, 0, -7)}})

	since := now.AddDate(0, 0, -days)
	cur, err := l.coll.Find(ctx,
		bson.M{"lastSeen": bson.M{"$gte": since}},
		options.Find().SetSort(bson.D{{Key: "lastSeen", Value: -1}}).SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var groups []Group
	if err := cur.All(ctx, &groups); err != nil {
		return nil, err
	}

	h1 := hourKey(now)
	h1prev := hourKey(now.Add(-time.Hour)) // saat sınırında tam 1s penceresi için
	cutoff24 := hourKey(now.Add(-24 * time.Hour))
	cutoff48 := hourKey(now.Add(-48 * time.Hour))
	for i := range groups {
		var stale bson.M
		for k, n := range groups[i].Hourly {
			if k == h1 || k == h1prev {
				groups[i].Count1h += n
			}
			if k >= cutoff24 { // anahtarlar sıralanabilir formatta (YYYYMMDDHH)
				groups[i].Count24h += n
			} else if k < cutoff48 {
				if stale == nil {
					stale = bson.M{}
				}
				stale["h."+k] = ""
			}
		}
		if stale != nil {
			_, _ = l.coll.UpdateByID(ctx, groups[i].Fingerprint, bson.M{"$unset": stale})
		}
	}
	return groups, nil
}
