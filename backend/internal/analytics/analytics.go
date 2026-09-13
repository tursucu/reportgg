package analytics

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Analytics ingests anonymous usage events from the frontend and answers the
// admin dashboard's questions: who is on the site right now, how long do
// sessions last, which pages get visited.
//
// Design: the frontend sends `pageview` on every route change and `heartbeat`
// every 30s while the tab is visible. Live visitors = distinct sessions that
// signalled within the last 2 minutes (Redis sorted set). Durable session
// stats live in MongoDB: one doc per session (first/last seen, pageviews) and
// one counter doc per (path, day).
//
// 2026-09-14 EKLEME — onaysız sayım: `hit` olayı sessionId taşımaz, ziyaretçi
// ayrımı günlük-tuzlu IP+UA özetiyle (HyperLogLog) yapılır. Ayrıntı ve gizlilik
// gerekçesi: visitors.go. Onaylı beacon (pageview/heartbeat) aynen sürer;
// panelde iki kolon yan yana durur.
type Analytics struct {
	rdb      *redis.Client
	sessions *mongo.Collection
	pages    *mongo.Collection
	daily    *mongo.Collection // web_daily: {_id: "YYYY-MM-DD", pageviews, visitors}

	salt saltCache // günlük ziyaretçi tuzu (visitors.go)
	cf   cfConfig  // Cloudflare karşılaştırması (cloudflare.go)
}

const (
	liveKey    = "reportgg:live" // ZSET sessionId → last-seen unix
	liveWindow = 2 * time.Minute // "on the site now" horizon
	maxBody    = 1024            // event payloads are tiny; reject bigger
)

func New(redisAddr string, db *mongo.Database) (*Analytics, error) {
	a := &Analytics{
		rdb:      redis.NewClient(&redis.Options{Addr: redisAddr}),
		sessions: db.Collection("web_sessions"),
		pages:    db.Collection("web_pageviews"),
		daily:    db.Collection("web_daily"),
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := a.sessions.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "lastSeen", Value: -1}},
	})
	if err != nil {
		return nil, err
	}
	_, err = a.pages.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "day", Value: 1}, {Key: "count", Value: -1}},
	})
	return a, err
}

// --- ingest ---

type event struct {
	SessionID string `json:"sessionId"`
	Type      string `json:"type"` // pageview | heartbeat | hit
	Path      string `json:"path"`
}

// Handler accepts POST /events. Fire-and-forget from the client's viewpoint:
// it always answers 204 quickly; failures are the server's problem.
func (a *Analytics) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		var ev event
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(&ev); err != nil ||
			len(ev.Path) > 200 {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()

		// `hit`: çerezsiz/onaysız sayım — sessionId YOKTUR (bilerek).
		if ev.Type == "hit" {
			if ev.Path == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			a.recordHit(ctx, r, ev.Path)
			w.WriteHeader(http.StatusNoContent)
			return
		}

		// Onaylı beacon: sessionId zorunlu (davranış değişmedi).
		if ev.SessionID == "" || len(ev.SessionID) > 64 {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		a.record(ctx, ev)
		w.WriteHeader(http.StatusNoContent)
	})
}

func (a *Analytics) record(ctx context.Context, ev event) {
	now := time.Now()

	// live presence (both event types refresh it)
	a.rdb.ZAdd(ctx, liveKey, redis.Z{Score: float64(now.Unix()), Member: ev.SessionID})

	inc := bson.M{}
	if ev.Type == "pageview" {
		inc["pageviews"] = 1
	}
	update := bson.M{
		"$setOnInsert": bson.M{"firstSeen": now},
		"$set":         bson.M{"lastSeen": now},
	}
	if len(inc) > 0 {
		update["$inc"] = inc
	}
	a.sessions.UpdateByID(ctx, ev.SessionID, update, options.Update().SetUpsert(true))

	if ev.Type == "pageview" && ev.Path != "" {
		day := now.UTC().Format("2006-01-02")
		a.pages.UpdateOne(ctx,
			bson.M{"_id": ev.Path + "|" + day},
			bson.M{
				"$setOnInsert": bson.M{"path": ev.Path, "day": day},
				"$inc":         bson.M{"count": 1},
			},
			options.Update().SetUpsert(true))
	}
}

// --- admin queries ---

// LiveVisitors counts sessions that signalled within the live window.
func (a *Analytics) LiveVisitors(ctx context.Context) (int, error) {
	cutoff := time.Now().Add(-liveWindow).Unix()
	a.rdb.ZRemRangeByScore(ctx, liveKey, "-inf", strconv.FormatInt(cutoff, 10))
	n, err := a.rdb.ZCard(ctx, liveKey).Result()
	return int(n), err
}

// Summary aggregates sessions active in the last `days`.
type Summary struct {
	Sessions        int
	Pageviews       int
	AvgDurationSec  float64
	PagesPerSession float64
}

func (a *Analytics) Summary(ctx context.Context, days int) (*Summary, error) {
	since := time.Now().AddDate(0, 0, -days)
	cur, err := a.sessions.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"lastSeen": bson.M{"$gte": since}}}},
		{{Key: "$group", Value: bson.M{
			"_id":       nil,
			"sessions":  bson.M{"$sum": 1},
			"pageviews": bson.M{"$sum": "$pageviews"},
			"totalDurMs": bson.M{"$sum": bson.M{
				"$subtract": []any{"$lastSeen", "$firstSeen"},
			}},
		}}},
	})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Sessions   int     `bson:"sessions"`
		Pageviews  int     `bson:"pageviews"`
		TotalDurMs float64 `bson:"totalDurMs"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 || rows[0].Sessions == 0 {
		return &Summary{}, nil
	}
	r := rows[0]
	return &Summary{
		Sessions:        r.Sessions,
		Pageviews:       r.Pageviews,
		AvgDurationSec:  r.TotalDurMs / 1000 / float64(r.Sessions),
		PagesPerSession: float64(r.Pageviews) / float64(r.Sessions),
	}, nil
}

// PageCount is one row of the top-pages table.
type PageCount struct {
	Path  string
	Count int
}

func (a *Analytics) TopPages(ctx context.Context, days, limit int) ([]PageCount, error) {
	since := time.Now().UTC().AddDate(0, 0, -days).Format("2006-01-02")
	cur, err := a.pages.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"day": bson.M{"$gte": since}}}},
		{{Key: "$group", Value: bson.M{"_id": "$path", "count": bson.M{"$sum": "$count"}}}},
		{{Key: "$sort", Value: bson.M{"count": -1}}},
		{{Key: "$limit", Value: limit}},
	})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Path  string `bson:"_id"`
		Count int    `bson:"count"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	out := make([]PageCount, len(rows))
	for i, r := range rows {
		out[i] = PageCount{Path: r.Path, Count: r.Count}
	}
	return out, nil
}
