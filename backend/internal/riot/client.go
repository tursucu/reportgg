package riot

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ErrNotFound is returned for 404 responses (unknown summoner, no live game...).
var ErrNotFound = fmt.Errorf("riot: not found")

// Client is a rate-limited Riot Games API client. Rate limits are learned
// from Riot's response headers: X-App-Rate-Limit governs the whole key (one
// limiter per routing host) and X-Method-Rate-Limit governs each endpoint
// (one learning limiter per host+method).
type Client struct {
	apiKey string
	http   *http.Client

	mu      sync.Mutex
	apps    map[string]*RateLimiter // host → app limiter
	methods map[string]*RateLimiter // host+method → method limiter
}

func NewClient(apiKey string) *Client {
	// Default Transport host başına yalnız 2 idle bağlantı tutar: 60+ worker
	// aynı 4 regional host'a vururken her istek yeni TLS el sıkışması açıyor
	// ve timeout fırtınası çıkıyordu (tam güç testi, 2026-07-08). Bağlantı
	// havuzunu worker sayısına göre genişlet, timeout'a da pay bırak.
	transport := &http.Transport{
		MaxIdleConns:        256,
		MaxIdleConnsPerHost: 64,
		IdleConnTimeout:     90 * time.Second,
	}
	return &Client{
		apiKey:  apiKey,
		http:    &http.Client{Timeout: 15 * time.Second, Transport: transport},
		apps:    make(map[string]*RateLimiter),
		methods: make(map[string]*RateLimiter),
	}
}

// HostRateStatus is one routing host's live rate budget (admin paneli).
type HostRateStatus struct {
	Host      string         // ör. europe.api.riotgames.com, tr1.api...
	Waiters   int            // bu host'un app limitinde bekleyen istekler
	RetryInMs int64          // 429 backoff'u kaldıysa kalan süre
	Buckets   []BucketStatus // pencere doluluğu (500/10s, 30000/600s...)
}

// RateLimitSnapshot reports every known host's app-limiter utilization,
// busiest first. Method limiter waiters are folded into the host's count so
// "bekleyen" gerçek toplam kuyruğu gösterir.
func (c *Client) RateLimitSnapshot() []HostRateStatus {
	c.mu.Lock()
	hosts := make(map[string]*RateLimiter, len(c.apps))
	for h, rl := range c.apps {
		hosts[h] = rl
	}
	methods := make(map[string]*RateLimiter, len(c.methods))
	for k, rl := range c.methods {
		methods[k] = rl
	}
	c.mu.Unlock()

	out := make([]HostRateStatus, 0, len(hosts))
	for host, rl := range hosts {
		buckets, waiters, retryIn := rl.Snapshot()
		for key, mrl := range methods {
			if strings.HasPrefix(key, host+" ") {
				_, mw, _ := mrl.Snapshot()
				waiters += mw
			}
		}
		out = append(out, HostRateStatus{
			Host: host, Waiters: waiters,
			RetryInMs: retryIn.Milliseconds(), Buckets: buckets,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Waiters > out[j].Waiters })
	return out
}

// limitersFor returns (creating if needed) the app and method limiters.
func (c *Client) limitersFor(host, method string) (*RateLimiter, *RateLimiter) {
	c.mu.Lock()
	defer c.mu.Unlock()

	app, ok := c.apps[host]
	if !ok {
		app = NewRateLimiter() // seeded with dev-key defaults until headers teach us
		c.apps[host] = app
	}
	mkey := host + " " + method
	m, ok := c.methods[mkey]
	if !ok {
		m = NewLearningLimiter() // unlimited until the first response's headers
		c.methods[mkey] = m
	}
	return app, m
}

// get performs a rate-limited GET against host, decoding the JSON body into
// out. After every response both limiters resync from the rate headers; on
// 429 the offending limiter backs off per Retry-After and the call retries.
func (c *Client) get(ctx context.Context, host, method, path string, out any) error {
	app, meth := c.limitersFor(host, method)

	const maxAttempts = 3
	for attempt := 1; ; attempt++ {
		// Method limits are usually the tighter ones; wait on them first so we
		// don't burn app-window slots while blocked on a method window.
		if err := meth.Wait(ctx); err != nil {
			return err
		}
		if err := app.Wait(ctx); err != nil {
			return err
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+host+path, nil)
		if err != nil {
			return err
		}
		req.Header.Set("X-Riot-Token", c.apiKey)

		resp, err := c.http.Do(req)
		if err != nil {
			return err
		}

		// Learn the real limits from every response, whatever the status.
		app.Sync(resp.Header.Get("X-App-Rate-Limit"), resp.Header.Get("X-App-Rate-Limit-Count"))
		meth.Sync(resp.Header.Get("X-Method-Rate-Limit"), resp.Header.Get("X-Method-Rate-Limit-Count"))

		switch {
		case resp.StatusCode == http.StatusOK:
			err = json.NewDecoder(resp.Body).Decode(out)
			resp.Body.Close()
			return err

		case resp.StatusCode == http.StatusNotFound:
			resp.Body.Close()
			return ErrNotFound

		case resp.StatusCode == http.StatusTooManyRequests:
			retryAfter := 2 * time.Second
			if s := resp.Header.Get("Retry-After"); s != "" {
				if secs, err := strconv.Atoi(s); err == nil {
					retryAfter = time.Duration(secs) * time.Second
				}
			}
			// X-Rate-Limit-Type tells us which bucket we blew.
			switch resp.Header.Get("X-Rate-Limit-Type") {
			case "application":
				app.SetRetryAfter(retryAfter)
			case "method":
				meth.SetRetryAfter(retryAfter)
			default: // "service" or missing — back off everything for this host
				app.SetRetryAfter(retryAfter)
				meth.SetRetryAfter(retryAfter)
			}
			resp.Body.Close()
			if attempt >= maxAttempts {
				return fmt.Errorf("riot: rate limited after %d attempts (%s)", attempt, method)
			}
			continue

		default:
			body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
			resp.Body.Close()
			return fmt.Errorf("riot: %s%s → %d: %s", host, path, resp.StatusCode, body)
		}
	}
}

// --- Account-V1 (regional routing) ---

type Account struct {
	PUUID    string `json:"puuid"`
	GameName string `json:"gameName"`
	TagLine  string `json:"tagLine"`
}

// accountHost, Account-V1 için host seçer. Riot Account-V1'i yalnız
// americas/asia/europe kümelerinde sunar — sea host'u 403 döner (temiz
// kurulum testinde yakalandı, 2026-07-08). SEA platformları asia'ya yönlenir.
func accountHost(regional string) string {
	if regional == "sea" {
		regional = "asia"
	}
	return regional + ".api.riotgames.com"
}

func (c *Client) AccountByRiotID(ctx context.Context, regional, gameName, tagLine string) (*Account, error) {
	var a Account
	path := fmt.Sprintf("/riot/account/v1/accounts/by-riot-id/%s/%s",
		url.PathEscape(gameName), url.PathEscape(tagLine))
	if err := c.get(ctx, accountHost(regional), "account-v1.by-riot-id", path, &a); err != nil {
		return nil, err
	}
	return &a, nil
}

// AccountByPUUID resolves a player's Riot ID from their puuid (name resolution
// for crawler-discovered players — the leaderboard needs display names).
func (c *Client) AccountByPUUID(ctx context.Context, regional, puuid string) (*Account, error) {
	var a Account
	path := "/riot/account/v1/accounts/by-puuid/" + url.PathEscape(puuid)
	if err := c.get(ctx, accountHost(regional), "account-v1.by-puuid", path, &a); err != nil {
		return nil, err
	}
	return &a, nil
}

// --- Summoner-V4 (platform routing) ---

type Summoner struct {
	PUUID         string `json:"puuid"`
	ProfileIconID int    `json:"profileIconId"`
	SummonerLevel int    `json:"summonerLevel"`
	RevisionDate  int64  `json:"revisionDate"`
}

func (c *Client) SummonerByPUUID(ctx context.Context, platform, puuid string) (*Summoner, error) {
	var s Summoner
	path := "/lol/summoner/v4/summoners/by-puuid/" + url.PathEscape(puuid)
	if err := c.get(ctx, platform+".api.riotgames.com", "summoner-v4.by-puuid", path, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

// --- League-V4 (platform routing) ---

type LeagueEntry struct {
	QueueType    string `json:"queueType"` // RANKED_SOLO_5x5, RANKED_FLEX_SR
	Tier         string `json:"tier"`      // EMERALD, GOLD...
	Rank         string `json:"rank"`      // I..IV
	LeaguePoints int    `json:"leaguePoints"`
	Wins         int    `json:"wins"`
	Losses       int    `json:"losses"`
}

func (c *Client) LeagueEntriesByPUUID(ctx context.Context, platform, puuid string) ([]LeagueEntry, error) {
	var entries []LeagueEntry
	path := "/lol/league/v4/entries/by-puuid/" + url.PathEscape(puuid)
	if err := c.get(ctx, platform+".api.riotgames.com", "league-v4.entries-by-puuid", path, &entries); err != nil {
		return nil, err
	}
	return entries, nil
}

// --- League-EXP-V4 (platform routing) — ladder crawling ---

// LeagueExpEntry is one ladder row. Entries carry the puuid directly, so the
// crawler never needs a per-player identity call.
type LeagueExpEntry struct {
	PUUID        string `json:"puuid"`
	QueueType    string `json:"queueType"`
	Tier         string `json:"tier"`
	Rank         string `json:"rank"`
	LeaguePoints int    `json:"leaguePoints"`
	Wins         int    `json:"wins"`
	Losses       int    `json:"losses"`
	Veteran      bool   `json:"veteran"`
	Inactive     bool   `json:"inactive"`
	FreshBlood   bool   `json:"freshBlood"`
	HotStreak    bool   `json:"hotStreak"`
}

// LeagueExpEntries pages through a tier/division ladder (page starts at 1;
// an empty slice means past the end). Apex tiers use division "I".
func (c *Client) LeagueExpEntries(ctx context.Context, platform, queue, tier, division string, page int) ([]LeagueExpEntry, error) {
	var entries []LeagueExpEntry
	path := fmt.Sprintf("/lol/league-exp/v4/entries/%s/%s/%s?page=%d",
		url.PathEscape(queue), url.PathEscape(tier), url.PathEscape(division), page)
	if err := c.get(ctx, platform+".api.riotgames.com", "league-exp-v4.entries", path, &entries); err != nil {
		return nil, err
	}
	return entries, nil
}

// --- Match-V5 (regional routing) ---

func (c *Client) MatchIDsByPUUID(ctx context.Context, regional, puuid string, start, count int) ([]string, error) {
	var ids []string
	path := fmt.Sprintf("/lol/match/v5/matches/by-puuid/%s/ids?start=%d&count=%d",
		url.PathEscape(puuid), start, count)
	if err := c.get(ctx, regional+".api.riotgames.com", "match-v5.ids-by-puuid", path, &ids); err != nil {
		return nil, err
	}
	return ids, nil
}

// MatchIDsFiltered lists match ids constrained by queue and start time (epoch
// seconds) — the season-backfill workhorse. count max 100 per Riot.
func (c *Client) MatchIDsFiltered(ctx context.Context, regional, puuid string, queue int, startTime int64, start, count int) ([]string, error) {
	var ids []string
	path := fmt.Sprintf("/lol/match/v5/matches/by-puuid/%s/ids?queue=%d&startTime=%d&start=%d&count=%d",
		url.PathEscape(puuid), queue, startTime, start, count)
	if err := c.get(ctx, regional+".api.riotgames.com", "match-v5.ids-by-puuid", path, &ids); err != nil {
		return nil, err
	}
	return ids, nil
}

// Match is stored as raw JSON: Match-V5 payloads are large and we persist them
// verbatim in MongoDB; typed views are projected at the GraphQL layer.
func (c *Client) Match(ctx context.Context, regional, matchID string) (json.RawMessage, error) {
	var m json.RawMessage
	path := "/lol/match/v5/matches/" + url.PathEscape(matchID)
	if err := c.get(ctx, regional+".api.riotgames.com", "match-v5.by-id", path, &m); err != nil {
		return nil, err
	}
	return m, nil
}

// Timeline fetches the minute-by-minute Match-V5 timeline (gold/xp/cs frames,
// item purchases, skill-ups, kill positions). Stored raw like matches; heavy
// (~300-500KB), so only fetched on demand.
func (c *Client) Timeline(ctx context.Context, regional, matchID string) (json.RawMessage, error) {
	var t json.RawMessage
	path := "/lol/match/v5/matches/" + url.PathEscape(matchID) + "/timeline"
	if err := c.get(ctx, regional+".api.riotgames.com", "match-v5.timeline", path, &t); err != nil {
		return nil, err
	}
	return t, nil
}

// --- Spectator-V5 (platform routing) ---

func (c *Client) ActiveGameByPUUID(ctx context.Context, platform, puuid string) (json.RawMessage, error) {
	var g json.RawMessage
	path := "/lol/spectator/v5/active-games/by-summoner/" + url.PathEscape(puuid)
	if err := c.get(ctx, platform+".api.riotgames.com", "spectator-v5.active-games", path, &g); err != nil {
		return nil, err
	}
	return g, nil
}
