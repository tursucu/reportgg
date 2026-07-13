// Package crawler continuously walks Riot's ranked ladders via League-EXP-V4
// and feeds the player database. Each platform crawls in its own goroutine,
// paced by the shared header-learning rate limiter (per-host budgets), so one
// region's crawl never starves another's.
//
// Cycle model (per platform, every Interval):
//   1. Apex tiers (Challenger/GM/Master) are re-crawled fully every cycle —
//      they are small and power the leaderboard.
//   2. Remaining tiers (Diamond → MinTier) are swept continuously from a
//      Redis-persisted cursor with whatever time is left in the cycle, so the
//      long tail makes steady progress without blocking the apex refresh.
//
// New puuids land in the ladder collection + registration log; a capped batch
// of apex players is queued for match backfill on the low-priority cold queue.
package crawler

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/riot"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

const queue = "RANKED_SOLO_5x5"

// apexTiers are refreshed fully every cycle; division is always "I".
var apexTiers = []string{"CHALLENGER", "GRANDMASTER", "MASTER"}

// sweepTiers are walked continuously, top down, until MinTier (inclusive).
var sweepTiers = []string{"DIAMOND", "EMERALD", "PLATINUM", "GOLD", "SILVER", "BRONZE", "IRON"}

var divisions = []string{"I", "II", "III", "IV"}

type Config struct {
	Platforms        []string      // riot platform hosts, e.g. tr1, euw1, kr
	MinTier          string        // lowest sweep tier, default PLATINUM
	Interval         time.Duration // cycle length, default 15m
	BackfillPerCycle int           // players queued for season match backfill per platform per cycle
	// Paused: disk bekçisi (sysmon.Guard.Paused) — true iken cycle başlamaz.
	Paused func() bool
}

func DefaultConfig() Config {
	return Config{
		Platforms: []string{
			"tr1", "euw1", "eun1", "na1", "kr", "jp1", "br1",
			"la1", "la2", "oc1", "ru", "me1", "sg2", "tw2", "vn2",
		},
		MinTier:          "PLATINUM",
		Interval:         15 * time.Minute,
		BackfillPerCycle: 2000,
	}
}

// cursor is the persisted sweep position for one platform.
type cursor struct {
	TierIdx int `json:"tierIdx"`
	DivIdx  int `json:"divIdx"`
	Page    int `json:"page"`
}

// PlatformStatus is what the admin panel sees per platform.
type PlatformStatus struct {
	Platform      string    `json:"platform"`
	LastCycleAt   time.Time `json:"lastCycleAt"`
	LastCycleMs   int64     `json:"lastCycleMs"`
	PlayersSeen   int64     `json:"playersSeen"`   // rows upserted total
	NewPlayers    int64     `json:"newPlayers"`    // first-time discoveries total
	SweepPosition string    `json:"sweepPosition"` // human-readable cursor
	LastError     string    `json:"lastError,omitempty"`
}

type Crawler struct {
	riot  *riot.Client
	store *storage.Store
	cache *storage.Cache
	errs  *errlog.Logger
	cfg   Config

	mu          sync.Mutex
	status      map[string]*PlatformStatus
	lastPublish time.Time
}

func New(rc *riot.Client, store *storage.Store, cache *storage.Cache, errs *errlog.Logger, cfg Config) *Crawler {
	if cfg.Interval <= 0 {
		cfg.Interval = 15 * time.Minute
	}
	if cfg.MinTier == "" {
		cfg.MinTier = "PLATINUM"
	}
	if cfg.BackfillPerCycle <= 0 {
		cfg.BackfillPerCycle = 25
	}
	return &Crawler{
		riot: rc, store: store, cache: cache, errs: errs, cfg: cfg,
		status: make(map[string]*PlatformStatus),
	}
}

// Run starts one crawl loop per platform and blocks until ctx is cancelled.
func (c *Crawler) Run(ctx context.Context) {
	log.Printf("crawler: starting for %d platforms (min tier %s, cycle %s)",
		len(c.cfg.Platforms), c.cfg.MinTier, c.cfg.Interval)
	var wg sync.WaitGroup
	for _, p := range c.cfg.Platforms {
		wg.Add(1)
		go func(platform string) {
			defer wg.Done()
			c.runPlatform(ctx, platform)
		}(p)
	}
	wg.Wait()
}

func (c *Crawler) runPlatform(ctx context.Context, platform string) {
	for {
		// Disk bekçisi: dolulukta cycle hiç başlamaz (ladder taraması +
		// backfill kuyruklaması durur; kullanıcı akışları etkilenmez).
		for c.cfg.Paused != nil && c.cfg.Paused() {
			select {
			case <-ctx.Done():
				return
			case <-time.After(30 * time.Second):
			}
		}
		start := time.Now()
		cycleCtx, cancel := context.WithDeadline(ctx, start.Add(c.cfg.Interval))
		c.cycle(cycleCtx, platform)
		cancel()

		c.mu.Lock()
		st := c.ensureStatus(platform)
		st.LastCycleAt = start
		st.LastCycleMs = time.Since(start).Milliseconds()
		c.mu.Unlock()
		c.publishStatus(ctx)

		// Sleep out the remainder of the interval (sweep may have used it all).
		wait := c.cfg.Interval - time.Since(start)
		if wait > 0 {
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
		}
		if ctx.Err() != nil {
			return
		}
	}
}

// cycle does one apex refresh, seeds season backfill, then continues the
// lower-tier sweep until deadline.
func (c *Crawler) cycle(ctx context.Context, platform string) {
	// 1) apex tiers: full refresh every cycle (MinTier apex'i de kısar:
	//    CRAWL_MIN_TIER=CHALLENGER → yalnız Challenger taranır)
	for _, tier := range c.apexList() {
		if ctx.Err() != nil {
			return
		}
		_, _, _ = c.crawlTierDiv(ctx, platform, tier, "I", 1)
	}

	// 2) season backfill seeding: queue not-yet-backfilled players, apex first
	c.seedBackfill(ctx, platform)

	// 3) lower tiers: resume sweep from the persisted cursor until deadline
	cur := c.loadCursor(ctx, platform)
	sweep := c.sweepList()
	if len(sweep) == 0 {
		return // yalnız apex modu (ör. CRAWL_MIN_TIER=CHALLENGER): sweep yok
	}
	for ctx.Err() == nil {
		if cur.TierIdx >= len(sweep) {
			cur = cursor{} // full pass done, wrap to the top
		}
		tier := sweep[cur.TierIdx]
		div := divisions[cur.DivIdx]
		if cur.Page < 1 {
			cur.Page = 1
		}
		lastPage, done, err := c.crawlTierDiv(ctx, platform, tier, div, cur.Page)
		cur.Page = lastPage
		if err != nil {
			break // Riot hatası: bu cycle'ı bitir, sonraki cycle aynı yerden dener
		}
		if ctx.Err() != nil {
			break // deadline mid-division: continue exactly here next cycle
		}
		if done {
			// Division exhausted → next division / tier.
			cur.Page = 1
			cur.DivIdx++
			if cur.DivIdx >= len(divisions) {
				cur.DivIdx = 0
				cur.TierIdx++
			}
		}
		c.saveCursor(context.WithoutCancel(ctx), platform, cur)
	}
	c.saveCursor(context.WithoutCancel(ctx), platform, cur)
}

// apexList returns apex tiers cut off at MinTier: CHALLENGER → [Challenger],
// GRANDMASTER → [Chall, GM], aksi halde üçü de.
func (c *Crawler) apexList() []string {
	out := make([]string, 0, len(apexTiers))
	for _, t := range apexTiers {
		out = append(out, t)
		if t == c.cfg.MinTier {
			break
		}
	}
	return out
}

// sweepList returns the tier walk order cut off at MinTier; MinTier bir apex
// tier'ıysa sweep tamamen boştur (yalnız apex taranır).
func (c *Crawler) sweepList() []string {
	for _, t := range apexTiers {
		if t == c.cfg.MinTier {
			return nil
		}
	}
	out := make([]string, 0, len(sweepTiers))
	for _, t := range sweepTiers {
		out = append(out, t)
		if t == c.cfg.MinTier {
			break
		}
	}
	return out
}

// seedBackfill queues season match backfill for players not yet queued,
// walking tiers top-down so apex ladders fill in first. Budgeted per cycle;
// the whole ladder gets seeded over a handful of cycles and stays incremental
// afterwards (new discoveries insert with backfillQueued=false).
func (c *Crawler) seedBackfill(ctx context.Context, platform string) {
	budget := c.cfg.BackfillPerCycle
	regional := riot.Regional(platform)
	for _, tier := range append(c.apexList(), c.sweepList()...) {
		if budget <= 0 || ctx.Err() != nil {
			return
		}
		rows, err := c.store.UnqueuedLadder(ctx, platform, tier, int64(budget))
		if err != nil {
			c.errs.Capture(ctx, "crawler", "backfill_seed", err, map[string]string{"platform": platform})
			return
		}
		if len(rows) == 0 {
			continue
		}
		queued := make([]string, 0, len(rows))
		for _, row := range rows {
			if err := c.cache.EnqueueCold(ctx, storage.Job{
				Kind: "backfill_player", Region: regional, PUUID: row.PUUID,
			}); err != nil {
				c.errs.Capture(ctx, "crawler", "backfill_enqueue", err, map[string]string{"platform": platform})
				break
			}
			queued = append(queued, row.ID)
		}
		if err := c.store.MarkBackfillQueued(ctx, queued); err != nil {
			c.errs.Capture(ctx, "crawler", "backfill_mark", err, map[string]string{"platform": platform})
			return
		}
		budget -= len(queued)
	}
}

// crawlTierDiv pages through one tier/division starting at startPage until the
// ladder ends or ctx expires. Returns the next page to fetch, whether the
// division was exhausted, and any Riot error (context expiry is not an error).
func (c *Crawler) crawlTierDiv(ctx context.Context, platform, tier, div string, startPage int) (nextPage int, done bool, fail error) {
	page := startPage
	for {
		if ctx.Err() != nil {
			return page, false, nil
		}
		entries, err := c.riot.LeagueExpEntries(ctx, platform, queue, tier, div, page)
		if err != nil {
			if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
				return page, false, nil
			}
			c.errs.Capture(ctx, "crawler", "league_exp_fetch", err, map[string]string{
				"platform": platform, "tier": tier, "division": div, "page": fmt.Sprint(page),
			})
			c.setLastError(platform, err)
			return page, false, err // bu division'ı bırak; sonraki cycle aynı yerden dener
		}
		if len(entries) == 0 {
			return 1, true, nil // past the end
		}

		c.ingest(ctx, platform, entries)
		page++

		c.mu.Lock()
		c.ensureStatus(platform).SweepPosition = fmt.Sprintf("%s %s p%d", tier, div, page)
		c.mu.Unlock()
		c.maybePublishStatus(ctx)
	}
}

// enqueueAccountJobs queues Riot-ID resolution for swept ladder rows whose
// identity is unknown OR stale (>7 days): names change hands, so known
// identities are re-verified weekly. The queued-mark (7d TTL) keeps a pending
// player from being enqueued again every sweep.
func (c *Crawler) enqueueAccountJobs(ctx context.Context, platform string, rows []storage.LadderEntry) {
	if len(rows) == 0 {
		return
	}
	puuids := make([]string, len(rows))
	for i, r := range rows {
		puuids[i] = r.PUUID
	}
	known, err := c.store.PlayersByPUUIDs(ctx, puuids)
	if err != nil {
		if ctx.Err() == nil {
			c.errs.Capture(ctx, "crawler", "account_lookup", err, map[string]string{"platform": platform})
		}
		return
	}
	regional := riot.Regional(platform)
	identityFresh := time.Now().Add(-7 * 24 * time.Hour)
	for _, puuid := range puuids {
		if p, ok := known[puuid]; ok && p.GameName != "" && p.IdentityAt.After(identityFresh) {
			continue
		}
		if ok, err := c.cache.MarkQueued(ctx, "acct:"+puuid); err != nil || !ok {
			continue // zaten kuyrukta (veya Redis hatası: sonraki sweep dener)
		}
		if err := c.cache.EnqueueCold(ctx, storage.Job{
			Kind: "fetch_account", Region: regional, Platform: platform, PUUID: puuid,
		}); err != nil {
			_ = c.cache.UnmarkQueued(ctx, "acct:"+puuid)
			if ctx.Err() == nil {
				c.errs.Capture(ctx, "crawler", "account_enqueue", err, map[string]string{"platform": platform})
			}
			return
		}
	}
}

// maybePublishStatus refreshes the Redis status snapshot at most every 5s, so
// the admin panel sees live progress without a write per page.
func (c *Crawler) maybePublishStatus(ctx context.Context) {
	c.mu.Lock()
	due := time.Since(c.lastPublish) > 5*time.Second
	if due {
		c.lastPublish = time.Now()
	}
	c.mu.Unlock()
	if due {
		c.publishStatus(ctx)
	}
}

// ingest stores one page of ladder rows and logs discoveries.
func (c *Crawler) ingest(ctx context.Context, platform string, entries []riot.LeagueExpEntry) {
	rows := make([]storage.LadderEntry, 0, len(entries))
	byPUUID := make(map[string]riot.LeagueExpEntry, len(entries))
	for _, e := range entries {
		if e.PUUID == "" {
			continue
		}
		byPUUID[e.PUUID] = e
		rows = append(rows, storage.LadderEntry{
			ID:    platform + ":" + e.QueueType + ":" + e.PUUID,
			PUUID: e.PUUID, Platform: platform, QueueType: e.QueueType,
			Tier: e.Tier, Rank: e.Rank, LeaguePoints: e.LeaguePoints,
			Wins: e.Wins, Losses: e.Losses,
			Veteran: e.Veteran, HotStreak: e.HotStreak,
		})
	}

	// LP series: snapshot changed rows BEFORE the upsert overwrites the old
	// state — this feeds per-match LP attribution for the whole ladder.
	if err := c.store.SnapshotLadderChanges(ctx, rows); err != nil && ctx.Err() == nil {
		c.errs.Capture(ctx, "crawler", "lp_snapshot", err, map[string]string{"platform": platform})
	}

	newPUUIDs, err := c.store.BulkUpsertLadder(ctx, rows)
	if err != nil {
		// Cycle deadline cutting a write mid-flight is normal sweep behavior
		// (the cursor resumes next cycle) — only real failures get grouped.
		if ctx.Err() == nil {
			c.errs.Capture(ctx, "crawler", "ladder_upsert", err, map[string]string{"platform": platform})
			c.setLastError(platform, err)
		}
		return
	}

	// İsim çözümü: bu sayfada kimliği (Riot ID) bilinmeyen HERKES için
	// fetch_account kuyruklanır — yeni keşifler ve eski kayıtlar dahil.
	// Sayfa başına tek $in sorgusu; SETNX işareti mükerrer işi engeller.
	c.enqueueAccountJobs(ctx, platform, rows)

	// Registration log: every first-time discovery is recorded.
	if len(newPUUIDs) > 0 {
		now := time.Now()
		logs := make([]storage.DiscoveryLog, 0, len(newPUUIDs))
		for _, id := range newPUUIDs {
			e := byPUUID[id]
			logs = append(logs, storage.DiscoveryLog{
				PUUID: id, Platform: platform, Tier: e.Tier, Rank: e.Rank, Ts: now,
			})
		}
		if err := c.store.LogDiscoveries(ctx, logs); err != nil {
			c.errs.Capture(ctx, "crawler", "discovery_log", err, map[string]string{"platform": platform})
		}
	}

	c.mu.Lock()
	st := c.ensureStatus(platform)
	st.PlayersSeen += int64(len(rows))
	st.NewPlayers += int64(len(newPUUIDs))
	c.mu.Unlock()
}

// --- cursor + status persistence ---

func (c *Crawler) loadCursor(ctx context.Context, platform string) cursor {
	var cur cursor
	if err := c.cache.GetCrawlState(ctx, "cursor:"+platform, &cur); err != nil {
		return cursor{}
	}
	return cur
}

func (c *Crawler) saveCursor(ctx context.Context, platform string, cur cursor) {
	if err := c.cache.SetCrawlState(ctx, "cursor:"+platform, cur); err != nil {
		log.Printf("crawler: cursor save %s: %v", platform, err)
	}
}

func (c *Crawler) ensureStatus(platform string) *PlatformStatus {
	st, ok := c.status[platform]
	if !ok {
		st = &PlatformStatus{Platform: platform}
		c.status[platform] = st
	}
	return st
}

func (c *Crawler) setLastError(platform string, err error) {
	c.mu.Lock()
	c.ensureStatus(platform).LastError = err.Error()
	c.mu.Unlock()
}

// publishStatus mirrors in-memory status to Redis for the admin resolver.
func (c *Crawler) publishStatus(ctx context.Context) {
	c.mu.Lock()
	snapshot := make([]PlatformStatus, 0, len(c.status))
	for _, st := range c.status {
		snapshot = append(snapshot, *st)
	}
	c.mu.Unlock()
	if err := c.cache.SetCrawlState(context.WithoutCancel(ctx), "status", snapshot); err != nil {
		log.Printf("crawler: status publish: %v", err)
	}
}
