package riot

import (
	"context"
	"sync"
	"testing"
	"time"
)

func TestRateLimiterEnforcesWindow(t *testing.T) {
	// 3 requests per 100ms: the 4th must wait ~100ms.
	rl := NewRateLimiter(Limit{Count: 3, Per: 100 * time.Millisecond})
	ctx := context.Background()

	start := time.Now()
	for i := 0; i < 4; i++ {
		if err := rl.Wait(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if elapsed := time.Since(start); elapsed < 90*time.Millisecond {
		t.Fatalf("4th request should have waited ~100ms, waited %v", elapsed)
	}
}

func TestRateLimiterConcurrent(t *testing.T) {
	// 20 goroutines through a 5-per-50ms limiter: never more than 5 in a window.
	rl := NewRateLimiter(Limit{Count: 5, Per: 50 * time.Millisecond})
	ctx := context.Background()

	var mu sync.Mutex
	var stamps []time.Time

	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := rl.Wait(ctx); err != nil {
				t.Error(err)
				return
			}
			mu.Lock()
			stamps = append(stamps, time.Now())
			mu.Unlock()
		}()
	}
	wg.Wait()

	for i := range stamps {
		count := 0
		for j := range stamps {
			d := stamps[j].Sub(stamps[i])
			if d >= 0 && d < 45*time.Millisecond {
				count++
			}
		}
		if count > 5 {
			t.Fatalf("found %d requests within one window, limit is 5", count)
		}
	}
}

func TestRateLimiterRetryAfter(t *testing.T) {
	rl := NewRateLimiter(Limit{Count: 100, Per: time.Second})
	rl.SetRetryAfter(80 * time.Millisecond)

	start := time.Now()
	if err := rl.Wait(context.Background()); err != nil {
		t.Fatal(err)
	}
	if elapsed := time.Since(start); elapsed < 70*time.Millisecond {
		t.Fatalf("should have honored Retry-After, waited only %v", elapsed)
	}
}

func TestRateLimiterContextCancel(t *testing.T) {
	rl := NewRateLimiter(Limit{Count: 1, Per: time.Hour})
	if err := rl.Wait(context.Background()); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if err := rl.Wait(ctx); err == nil {
		t.Fatal("expected context deadline error")
	}
}
