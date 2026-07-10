package storage

import (
	"testing"
	"time"
)

func snap(tier, rank string, lp, wins, losses int, ts time.Time) LpSnapshot {
	return LpSnapshot{
		PUUID: "p", QueueType: "RANKED_SOLO_5x5",
		Tier: tier, Rank: rank, LeaguePoints: lp, Wins: wins, Losses: losses, Ts: ts,
	}
}

func TestComputeLpChange(t *testing.T) {
	t0 := time.Now()

	t.Run("single game, same division → diff", func(t *testing.T) {
		lc := computeLpChange(
			snap("GOLD", "II", 40, 100, 90, t0),
			snap("GOLD", "II", 64, 101, 90, t0.Add(time.Hour)),
		)
		if lc == nil || lc.Diff == nil || *lc.Diff != 24 {
			t.Fatalf("lc = %+v, want diff 24", lc)
		}
		if lc.Promoted || lc.Demoted {
			t.Fatalf("no promotion expected: %+v", lc)
		}
	})

	t.Run("loss → negative diff", func(t *testing.T) {
		lc := computeLpChange(
			snap("GOLD", "II", 40, 100, 90, t0),
			snap("GOLD", "II", 22, 100, 91, t0.Add(time.Hour)),
		)
		if lc == nil || lc.Diff == nil || *lc.Diff != -18 {
			t.Fatalf("lc = %+v, want diff -18", lc)
		}
	})

	t.Run("several games in window → nil (ambiguous)", func(t *testing.T) {
		if lc := computeLpChange(
			snap("GOLD", "II", 40, 100, 90, t0),
			snap("GOLD", "II", 80, 102, 91, t0.Add(3*time.Hour)),
		); lc != nil {
			t.Fatalf("lc = %+v, want nil for 3-game window", lc)
		}
	})

	t.Run("division up → promoted, no diff", func(t *testing.T) {
		lc := computeLpChange(
			snap("GOLD", "II", 95, 100, 90, t0),
			snap("GOLD", "I", 15, 101, 90, t0.Add(time.Hour)),
		)
		if lc == nil || !lc.Promoted || lc.Demoted || lc.Diff != nil {
			t.Fatalf("lc = %+v, want promoted with nil diff", lc)
		}
	})

	t.Run("tier down → demoted", func(t *testing.T) {
		lc := computeLpChange(
			snap("EMERALD", "IV", 0, 100, 90, t0),
			snap("PLATINUM", "I", 75, 100, 91, t0.Add(time.Hour)),
		)
		if lc == nil || !lc.Demoted || lc.Promoted {
			t.Fatalf("lc = %+v, want demoted", lc)
		}
	})

	t.Run("legacy snapshots without wins/losses → nil", func(t *testing.T) {
		if lc := computeLpChange(
			snap("GOLD", "II", 40, 0, 0, t0),
			snap("GOLD", "II", 64, 0, 0, t0.Add(time.Hour)),
		); lc != nil {
			t.Fatalf("lc = %+v, want nil for legacy pair", lc)
		}
	})
}

func TestQueueTypeForQueueID(t *testing.T) {
	if QueueTypeForQueueID(420) != "RANKED_SOLO_5x5" ||
		QueueTypeForQueueID(440) != "RANKED_FLEX_SR" ||
		QueueTypeForQueueID(450) != "" {
		t.Fatal("queue id → queue type mapping broken")
	}
}
