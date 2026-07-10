package storage

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

// Cache wraps Redis for two jobs:
//  1. TTL'd JSON caching in front of MongoDB/Riot (hot summoner profiles etc.)
//  2. A durable work queue (LPUSH/BRPOPLPUSH) so match-ingestion jobs survive
//     restarts instead of being lost when we hit Riot's rate limit.
type Cache struct {
	rdb *redis.Client
}

func NewCache(addr string) *Cache {
	return &Cache{rdb: redis.NewClient(&redis.Options{Addr: addr})}
}

func (c *Cache) Ping(ctx context.Context) error {
	return c.rdb.Ping(ctx).Err()
}

func (c *Cache) Close() error { return c.rdb.Close() }

// --- JSON cache ---

// ErrCacheMiss is returned by GetJSON when the key does not exist.
var ErrCacheMiss = errors.New("storage: cache miss")

func (c *Cache) GetJSON(ctx context.Context, key string, out any) error {
	b, err := c.rdb.Get(ctx, key).Bytes()
	if errors.Is(err, redis.Nil) {
		return ErrCacheMiss
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (c *Cache) SetJSON(ctx context.Context, key string, v any, ttl time.Duration) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return c.rdb.Set(ctx, key, b, ttl).Err()
}

// --- durable work queue ---

const (
	queueKey      = "reportgg:jobs"            // pending jobs (interactive priority)
	legacyColdKey = "reportgg:jobs:cold"       // eski tek FIFO — açılışta bölgesel kuyruklara taşınır
	coldKeyPrefix = "reportgg:jobs:cold:"      // bölge başına İNDİRME kuyruğu (fetch_match/fetch_timeline)
	seedKeyPrefix = "reportgg:jobs:seed:"      // bölge başına KEŞİF kuyruğu (backfill_player/fetch_account)
	processingKey = "reportgg:jobs:processing" // in-flight jobs (crash recovery)
	queuesV2Flag  = "reportgg:queues:v2"       // tek seferlik cold→cold+seed ayrıştırması yapıldı işareti
)

// Clusters are Riot's regional routing values — one cold queue + worker pool
// per cluster, so all four rate-limit budgets fill simultaneously (a single
// FIFO used to lock onto whichever region happened to be at the front).
var Clusters = []string{"europe", "asia", "americas", "sea"}

// Job is a unit of background work, e.g. fetching one match from Riot.
type Job struct {
	Kind    string `json:"kind"`   // "fetch_match" | "fetch_timeline" | "backfill_player" | "fetch_account"
	Region  string `json:"region"` // regional cluster (europe/asia/americas/sea)
	MatchID string `json:"matchId,omitempty"`
	PUUID   string `json:"puuid,omitempty"`
	// Platform: identity jobs need the platform (tr1/kr/...) alongside the
	// regional cluster — Account-V1 routes regionally but the player row
	// stores the platform.
	Platform string `json:"platform,omitempty"`
	Cold     bool   `json:"cold,omitempty"` // requeue back to a cold queue on recovery
	// Retries: geçici hata sonrası yeniden kuyruklama sayacı (worker 5'te düşürür).
	Retries int `json:"retries,omitempty"`
}

// knownCluster reports whether the cluster has dedicated regional queues.
func knownCluster(cluster string) bool {
	for _, c := range Clusters {
		if c == cluster {
			return true
		}
	}
	return false
}

// jobQueueKey routes a background job to its home queue: download work
// (fetch_match/fetch_timeline) goes to the cold queue, discovery work
// (backfill_player/fetch_account) to the seed queue. Discovery jobs multiply
// into download jobs, so mixing them in one FIFO let million-deep discovery
// runs starve downloads for days. Unknown clusters fall back to the legacy
// key so nothing is ever silently dropped.
func jobQueueKey(j Job) string {
	if !knownCluster(j.Region) {
		return legacyColdKey
	}
	switch j.Kind {
	case "backfill_player", "fetch_account":
		return seedKeyPrefix + j.Region
	default:
		return coldKeyPrefix + j.Region
	}
}

// Enqueue pushes a job onto the durable queue.
func (c *Cache) Enqueue(ctx context.Context, j Job) error {
	b, err := json.Marshal(j)
	if err != nil {
		return err
	}
	return c.rdb.LPush(ctx, queueKey, b).Err()
}

// Dequeue blocks up to timeout for the next job, atomically moving it to the
// processing list so it is not lost if the worker crashes mid-flight.
// Returns (nil, nil) on timeout.
func (c *Cache) Dequeue(ctx context.Context, timeout time.Duration) (*Job, error) {
	b, err := c.rdb.BLMove(ctx, queueKey, processingKey, "RIGHT", "LEFT", timeout).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var j Job
	if err := json.Unmarshal(b, &j); err != nil {
		return nil, err
	}
	return &j, nil
}

// EnqueueCold pushes a low-priority job onto its cluster's cold or seed queue
// (routed by Job.Region + Kind). Regional worker pools drain these, so
// user-triggered updates never wait behind ladder ingestion.
func (c *Cache) EnqueueCold(ctx context.Context, j Job) error {
	j.Cold = true
	b, err := json.Marshal(j)
	if err != nil {
		return err
	}
	return c.rdb.LPush(ctx, jobQueueKey(j), b).Err()
}

// DequeueRegional pops the next background job for one cluster, preferring
// the primary queue and falling back to the secondary; blocks up to timeout on
// the primary when both are empty. Download-preferring workers keep the Riot
// budget on fetch_match while discovery still progresses via the seed-
// preferring worker. Returns (nil, nil) on timeout.
func (c *Cache) DequeueRegional(ctx context.Context, cluster string, preferSeed bool, timeout time.Duration) (*Job, error) {
	primary, secondary := coldKeyPrefix+cluster, seedKeyPrefix+cluster
	if preferSeed {
		primary, secondary = secondary, primary
	}
	b, err := c.rdb.LMove(ctx, primary, processingKey, "RIGHT", "LEFT").Bytes()
	if errors.Is(err, redis.Nil) {
		b, err = c.rdb.LMove(ctx, secondary, processingKey, "RIGHT", "LEFT").Bytes()
	}
	if errors.Is(err, redis.Nil) {
		b, err = c.rdb.BLMove(ctx, primary, processingKey, "RIGHT", "LEFT", timeout).Bytes()
	}
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var j Job
	if err := json.Unmarshal(b, &j); err != nil {
		return nil, err
	}
	return &j, nil
}

// ColdQueueLength reports total pending background jobs across all regional
// cold+seed queues plus any not-yet-migrated legacy jobs (admin dashboard).
func (c *Cache) ColdQueueLength(ctx context.Context) (int64, error) {
	total, err := c.rdb.LLen(ctx, legacyColdKey).Result()
	if err != nil {
		return 0, err
	}
	for _, cluster := range Clusters {
		for _, prefix := range []string{coldKeyPrefix, seedKeyPrefix} {
			n, err := c.rdb.LLen(ctx, prefix+cluster).Result()
			if err != nil {
				return 0, err
			}
			total += n
		}
	}
	return total, nil
}

// ColdQueueLengths reports the pending backlog per cluster and queue tier
// (keys like "europe", "europe:seed"; "legacy" if migration is unfinished).
func (c *Cache) ColdQueueLengths(ctx context.Context) (map[string]int64, error) {
	out := make(map[string]int64, 2*len(Clusters)+1)
	for _, cluster := range Clusters {
		n, err := c.rdb.LLen(ctx, coldKeyPrefix+cluster).Result()
		if err != nil {
			return nil, err
		}
		out[cluster] = n
		if n, err = c.rdb.LLen(ctx, seedKeyPrefix+cluster).Result(); err != nil {
			return nil, err
		}
		out[cluster+":seed"] = n
	}
	if n, _ := c.rdb.LLen(ctx, legacyColdKey).Result(); n > 0 {
		out["legacy"] = n
	}
	return out, nil
}

// MigrateLegacyColdQueue moves jobs from the old single cold FIFO onto the
// regional cold/seed queues, oldest first so FIFO order survives. Batched;
// safe to call on every startup (no-op once empty). Nothing consumes the
// legacy key anymore, so LRange+LTrim cannot race a reader.
func (c *Cache) MigrateLegacyColdQueue(ctx context.Context) (int64, error) {
	const batch = 5000
	var moved int64
	for ctx.Err() == nil {
		vals, err := c.rdb.LRange(ctx, legacyColdKey, int64(-batch), -1).Result()
		if err != nil {
			return moved, err
		}
		if len(vals) == 0 {
			return moved, nil
		}
		pipe := c.rdb.Pipeline()
		// Sağ uç = en eski = tüketim ucu. En eskiden başlayıp LPush: her yeni
		// eleman soldan girer, en eski sağ uçta (sırada önde) kalır — FIFO korunur.
		for i := len(vals) - 1; i >= 0; i-- {
			var j Job
			dest := legacyColdKey + ":dead" // parse edilemeyen/bölgesiz iş: dead-letter
			if json.Unmarshal([]byte(vals[i]), &j) == nil {
				if k := jobQueueKey(j); k != legacyColdKey {
					dest = k // legacy'ye geri yazmak trim edilen listeyi bozar
				}
			}
			pipe.LPush(ctx, dest, vals[i])
		}
		pipe.LTrim(ctx, legacyColdKey, 0, int64(-len(vals)-1))
		if _, err := pipe.Exec(ctx); err != nil {
			return moved, err
		}
		moved += int64(len(vals))
	}
	return moved, ctx.Err()
}

// SplitColdQueues is a one-time rebuild for regional cold queues written
// before the cold/seed split: discovery jobs are peeled off into the seed
// queues, order preserved. MUST run before worker pools spawn (it rebuilds
// via a temp key + RENAME; a concurrent consumer would miss jobs). Returns
// immediately on later startups via a Redis flag.
func (c *Cache) SplitColdQueues(ctx context.Context) (int64, error) {
	done, err := c.rdb.SetNX(ctx, queuesV2Flag, 1, 0).Result()
	if err != nil {
		return 0, err
	}
	if !done {
		return 0, nil // ayrıştırma daha önce yapılmış
	}
	const batch = 5000
	var moved int64
	for _, cluster := range Clusters {
		src := coldKeyPrefix + cluster
		tmp := src + ":rebuild"
		// Kuyruk ucundan (en eski) yürü, hedeflere en-eskiden LPush: en eski
		// eleman hedefin sağ (tüketim) ucunda kalır — FIFO korunur.
		// TxPipeline: LPush+LTrim atomik, çökmede iş kaybolmaz.
		for ctx.Err() == nil {
			vals, err := c.rdb.LRange(ctx, src, int64(-batch), -1).Result()
			if err != nil {
				return moved, err
			}
			if len(vals) == 0 {
				break
			}
			pipe := c.rdb.TxPipeline()
			for i := len(vals) - 1; i >= 0; i-- {
				var j Job
				dest := tmp
				if json.Unmarshal([]byte(vals[i]), &j) == nil && jobQueueKey(j) != src {
					dest = jobQueueKey(j)
					moved++
				}
				pipe.LPush(ctx, dest, vals[i])
			}
			pipe.LTrim(ctx, src, 0, int64(-len(vals)-1))
			if _, err := pipe.Exec(ctx); err != nil {
				return moved, err
			}
		}
		if ctx.Err() != nil {
			return moved, ctx.Err()
		}
		// tmp = indirme işleri, orijinal sırada; src artık boş → yerine geçir.
		if c.rdb.Exists(ctx, tmp).Val() > 0 {
			if err := c.rdb.Rename(ctx, tmp, src).Err(); err != nil {
				return moved, err
			}
		}
	}
	return moved, nil
}

// --- queued-match dedup ---

const (
	queuedMarkPrefix = "reportgg:queued:" // matchID → "kuyrukta bekliyor" işareti
	queuedMarkTTL    = 7 * 24 * time.Hour // sızıntı sigortası: kayıp işaret en fazla 1 hafta bloklar
)

// MarkQueued atomically claims a match id before enqueueing (SET NX). False
// means another backfill already queued the same match — skip it. The TTL
// guarantees a mark orphaned by a crash can never block a match forever.
func (c *Cache) MarkQueued(ctx context.Context, matchID string) (bool, error) {
	return c.rdb.SetNX(ctx, queuedMarkPrefix+matchID, 1, queuedMarkTTL).Result()
}

// UnmarkQueued releases the claim once the match is stored (or found stored).
func (c *Cache) UnmarkQueued(ctx context.Context, matchID string) error {
	return c.rdb.Del(ctx, queuedMarkPrefix+matchID).Err()
}

// Ack removes a completed job from the processing list.
func (c *Cache) Ack(ctx context.Context, j *Job) error {
	b, err := json.Marshal(j)
	if err != nil {
		return err
	}
	return c.rdb.LRem(ctx, processingKey, 1, b).Err()
}

// QueueLengths reports pending and in-flight job counts (admin dashboard).
func (c *Cache) QueueLengths(ctx context.Context) (pending, processing int64, err error) {
	if pending, err = c.rdb.LLen(ctx, queueKey).Result(); err != nil {
		return 0, 0, err
	}
	processing, err = c.rdb.LLen(ctx, processingKey).Result()
	return pending, processing, err
}

// UpdateCooldown sets a per-player cooldown key; returns false if one is
// already active (i.e. the player was updated less than ttl ago).
func (c *Cache) UpdateCooldown(ctx context.Context, puuid string, ttl time.Duration) (bool, error) {
	return c.rdb.SetNX(ctx, "reportgg:cooldown:"+puuid, 1, ttl).Result()
}

// RequeueStuck moves any jobs left in the processing list (from a previous
// crash) back onto their home queue (cold jobs → cold queue). Call once at
// startup.
func (c *Cache) RequeueStuck(ctx context.Context) (int, error) {
	n := 0
	for {
		b, err := c.rdb.RPop(ctx, processingKey).Bytes()
		if errors.Is(err, redis.Nil) {
			return n, nil
		}
		if err != nil {
			return n, err
		}
		dest := queueKey
		var j Job
		if json.Unmarshal(b, &j) == nil && j.Cold {
			dest = jobQueueKey(j)
		}
		if err := c.rdb.LPush(ctx, dest, b).Err(); err != nil {
			return n, err
		}
		n++
	}
}

// --- crawler state (cursor + status live in Redis so restarts resume) ---

// SetCrawlState stores an arbitrary crawler JSON blob without expiry.
func (c *Cache) SetCrawlState(ctx context.Context, key string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return c.rdb.Set(ctx, "reportgg:crawl:"+key, b, 0).Err()
}

// GetCrawlState loads a crawler JSON blob; ErrCacheMiss when absent.
func (c *Cache) GetCrawlState(ctx context.Context, key string, out any) error {
	b, err := c.rdb.Get(ctx, "reportgg:crawl:"+key).Bytes()
	if errors.Is(err, redis.Nil) {
		return ErrCacheMiss
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}
