package riot

import (
	"context"
	"strconv"
	"strings"
	"sync"
	"time"
)

// window is a sliding-window counter: at most `limit` events per `period`.
type window struct {
	limit  int
	period time.Duration
	events []time.Time // timestamps of recent requests, oldest first
}

// prune drops events that fell outside the window.
func (w *window) prune(now time.Time) {
	cutoff := now.Add(-w.period)
	i := 0
	for i < len(w.events) && w.events[i].Before(cutoff) {
		i++
	}
	w.events = w.events[i:]
}

// nextFree returns the zero time if a slot is free now, otherwise the moment
// the oldest event expires and a slot opens up.
func (w *window) nextFree(now time.Time) time.Time {
	w.prune(now)
	if len(w.events) < w.limit {
		return time.Time{}
	}
	return w.events[0].Add(w.period)
}

// Limit describes one rate-limit window (Count requests per Per duration).
type Limit struct {
	Count int
	Per   time.Duration
}

// headroom is the fraction of Riot's announced limits we allow ourselves to
// use (RATE_HEADROOM env). 0.95 = %5 emniyet payı: saat kayması/header
// gecikmesi gibi kenar durumlarda bile 429 sınırına yaklaşmayız. Startup'ta
// bir kez, worker'lar doğmadan önce set edilir.
var headroom = 1.0

// SetHeadroom clamps and applies the global safety margin (call once at boot).
func SetHeadroom(f float64) {
	if f < 0.5 {
		f = 0.5
	}
	if f > 1.0 {
		f = 1.0
	}
	headroom = f
}

// applyHeadroom scales a window cap down by the safety margin (min 1).
func applyHeadroom(count int) int {
	n := int(float64(count) * headroom)
	if n < 1 {
		return 1
	}
	return n
}

// parseLimits parses Riot's rate-limit header format "20:1,100:120"
// (count:seconds pairs) into limits. Malformed pairs are skipped.
func parseLimits(header string) []Limit {
	var limits []Limit
	for _, pair := range strings.Split(header, ",") {
		countStr, secsStr, ok := strings.Cut(strings.TrimSpace(pair), ":")
		if !ok {
			continue
		}
		count, err1 := strconv.Atoi(countStr)
		secs, err2 := strconv.Atoi(secsStr)
		if err1 != nil || err2 != nil || count <= 0 || secs <= 0 {
			continue
		}
		limits = append(limits, Limit{Count: count, Per: time.Duration(secs) * time.Second})
	}
	return limits
}

// RateLimiter enforces Riot rate limits across goroutines by blocking callers
// until every window has a free slot. The authoritative limits come from
// Riot's own response headers (X-App-Rate-Limit / X-Method-Rate-Limit) via
// Sync — seed limits are only a safety net until the first response arrives.
// It also honors server-issued backoff (429 Retry-After) via SetRetryAfter.
type RateLimiter struct {
	mu         sync.Mutex
	windows    []*window
	signature  string    // last X-*-Rate-Limit header applied, to skip re-parsing
	retryUntil time.Time // set after a 429; all requests wait until this moment
	waiters    int       // şu an slot bekleyen goroutine sayısı (admin telemetrisi)
}

// BucketStatus is one window's live utilization (admin rate-limit paneli).
type BucketStatus struct {
	Limit  int // pencerenin tavanı
	PerSec int // pencere süresi (saniye)
	Used   int // şu an pencerede sayılan istek
}

// Snapshot reports live utilization: per-window fill, blocked waiters and any
// server-mandated backoff remaining (429 Retry-After).
func (rl *RateLimiter) Snapshot() (buckets []BucketStatus, waiters int, retryIn time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	for _, w := range rl.windows {
		w.prune(now)
		buckets = append(buckets, BucketStatus{
			Limit:  w.limit,
			PerSec: int(w.period / time.Second),
			Used:   len(w.events),
		})
	}
	if rl.retryUntil.After(now) {
		retryIn = rl.retryUntil.Sub(now)
	}
	return buckets, rl.waiters, retryIn
}

// NewRateLimiter returns a limiter seeded with the given limits. With no
// arguments it uses Riot development-key defaults (20/1s, 100/2min) as a
// conservative starting point; the real limits are learned from headers.
func NewRateLimiter(limits ...Limit) *RateLimiter {
	if len(limits) == 0 {
		limits = []Limit{
			{Count: 20, Per: time.Second},
			{Count: 100, Per: 2 * time.Minute},
		}
	}
	rl := &RateLimiter{}
	for _, l := range limits {
		rl.windows = append(rl.windows, &window{limit: applyHeadroom(l.Count), period: l.Per})
	}
	return rl
}

// NewLearningLimiter returns a limiter with no windows at all: it allows
// everything until the first Sync teaches it the server's limits. Used for
// per-method limits, which vary by endpoint and are only known from headers.
func NewLearningLimiter() *RateLimiter {
	return &RateLimiter{}
}

type ctxKey int

const backgroundKey ctxKey = 1

// Background marks a context as background work (worker/crawler): slot
// yarışında kullanıcı istekleri her zaman önce uyanır. Bütçe ayrılmaz —
// yalnızca uyanma sırası değişir, israf yok.
func Background(ctx context.Context) context.Context {
	return context.WithValue(ctx, backgroundKey, true)
}

func isBackground(ctx context.Context) bool {
	b, _ := ctx.Value(backgroundKey).(bool)
	return b
}

// backgroundPenalty is how much later background callers wake when a slot
// frees up — interactive callers grab it first (kullanıcı asla 64 worker'ın
// arkasında beklemez; leaderboard→profil gecikmesi olayı, 2026-07-08).
const backgroundPenalty = 120 * time.Millisecond

// Wait blocks until a request slot is available in every window (or ctx is
// done), then records the request. Safe for concurrent use.
func (rl *RateLimiter) Wait(ctx context.Context) error {
	waiting := false
	bg := isBackground(ctx)
	for {
		rl.mu.Lock()
		now := time.Now()

		wakeAt := rl.retryUntil // server-mandated backoff wins over windows
		for _, w := range rl.windows {
			if free := w.nextFree(now); free.After(wakeAt) {
				wakeAt = free
			}
		}
		if bg && wakeAt.After(now) {
			wakeAt = wakeAt.Add(backgroundPenalty)
		}

		if !wakeAt.After(now) {
			// Slot free everywhere: record and go.
			for _, w := range rl.windows {
				w.events = append(w.events, now)
			}
			if waiting {
				rl.waiters--
			}
			rl.mu.Unlock()
			return nil
		}
		if !waiting {
			rl.waiters++
			waiting = true
		}
		rl.mu.Unlock()

		select {
		case <-ctx.Done():
			rl.mu.Lock()
			rl.waiters--
			rl.mu.Unlock()
			return ctx.Err()
		case <-time.After(time.Until(wakeAt)):
		}
	}
}

// Sync updates the limiter from Riot response headers:
//
//	limitHeader: "X-App-Rate-Limit: 20:1,100:120"   (the actual limits)
//	countHeader: "X-App-Rate-Limit-Count: 3:1,45:120" (server-seen usage)
//
// Limits replace the configured windows (events with a matching period are
// preserved). Counts only ever push our local view UP — if the server has
// seen more requests than we recorded (other instances, restarts), synthetic
// events are added so we never exceed the server's window.
func (rl *RateLimiter) Sync(limitHeader, countHeader string) {
	if limitHeader == "" {
		return
	}
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()

	if limitHeader != rl.signature {
		newLimits := parseLimits(limitHeader)
		if len(newLimits) == 0 {
			return
		}
		rebuilt := make([]*window, 0, len(newLimits))
		for _, l := range newLimits {
			w := &window{limit: applyHeadroom(l.Count), period: l.Per}
			for _, old := range rl.windows {
				if old.period == l.Per {
					w.events = old.events // keep history for same-period windows
					break
				}
			}
			rebuilt = append(rebuilt, w)
		}
		rl.windows = rebuilt
		rl.signature = limitHeader
	}

	for _, c := range parseLimits(countHeader) { // same "n:secs" format
		for _, w := range rl.windows {
			if w.period != c.Per {
				continue
			}
			w.prune(now)
			// Server sees more usage than us → pad with synthetic events.
			for len(w.events) < c.Count {
				w.events = append(w.events, now)
			}
		}
	}
}

// SetRetryAfter pauses all requests for d (called on HTTP 429 responses).
func (rl *RateLimiter) SetRetryAfter(d time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	if until := time.Now().Add(d); until.After(rl.retryUntil) {
		rl.retryUntil = until
	}
}
