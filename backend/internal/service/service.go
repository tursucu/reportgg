package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/riot"
	"github.com/tursucu/reportgg/backend/internal/storage"
	"go.mongodb.org/mongo-driver/bson"
)

const (
	summonerCacheTTL = 5 * time.Minute
	liveGameCacheTTL = 30 * time.Second
	staleAfter       = 30 * time.Minute // DB profile older than this triggers a refresh
	matchPageSize    = 20               // ids pulled per update
)

var ErrUnknownRegion = errors.New("service: unknown region")

// ErrCooldown means the player was force-updated less than a minute ago.
var ErrCooldown = errors.New("service: update cooldown active")

// Service orchestrates the data flow: Redis cache → MongoDB → Riot API.
// Riot writes always land in MongoDB first, then get cached.
type Service struct {
	riot  *riot.Client
	cache *storage.Cache
	store *storage.Store
	errs  *errlog.Logger // nil-safe: Capture on a nil logger is a no-op

	seasonStart int64 // epoch sn; 0 = sezon backfill kapalı (son 20 maç modu)
	// coldDrain=false: worker cold kuyruğa dokunmaz (dev sessiz modu).
	coldDrain bool
	// ingestPaused: disk bekçisi (sysmon) doluysa true döner — YALNIZ arka
	// plan toplu ingest'i (cold/seed worker, tl backfill) durdurur; interaktif
	// kuyruk ve kullanıcı akışları bundan hiç etkilenmez. Nil = hep açık.
	ingestPaused func() bool
}

func New(rc *riot.Client, cache *storage.Cache, store *storage.Store) *Service {
	return &Service{riot: rc, cache: cache, store: store, coldDrain: true}
}

// SetColdDrain toggles cold-queue consumption (COLD_DRAIN=off in dev keeps the
// backlog parked so no continuous match ingestion happens).
func (s *Service) SetColdDrain(on bool) { s.coldDrain = on }

// SetIngestGuard wires the disk guard (sysmon.Guard.Paused).
func (s *Service) SetIngestGuard(paused func() bool) { s.ingestPaused = paused }

// backgroundHold reports whether background ingest should wait this tick.
func (s *Service) backgroundHold() bool {
	return !s.coldDrain || (s.ingestPaused != nil && s.ingestPaused())
}

// SetErrLog wires the central error sink (worker/job failures group there).
func (s *Service) SetErrLog(l *errlog.Logger) { s.errs = l }

// SetSeasonStart enables season-deep backfill: backfill_player jobs walk every
// ranked-solo match id back to this epoch instead of just the last page.
func (s *Service) SetSeasonStart(epoch int64) { s.seasonStart = epoch }

// GetSummoner returns a profile, cheapest source first.
func (s *Service) GetSummoner(ctx context.Context, gameName, tagLine, region string) (*storage.Player, error) {
	platform := riot.Platform(region)
	if platform == "" {
		return nil, ErrUnknownRegion
	}

	cacheKey := fmt.Sprintf("summoner:%s:%s#%s", platform, gameName, tagLine)
	var cached storage.Player
	if err := s.cache.GetJSON(ctx, cacheKey, &cached); err == nil {
		return &cached, nil
	}

	if p, err := s.store.PlayerByRiotID(ctx, gameName, tagLine, platform); err == nil {
		if time.Since(p.UpdatedAt) < staleAfter {
			_ = s.cache.SetJSON(ctx, cacheKey, p, summonerCacheTTL)
			return p, nil
		}
	}

	return s.refreshSummoner(ctx, gameName, tagLine, platform, cacheKey)
}

// UpdateSummoner force-refreshes from Riot and queues match backfill. A 60s
// per-player cooldown (enforced in Redis, not just UI) stops refresh spam.
func (s *Service) UpdateSummoner(ctx context.Context, gameName, tagLine, region string) (*storage.Player, error) {
	platform := riot.Platform(region)
	if platform == "" {
		return nil, ErrUnknownRegion
	}
	cdKey := strings.ToLower(fmt.Sprintf("%s:%s#%s", platform, gameName, tagLine))
	if ok, err := s.cache.UpdateCooldown(ctx, cdKey, time.Minute); err == nil && !ok {
		return nil, ErrCooldown
	}
	return s.forceUpdate(ctx, gameName, tagLine, platform)
}

// ForceUpdateSummoner is the admin variant: no cooldown.
func (s *Service) ForceUpdateSummoner(ctx context.Context, gameName, tagLine, region string) (*storage.Player, error) {
	platform := riot.Platform(region)
	if platform == "" {
		return nil, ErrUnknownRegion
	}
	return s.forceUpdate(ctx, gameName, tagLine, platform)
}

func (s *Service) forceUpdate(ctx context.Context, gameName, tagLine, platform string) (*storage.Player, error) {
	cacheKey := fmt.Sprintf("summoner:%s:%s#%s", platform, gameName, tagLine)
	return s.refreshSummoner(ctx, gameName, tagLine, platform, cacheKey)
}

// refreshSummoner pulls account + summoner + league from Riot, persists, caches.
func (s *Service) refreshSummoner(ctx context.Context, gameName, tagLine, platform, cacheKey string) (*storage.Player, error) {
	regional := riot.Regional(platform)

	acct, err := s.riot.AccountByRiotID(ctx, regional, gameName, tagLine)
	if errors.Is(err, riot.ErrNotFound) {
		// Bayat isim kurtarması: oyuncu ismini değiştirmiş olabilir (crawler'ın
		// çözdüğü isim eskir; leaderboard/sitemap linki 404'e düşer). Bu ismi en
		// son taşıdığını bildiğimiz puuid'den YENİ ismi çöz ve profili onunla aç
		// — ClearStaleNames + upsert ladder'daki kaydı da düzeltir.
		if p, derr := s.store.PlayerByRiotID(ctx, gameName, tagLine, platform); derr == nil && p.PUUID != "" {
			acct, err = s.riot.AccountByPUUID(ctx, regional, p.PUUID)
		}
	}
	if err != nil {
		return nil, err
	}
	summ, err := s.riot.SummonerByPUUID(ctx, platform, acct.PUUID)
	if err != nil {
		return nil, err
	}
	entries, err := s.riot.LeagueEntriesByPUUID(ctx, platform, acct.PUUID)
	if err != nil {
		return nil, err
	}

	stored := make([]storage.LeagueEntry, len(entries))
	for i, e := range entries {
		stored[i] = storage.LeagueEntry(e)
	}

	p := &storage.Player{
		PUUID:         acct.PUUID,
		GameName:      acct.GameName, // canonical casing from Riot
		TagLine:       acct.TagLine,
		Region:        platform,
		ProfileIconID: summ.ProfileIconID,
		SummonerLevel: summ.SummonerLevel,
		LeagueEntries: stored,
	}
	if err := s.store.UpsertPlayer(ctx, p); err != nil {
		return nil, err
	}
	// Riot ID el değiştirmiş olabilir: bu ismi taşıyan ESKİ puuid'lerin kimliği
	// bayattır (leaderboard yanlış oyuncuya isim yazar) — temizle, crawler'ın
	// fetch_account taraması doğrusunu yeniden çözer.
	if err := s.store.ClearStaleNames(ctx, p.PUUID, p.GameName, p.TagLine, platform); err != nil {
		log.Printf("stale name clear for %s#%s: %v", p.GameName, p.TagLine, err)
	}
	// LP series: every refresh contributes a snapshot (skipped when unchanged),
	// which later powers per-match LP deltas and the LP graph.
	if err := s.store.RecordLpSnapshots(ctx, p.PUUID, stored); err != nil {
		log.Printf("lp snapshot for %s: %v", p.PUUID, err)
	}
	_ = s.cache.SetJSON(ctx, cacheKey, p, summonerCacheTTL)

	// Maç backfill'i yanıtı BEKLETMEZ: profil kimlik hazır olur olmaz döner,
	// eksik maçlar arka planda kuyruklanır ve worker'lar indirir (ilk kez
	// aranan oyuncu dahil — sayfa yenilendikçe maçlar akar).
	go func() {
		bgCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		if err := s.enqueueMatchBackfill(bgCtx, p.PUUID, platform); err != nil {
			s.errs.Capture(bgCtx, "service", "match_backfill_enqueue", err, map[string]string{"puuid": p.PUUID})
		}
	}()
	return p, nil
}

// MatchesPage returns a page of stored matches plus hasNext.
func (s *Service) MatchesPage(ctx context.Context, puuid string, queueID *int, skip, top int64) ([]storage.MatchDoc, bool, error) {
	return s.store.MatchesPage(ctx, puuid, queueID, skip, top)
}

// MatchLp resolves a match's LP change for one player (embedded on first read).
func (s *Service) MatchLp(ctx context.Context, doc *storage.MatchDoc, puuid string, queueID int) (*storage.LpChange, error) {
	return s.store.ResolveMatchLp(ctx, doc, puuid, queueID)
}

// MatchRanks resolves participants' ranks around match time (embedded on first read).
func (s *Service) MatchRanks(ctx context.Context, matchID string) (map[string]storage.RankAt, error) {
	doc, err := s.store.MatchByID(ctx, matchID)
	if err != nil {
		return nil, err
	}
	var meta struct {
		Info struct {
			QueueID int `bson:"queueId"`
		} `bson:"info"`
	}
	if err := bson.Unmarshal(doc.Data, &meta); err != nil {
		return nil, err
	}
	return s.store.ResolveMatchRanks(ctx, doc, meta.Info.QueueID)
}

// PlayerActivity returns the heatmap aggregation.
func (s *Service) PlayerActivity(ctx context.Context, puuid string, days int) ([]storage.ActivityDay, error) {
	return s.store.PlayerActivity(ctx, puuid, days)
}

// LadderPosition reports a player's position in the tracked ladder.
func (s *Service) LadderPosition(ctx context.Context, platform, queueType, tier, rank string, lp int) (int64, int64, error) {
	return s.store.LadderPosition(ctx, platform, queueType, tier, rank, lp)
}

// TopLadder returns the leaderboard rows for a platform+queue.
func (s *Service) TopLadder(ctx context.Context, platform, queueType string, limit int64) ([]storage.LadderEntry, error) {
	return s.store.TopLadder(ctx, platform, queueType, limit)
}

// PlayersByPUUIDs resolves known identities for leaderboard rows.
func (s *Service) PlayersByPUUIDs(ctx context.Context, puuids []string) (map[string]storage.Player, error) {
	return s.store.PlayersByPUUIDs(ctx, puuids)
}

// SearchPlayers backs the type-ahead. Yalnız kendi veritabanımız — arama
// yolunda Riot çağrısı YOK (her tuş vuruşu bir istek olurdu).
func (s *Service) SearchPlayers(ctx context.Context, query, platform string, limit int) ([]storage.Player, error) {
	return s.store.SearchPlayers(ctx, query, platform, limit)
}

// LpHistory returns the stored LP snapshot series.
func (s *Service) LpHistory(ctx context.Context, puuid, queueType string, days int) ([]storage.LpSnapshot, error) {
	return s.store.LpHistory(ctx, puuid, queueType, days)
}

// RateLimits reports live Riot rate-budget utilization per host (admin).
func (s *Service) RateLimits() []riot.HostRateStatus {
	return s.riot.RateLimitSnapshot()
}

// QueueStats reports job queue depths.
func (s *Service) QueueStats(ctx context.Context) (pending, processing int64, err error) {
	return s.cache.QueueLengths(ctx)
}

// ColdQueueLength reports pending low-priority (crawler) jobs.
func (s *Service) ColdQueueLength(ctx context.Context) (int64, error) {
	return s.cache.ColdQueueLength(ctx)
}

// CrawlState reads a crawler state blob (status, cursors) from Redis.
func (s *Service) CrawlState(ctx context.Context, key string, out any) error {
	return s.cache.GetCrawlState(ctx, key, out)
}

// RecentDiscoveries returns the crawler registration log, newest first.
func (s *Service) RecentDiscoveries(ctx context.Context, limit int64) ([]storage.DiscoveryLog, error) {
	return s.store.RecentDiscoveries(ctx, limit)
}

// LadderCount reports total tracked ladder rows.
func (s *Service) LadderCount(ctx context.Context) (int64, error) {
	return s.store.LadderCount(ctx)
}

// RequeueStuck moves crashed in-flight jobs back onto the queue.
func (s *Service) RequeueStuck(ctx context.Context) (int, error) {
	return s.cache.RequeueStuck(ctx)
}

// RecentPlayers lists most recently refreshed players.
func (s *Service) RecentPlayers(ctx context.Context, limit int64) ([]storage.Player, error) {
	return s.store.RecentPlayers(ctx, limit)
}

// enqueueMatchBackfill lists recent match ids and queues the ones we miss.
func (s *Service) enqueueMatchBackfill(ctx context.Context, puuid, platform string) error {
	regional := riot.Regional(platform)
	ids, err := s.riot.MatchIDsByPUUID(ctx, regional, puuid, 0, matchPageSize)
	if err != nil {
		return err
	}
	for _, id := range ids {
		have, err := s.store.HasMatch(ctx, id)
		if err != nil {
			return err
		}
		if have {
			continue
		}
		// Atomik işaret: aynı maçı bir başka backfill zaten kuyruğa koyduysa
		// ikinci kopya hiç girmez (Redis hatasında fail-open: kuyruğa devam).
		if ok, err := s.cache.MarkQueued(ctx, id); err == nil && !ok {
			continue
		}
		if err := s.cache.Enqueue(ctx, storage.Job{
			Kind: "fetch_match", Region: regional, MatchID: id,
		}); err != nil {
			_ = s.cache.UnmarkQueued(ctx, id)
			return err
		}
	}
	return nil
}

// Matches returns stored history for a player (worker fills gaps async).
func (s *Service) Matches(ctx context.Context, puuid, region string, count int64) ([]storage.MatchDoc, error) {
	return s.store.MatchesByPUUID(ctx, puuid, count)
}

// LiveGame proxies Spectator-V5 with a short cache; nil means not in game.
func (s *Service) LiveGame(ctx context.Context, puuid, region string) (json.RawMessage, error) {
	platform := riot.Platform(region)
	if platform == "" {
		return nil, ErrUnknownRegion
	}
	cacheKey := "live:" + platform + ":" + puuid
	var cached json.RawMessage
	if err := s.cache.GetJSON(ctx, cacheKey, &cached); err == nil {
		return cached, nil
	}

	g, err := s.riot.ActiveGameByPUUID(ctx, platform, puuid)
	if errors.Is(err, riot.ErrNotFound) {
		_ = s.cache.SetJSON(ctx, cacheKey, json.RawMessage("null"), liveGameCacheTTL)
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_ = s.cache.SetJSON(ctx, cacheKey, g, liveGameCacheTTL)
	return g, nil
}

// Timeline returns a match's minute-by-minute timeline: Mongo first, else
// fetched from Riot and stored. Heavy (~300-500KB) so purely on-demand —
// only the expanded match detail / analysis views ask for it.
func (s *Service) Timeline(ctx context.Context, region, matchID string) (json.RawMessage, error) {
	if raw, err := s.store.TimelineByID(ctx, matchID); err == nil {
		return raw, nil
	} else if !errors.Is(err, storage.ErrNotFound) {
		return nil, err
	}

	platform := riot.Platform(region)
	if platform == "" {
		return nil, ErrUnknownRegion
	}
	regional := riot.Regional(platform)

	raw, err := s.riot.Timeline(ctx, regional, matchID)
	if err != nil {
		return nil, err
	}
	if err := s.store.UpsertTimeline(ctx, regional, matchID, raw); err != nil {
		log.Printf("timeline store %s: %v", matchID, err)
	}
	return raw, nil
}

// backfillPlayer queues a crawler-discovered player's matches (cold — never
// ahead of user-triggered work). Season mode walks every ranked-solo id page
// back to seasonStart; otherwise only the most recent page is taken.
func (s *Service) backfillPlayer(ctx context.Context, j *storage.Job) error {
	const maxSeasonMatches = 1000 // güvenlik tavanı: oyuncu başına 10 sayfa
	enqueueMissing := func(ids []string) error {
		for _, id := range ids {
			have, err := s.store.HasMatch(ctx, id)
			if err != nil {
				return err
			}
			if have {
				continue
			}
			if ok, err := s.cache.MarkQueued(ctx, id); err == nil && !ok {
				continue // başka bir backfill zaten kuyruğa koydu
			}
			if err := s.cache.EnqueueCold(ctx, storage.Job{
				Kind: "fetch_match", Region: j.Region, MatchID: id,
			}); err != nil {
				_ = s.cache.UnmarkQueued(ctx, id)
				return err
			}
		}
		return nil
	}

	if s.seasonStart == 0 {
		ids, err := s.riot.MatchIDsByPUUID(ctx, j.Region, j.PUUID, 0, matchPageSize)
		if err != nil {
			return err
		}
		return enqueueMissing(ids)
	}

	for start := 0; start < maxSeasonMatches; start += 100 {
		ids, err := s.riot.MatchIDsFiltered(ctx, j.Region, j.PUUID, 420, s.seasonStart, start, 100)
		if err != nil {
			return err
		}
		if err := enqueueMissing(ids); err != nil {
			return err
		}
		if len(ids) < 100 {
			break
		}
	}
	return nil
}

// RecoverStuckJobs moves crashed in-flight jobs back onto their home queues.
// Call once at startup (before worker pools spawn), not per worker.
func (s *Service) RecoverStuckJobs(ctx context.Context) {
	if n, err := s.cache.RequeueStuck(ctx); err != nil {
		log.Printf("worker: requeue stuck jobs: %v", err)
	} else if n > 0 {
		log.Printf("worker: requeued %d stuck jobs", n)
	}
}

// RunInteractiveWorker consumes ONLY the interactive queue (user-triggered
// updates/searches). A dedicated pool guarantees user requests never wait
// behind the background ingestion backlog, whatever its size.
func (s *Service) RunInteractiveWorker(ctx context.Context) {
	for ctx.Err() == nil {
		job, err := s.cache.Dequeue(ctx, 5*time.Second)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("worker: dequeue: %v", err)
			time.Sleep(time.Second)
			continue
		}
		if job == nil {
			continue
		}
		s.runJob(ctx, job)
	}
}

// RunRegionalWorker drains one cluster's background queues. One pool per
// cluster keeps all four regional rate-limit budgets busy simultaneously — a
// single shared FIFO used to lock every worker onto one region while the
// other three budgets idled. preferSeed=true makes this worker favor the
// discovery queue (backfill_player/fetch_account) so name resolution and match
// discovery keep flowing while the rest of the pool downloads; everyone falls
// back to the other queue when their own is empty. Jobs that fail are NOT
// acked; they survive in the processing list and get requeued on next startup.
func (s *Service) RunRegionalWorker(ctx context.Context, cluster string, preferSeed bool) {
	// Arka plan işareti: limiter slot yarışında kullanıcı istekleri önce uyanır.
	ctx = riot.Background(ctx)
	for ctx.Err() == nil {
		if s.backgroundHold() {
			// Dev sessiz modu VEYA disk bekçisi: cold kuyruklar park halinde
			// bekler (interaktif jobs kuyruğu ayrı havuzda akmaya devam eder).
			select {
			case <-ctx.Done():
				return
			case <-time.After(10 * time.Second):
			}
			continue
		}
		job, err := s.cache.DequeueRegional(ctx, cluster, preferSeed, 5*time.Second)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("worker[%s]: dequeue: %v", cluster, err)
			time.Sleep(time.Second)
			continue
		}
		if job == nil {
			continue
		}
		s.runJob(ctx, job)
	}
}

// RunTimelineBackfill enqueues fetch_timeline jobs for recent ranked matches —
// şampiyon detayının ability order / item timing / build order verisi bu
// timeline'lardan katlanır. Pencere sınırlı: windowDays'ten eski maçlar hiç
// kuyruklanmaz (analitik patch ufuklu; timeline gerekirse yeniden fetch'lenir),
// yani backlog arşivin tamamına değil taze akışa orantılı kalır. Maç başına
// +1 Riot isteği: cold kuyruğu paylaşır, COLD_DRAIN kapalıyken bekler.
//
// Geri-basınç (2026-07-09): katlama motoru (RunTimelines) indirmeye
// yetişemezse ham timeline'lar (~400KB) diski doldurur — 65k doc / 9.2GB
// birikip disk %94'e vurdu. Katlanmayı bekleyen stok maxBacklog'u aşarsa
// bu tur kuyruklama yapılmaz; cold kuyruktaki mevcut işler ~1dk'da tükenir,
// stok katlama hızında erir, indirme ortalamada katlama hızına kilitlenir.
func (s *Service) RunTimelineBackfill(ctx context.Context, windowDays, maxBacklog int) {
	const batch = 2000
	log.Printf("timeline backfill: starting (pencere %d gün, batch %d, backlog eşiği %d)", windowDays, batch, maxBacklog)
	for ctx.Err() == nil {
		if !s.backgroundHold() {
			if backlog, err := s.store.CountTimelines(ctx); err != nil {
				s.errs.Capture(ctx, "worker", "tl_backfill_backlog", err, nil)
			} else if backlog > int64(maxBacklog) {
				log.Printf("timeline backfill: %d ham timeline katlanmayı bekliyor (eşik %d) — kuyruklama duraklatıldı", backlog, maxBacklog)
				select {
				case <-ctx.Done():
					return
				case <-time.After(30 * time.Second):
				}
				continue
			}
			since := time.Now().AddDate(0, 0, -windowDays).UnixMilli()
			cands, err := s.store.MatchesNeedingTimeline(ctx, since, batch)
			if err != nil {
				s.errs.Capture(ctx, "worker", "tl_backfill_scan", err, nil)
			} else {
				queued := make([]string, 0, len(cands))
				for _, c := range cands {
					if ctx.Err() != nil {
						break
					}
					if have, err := s.store.HasTimeline(ctx, c.MatchID); err == nil && have {
						queued = append(queued, c.MatchID) // on-demand inmiş: yalnız işaretle
						continue
					}
					if ok, err := s.cache.MarkQueued(ctx, "tl:"+c.MatchID); err == nil && !ok {
						queued = append(queued, c.MatchID) // zaten kuyrukta
						continue
					}
					if err := s.cache.EnqueueCold(ctx, storage.Job{
						Kind: "fetch_timeline", Region: c.Region, MatchID: c.MatchID, Cold: true,
					}); err != nil {
						_ = s.cache.UnmarkQueued(ctx, "tl:"+c.MatchID)
						continue
					}
					queued = append(queued, c.MatchID)
				}
				if err := s.store.MarkTimelineQueued(ctx, queued); err != nil {
					s.errs.Capture(ctx, "worker", "tl_backfill_mark", err, nil)
				}
				if len(cands) == int(batch) {
					continue // backlog derin — beklemeden sonraki sayfaya geç
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Minute):
		}
	}
}

// runJob processes one job and acks it. Failure handling:
//   - kalıcı 404 → düşür
//   - kapanış (ctx iptal) → processing'de kalır, açılışta RequeueStuck kurtarır
//   - geçici hata (timeout/5xx/429) → ack + kuyruğun BAŞINA yeniden ekle
//     (derin kuyrukta doğal backoff); 5 denemede hâlâ olmuyorsa düşür.
//     Eskiden bu işler processing'de restart'a dek kilitleniyordu — tam güç
//     testinde 778 timeout'un birikmesiyle yakalandı (2026-07-08).
func (s *Service) runJob(ctx context.Context, job *storage.Job) {
	err := s.process(ctx, job)
	if err == nil {
		if err := s.cache.Ack(ctx, job); err != nil {
			log.Printf("worker: ack: %v", err)
		}
		return
	}
	s.errs.Capture(ctx, "worker", "job_"+job.Kind, err, map[string]string{
		"region": job.Region, "matchId": job.MatchID, "puuid": job.PUUID,
		"retries": fmt.Sprint(job.Retries),
	})
	if errors.Is(err, riot.ErrNotFound) {
		_ = s.cache.Ack(ctx, job) // kalıcı 404: retry anlamsız, işi düşür
		return
	}
	if ctx.Err() != nil {
		return // kapanış: crash recovery devralır
	}
	// Ack ÖNCE (orijinal bytes ile LRem eşleşsin), sonra sayaçla yeniden kuyrukla.
	_ = s.cache.Ack(ctx, job)
	if job.Retries >= 5 {
		s.errs.Capture(ctx, "worker", "job_dropped", err, map[string]string{
			"kind": job.Kind, "matchId": job.MatchID, "puuid": job.PUUID,
		})
		if job.Kind == "fetch_match" {
			_ = s.cache.UnmarkQueued(ctx, job.MatchID) // işaret kalmasın, ileride tekrar denenebilsin
		}
		return
	}
	job.Retries++
	if job.Cold {
		_ = s.cache.EnqueueCold(ctx, *job)
	} else {
		_ = s.cache.Enqueue(ctx, *job)
	}
}

func (s *Service) process(ctx context.Context, j *storage.Job) error {
	switch j.Kind {
	case "fetch_match":
		// İşaret öncesi kuyruklanmış eski kopyalar için sigorta: kayıtlıysa
		// Riot çağrısı yakmadan işi düşür.
		if have, err := s.store.HasMatch(ctx, j.MatchID); err == nil && have {
			_ = s.cache.UnmarkQueued(ctx, j.MatchID)
			return nil
		}
		raw, err := s.riot.Match(ctx, j.Region, j.MatchID)
		if err != nil {
			return err // işaret kalır: iş processing'de retry bekliyor, kopya girmesin
		}
		if err := s.store.UpsertMatch(ctx, j.Region, raw); err != nil {
			return err
		}
		_ = s.cache.UnmarkQueued(ctx, j.MatchID)
		return nil
	case "fetch_timeline":
		// Backfiller kopyaları için sigorta: inmişse Riot çağrısı yakma.
		if have, err := s.store.HasTimeline(ctx, j.MatchID); err == nil && have {
			_ = s.cache.UnmarkQueued(ctx, "tl:"+j.MatchID)
			return nil
		}
		raw, err := s.riot.Timeline(ctx, j.Region, j.MatchID)
		if err != nil {
			return err
		}
		if err := s.store.UpsertTimeline(ctx, j.Region, j.MatchID, raw); err != nil {
			return err
		}
		_ = s.cache.UnmarkQueued(ctx, "tl:"+j.MatchID)
		return nil
	case "backfill_player":
		return s.backfillPlayer(ctx, j)
	case "fetch_account":
		// Ladder keşiflerinin Riot ID'si: leaderboard isimleri buradan çözülür.
		acct, err := s.riot.AccountByPUUID(ctx, j.Region, j.PUUID)
		if err != nil {
			return err
		}
		if err := s.store.UpsertPlayerIdentity(ctx, acct.PUUID, acct.GameName, acct.TagLine, j.Platform); err != nil {
			return err
		}
		_ = s.cache.UnmarkQueued(ctx, "acct:"+j.PUUID)
		return nil
	default:
		log.Printf("worker: unknown job kind %q, dropping", j.Kind)
		return nil
	}
}
