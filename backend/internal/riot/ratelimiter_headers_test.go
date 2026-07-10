package riot

import (
	"context"
	"testing"
	"time"
)

func TestParseLimits(t *testing.T) {
	got := parseLimits("20:1,100:120")
	want := []Limit{{Count: 20, Per: time.Second}, {Count: 100, Per: 120 * time.Second}}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("parseLimits = %+v, want %+v", got, want)
	}

	if got := parseLimits("garbage,, :,5:0,-1:10"); len(got) != 0 {
		t.Fatalf("malformed header should yield no limits, got %+v", got)
	}
}

func TestSyncReplacesLimits(t *testing.T) {
	rl := NewRateLimiter() // dev defaults 20/1s, 100/120s

	// Production key headers arrive: much higher limits.
	rl.Sync("500:10,30000:600", "")

	rl.mu.Lock()
	defer rl.mu.Unlock()
	if len(rl.windows) != 2 {
		t.Fatalf("expected 2 windows, got %d", len(rl.windows))
	}
	if rl.windows[0].limit != 500 || rl.windows[0].period != 10*time.Second {
		t.Fatalf("window 0 = %d/%v", rl.windows[0].limit, rl.windows[0].period)
	}
	if rl.windows[1].limit != 30000 || rl.windows[1].period != 600*time.Second {
		t.Fatalf("window 1 = %d/%v", rl.windows[1].limit, rl.windows[1].period)
	}
}

func TestSyncCountPadsUsage(t *testing.T) {
	// Learning limiter: no windows until Sync.
	rl := NewLearningLimiter()
	if err := rl.Wait(context.Background()); err != nil { // unlimited pre-Sync
		t.Fatal(err)
	}

	// Server says: limit 3/100s and it has already seen 3 requests.
	rl.Sync("3:100", "3:100")

	// Next Wait must block → expect context timeout.
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if err := rl.Wait(ctx); err == nil {
		t.Fatal("expected Wait to block after count sync filled the window")
	}
}

func TestSyncKeepsEventsForSamePeriod(t *testing.T) {
	rl := NewRateLimiter(Limit{Count: 5, Per: time.Second})
	_ = rl.Wait(context.Background()) // record 1 event

	rl.Sync("10:1", "") // same 1s period, higher limit

	rl.mu.Lock()
	defer rl.mu.Unlock()
	if len(rl.windows) != 1 || rl.windows[0].limit != 10 {
		t.Fatalf("expected rebuilt 10/1s window, got %+v", rl.windows[0])
	}
	if len(rl.windows[0].events) != 1 {
		t.Fatalf("events should survive same-period rebuild, got %d", len(rl.windows[0].events))
	}
}

func TestSyncSameSignatureNoop(t *testing.T) {
	rl := NewRateLimiter()
	rl.Sync("20:1,100:120", "")
	w0 := rl.windows[0]
	rl.Sync("20:1,100:120", "") // identical header → windows untouched
	if rl.windows[0] != w0 {
		t.Fatal("identical limit header should not rebuild windows")
	}
}
