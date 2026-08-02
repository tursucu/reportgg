package storage

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// ErrNotFound is returned when a document does not exist.
var ErrNotFound = errors.New("storage: not found")

// Store persists players and raw Match-V5 payloads in MongoDB.
type Store struct {
	client    *mongo.Client
	db        *mongo.Database
	players   *mongo.Collection
	matches   *mongo.Collection
	lpsnaps   *mongo.Collection
	timelines *mongo.Collection
	ladder    *mongo.Collection
	crawlLog  *mongo.Collection
}

// Database exposes the underlying database for sibling subsystems
// (analytics, ads) that manage their own collections.
func (s *Store) Database() *mongo.Database { return s.db }

// Player is our persisted view of a summoner (identity + rank snapshot).
type Player struct {
	PUUID         string        `bson:"_id" json:"puuid"`
	GameName      string        `bson:"gameName" json:"gameName"`
	TagLine       string        `bson:"tagLine" json:"tagLine"`
	Region        string        `bson:"region" json:"region"` // platform, e.g. tr1
	ProfileIconID int           `bson:"profileIconId" json:"profileIconId"`
	SummonerLevel int           `bson:"summonerLevel" json:"summonerLevel"`
	LeagueEntries []LeagueEntry `bson:"leagueEntries" json:"leagueEntries"`
	UpdatedAt     time.Time     `bson:"updatedAt" json:"updatedAt"`
	// IdentityAt: gameName/tagLine'ın Riot'tan en son doğrulandığı an. Riot ID'ler
	// el değiştirebilir — crawler 7 günden eski kimlikleri yeniden çözdürür.
	IdentityAt time.Time `bson:"identityAt,omitempty" json:"-"`
	// NameLc: gameName'in aramaya uygun küçük harfli hali. Anlık arama (yazarken
	// öneri) bu alan üzerinde ARALIK sorgusu yapar — regex DEĞİL: "^abc" tarzı
	// harf-duyarsız regex indeksi kullanamaz, aralık ([q, q+￿)) kullanır.
	NameLc string `bson:"nameLc,omitempty" json:"-"`
}

// NormName is the single normalization used for both writing nameLc and
// querying it. Go'nun strings.ToLower'ı unicode-farkında; Mongo'nun $toLower'ı
// yalnız ASCII için tanımlı — bu yüzden backfill de Mongo pipeline'ıyla DEĞİL
// bu fonksiyonla yapılır (aksi halde Kiril/Türkçe adlar iki yazımla kalırdı).
func NormName(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// LeagueEntry mirrors League-V4 ranked entries.
type LeagueEntry struct {
	QueueType    string `bson:"queueType" json:"queueType"`
	Tier         string `bson:"tier" json:"tier"`
	Rank         string `bson:"rank" json:"rank"`
	LeaguePoints int    `bson:"leaguePoints" json:"leaguePoints"`
	Wins         int    `bson:"wins" json:"wins"`
	Losses       int    `bson:"losses" json:"losses"`
}

// MatchDoc stores one raw Match-V5 payload plus index fields.
type MatchDoc struct {
	MatchID      string    `bson:"_id"`
	Region       string    `bson:"region"`       // regional cluster, e.g. europe
	Participants []string  `bson:"participants"` // puuids, for by-player queries
	GameEndTs    int64     `bson:"gameEndTs"`    // ms epoch, for sorting
	Data         bson.Raw  `bson:"data"`         // verbatim Riot payload
	FetchedAt    time.Time `bson:"fetchedAt"`
	Agg          bool      `bson:"agg"` // champion aggregates processed?
	// Pagg: per-player career aggregates processed? (player_champion_stats)
	Pagg bool `bson:"pagg"`
	// Tlq: timeline fetch işi kuyruklandı mı? (timeline backfiller taraması)
	Tlq bool `bson:"tlq"`
	// Tla: timeline şampiyon agregatlarına katlandı mı? Kalıcı işaret — timeline
	// dokümanı TTL'le uçup yeniden fetch'lenirse çift sayımı bu önler.
	Tla bool `bson:"tla"`
	// Compact: data pruned to read-path fields (old + aggregated matches only).
	Compact bool `bson:"compact"`
	// Derived metrics per puuid, computed once at ingestion (older docs lack it;
	// readers fall back to enrich.FromBSON).
	Derived map[string]enrich.Derived `bson:"derived,omitempty"`
	// DerivedTl: timeline katlanırken gömülen oyuncu başına kompakt blok
	// (ham timeline silinir; starter/core/rota buradan okunur).
	DerivedTl map[string]DerivedTlBlock `bson:"derivedTl,omitempty"`
	// LP change per puuid, lazily resolved from lp_snapshots on first read.
	Lp map[string]LpChange `bson:"lp,omitempty"`
	// Rank of each participant around match time, lazily resolved from
	// lp_snapshots/ladder on first scoreboard view and embedded (frozen).
	Ranks map[string]RankAt `bson:"ranks,omitempty"`
}

// DerivedTlBlock is the per-participant timeline derivative embedded at fold.
type DerivedTlBlock struct {
	St      []int  `bson:"st,omitempty"`
	// Sk: seviye sırasıyla basılan slotlar ("1213..." 18 hane) — oyuncuya
	// özel yetenek sırası (top-player seçimi) buradan sayılır.
	Sk      string `bson:"sk,omitempty"`
	Core    int    `bson:"core,omitempty"`
	CoreSec int64  `bson:"coreSec,omitempty"`
	L4      int64  `bson:"l4,omitempty"`
	Route   string `bson:"route,omitempty"`
	// Skor v2 faz özellikleri (sv=2 işaretli bloklarda dolu; eski kayıtlarda
	// yok → PhaseScoresFor nil döner, okuyucu mvpScore'a düşer).
	enrich.TlFeatures `bson:",inline"`
}

// RankAt is a participant's rank near match time (scoreboard display).
type RankAt struct {
	Tier string `bson:"t" json:"tier"`
	Rank string `bson:"r" json:"rank"`
	Lp   int    `bson:"lp" json:"lp"`
}

// LpChange is a match's LP effect on one player, resolved from the snapshot
// series and embedded into the match doc so it is computed exactly once.
type LpChange struct {
	BeforeTier string `bson:"bTier,omitempty" json:"beforeTier"`
	BeforeRank string `bson:"bRank,omitempty" json:"beforeRank"`
	BeforeLp   int    `bson:"bLp,omitempty" json:"beforeLp"`
	AfterTier  string `bson:"aTier,omitempty" json:"afterTier"`
	AfterRank  string `bson:"aRank,omitempty" json:"afterRank"`
	AfterLp    int    `bson:"aLp,omitempty" json:"afterLp"`
	// Diff is nil when tier/division changed (see Promoted/Demoted).
	Diff     *int `bson:"diff,omitempty" json:"diff,omitempty"`
	Promoted bool `bson:"promoted,omitempty" json:"promoted"`
	Demoted  bool `bson:"demoted,omitempty" json:"demoted"`
	// Ambiguous marks a permanently unresolvable match (no snapshot before it,
	// or several games between the surrounding snapshots) so reads stop retrying.
	Ambiguous bool `bson:"ambiguous,omitempty" json:"-"`
}

func NewStore(ctx context.Context, uri, db string) (*Store, error) {
	client, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		return nil, err
	}
	if err := client.Ping(ctx, nil); err != nil {
		return nil, err
	}

	database := client.Database(db)
	s := &Store{
		client:    client,
		db:        database,
		players:   database.Collection("players"),
		matches:   database.Collection("matches"),
		lpsnaps:   database.Collection("lp_snapshots"),
		timelines: database.Collection("timelines"),
		ladder:    database.Collection("ladder"),
		crawlLog:  database.Collection("crawl_log"),
	}
	// Leaderboard reads: platform+queue+tier sorted by LP; discovery log by time.
	_, err = s.ladder.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{
			{Key: "platform", Value: 1}, {Key: "queueType", Value: 1},
			{Key: "tier", Value: 1}, {Key: "leaguePoints", Value: -1},
		},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.crawlLog.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "ts", Value: -1}},
	})
	if err != nil {
		return nil, err
	}
	// Aggregator: tier lookups by puuid; unprocessed-match scans via a partial
	// index that only holds agg:false docs (stays tiny as the backlog drains).
	_, err = s.ladder.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "puuid", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "agg", Value: 1}},
		Options: options.Index().SetPartialFilterExpression(bson.M{"agg": false}),
	})
	if err != nil {
		return nil, err
	}
	// Player-aggregation backlog (mirror of the agg partial index).
	_, err = s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "pagg", Value: 1}},
		Options: options.Index().SetPartialFilterExpression(bson.M{"pagg": false}),
	})
	if err != nil {
		return nil, err
	}
	// Compaction backlog: agg'lenmiş + compact edilmemiş eski maçlar. Partial
	// index yalnızca compact:false belgeleri tutar — kompaksiyon ilerledikçe küçülür.
	_, err = s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "agg", Value: 1}, {Key: "gameEndTs", Value: 1}},
		Options: options.Index().SetPartialFilterExpression(bson.M{"compact": false}),
	})
	if err != nil {
		return nil, err
	}
	// Timelines are heavy (~400KB) and refetchable on demand: expire after 30
	// days instead of accumulating forever (analyses persist their outputs).
	_, err = s.timelines.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "fetchedAt", Value: 1}},
		Options: options.Index().SetExpireAfterSeconds(30 * 24 * 3600),
	})
	if err != nil {
		return nil, err
	}
	// Timeline-agregasyon backlog'u (agg/pagg partial index deseninin aynısı).
	_, err = s.timelines.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "tagg", Value: 1}},
		Options: options.Index().SetPartialFilterExpression(bson.M{"tagg": false}),
	})
	if err != nil {
		return nil, err
	}
	// Timeline backfiller: kuyruklanmamış RANKED taze maçlar, yeniden eskiye.
	// Partial filtre queueId'yi DE içerir — 2026-07-18 canlı olayı: yalnız
	// tlq:false filtreli eski sürümde canlıdaki maçların çoğu tlq:false
	// olduğundan tarama pencerede ne varsa 40-78KB'lık dokümanı okuyup
	// queueId'ye bakıyordu (53sn'lik getmore'lar, Mongo %113 CPU,
	// championStats 5.5s). Eski indeks isimle düşürülür (yoksa hata önemsiz).
	_, _ = s.matches.Indexes().DropOne(ctx, "gameEndTs_-1")
	_, err = s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "gameEndTs", Value: -1}},
		Options: options.Index().
			SetName("tl_candidates").
			SetPartialFilterExpression(bson.M{
				"tlq":               false,
				"data.info.queueId": bson.M{"$in": bson.A{420, 440}},
			}),
	})
	if err != nil {
		return nil, err
	}
	// Season-backfill seeding: unqueued rows per platform+tier (partial index
	// keeps only the shrinking backlog).
	_, err = s.ladder.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{
			{Key: "platform", Value: 1}, {Key: "queueType", Value: 1},
			{Key: "tier", Value: 1}, {Key: "backfillQueued", Value: 1},
		},
		Options: options.Index().SetPartialFilterExpression(bson.M{"backfillQueued": false}),
	})
	if err != nil {
		return nil, err
	}
	_, err = s.lpsnaps.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "puuid", Value: 1}, {Key: "queueType", Value: 1}, {Key: "ts", Value: -1}},
	})
	if err != nil {
		return nil, err
	}

	// Indexes: match lookups by participant sorted by recency; player lookups by riot id.
	_, err = s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "participants", Value: 1}, {Key: "gameEndTs", Value: -1}},
	})
	if err != nil {
		return nil, err
	}
	_, err = s.players.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "gameName", Value: 1}, {Key: "tagLine", Value: 1}, {Key: "region", Value: 1}},
	})
	if err != nil {
		return nil, err
	}
	// Anlık arama: nameLc üzerinde önek ARALIĞI + region bölge filtresi indeks
	// içinde çözülür (belge okumadan). Kısmi indeks — kimliği çözülmemiş
	// oyuncularda nameLc yok, indeks yalnız aranabilir satırları taşır.
	_, err = s.players.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "nameLc", Value: 1}, {Key: "region", Value: 1}, {Key: "tagLine", Value: 1}},
		Options: options.Index().SetName("player_search").
			SetPartialFilterExpression(bson.M{"nameLc": bson.M{"$exists": true}}),
	})
	if err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) Close(ctx context.Context) error { return s.client.Disconnect(ctx) }

// --- players ---

func (s *Store) UpsertPlayer(ctx context.Context, p *Player) error {
	p.UpdatedAt = time.Now()
	p.IdentityAt = p.UpdatedAt // isim Riot Account-V1'den taze geldi
	p.NameLc = NormName(p.GameName)
	_, err := s.players.ReplaceOne(ctx,
		bson.M{"_id": p.PUUID}, p, options.Replace().SetUpsert(true))
	return err
}

// ClearStaleNames blanks the Riot ID on OTHER player docs carrying the same
// name+tag+region. Riot IDs change hands: when a profile refresh proves the
// name now belongs to `puuid`, any older holder's stored identity is stale —
// leaderboard'da yanlış oyuncuya isim yazdırır (Agurin olayı, 2026-07-08).
// Blanked rows re-resolve via the crawler's fetch_account sweep.
func (s *Store) ClearStaleNames(ctx context.Context, puuid, gameName, tagLine, region string) error {
	_, err := s.players.UpdateMany(ctx,
		bson.M{
			"_id":      bson.M{"$ne": puuid},
			"gameName": gameName, "tagLine": tagLine, "region": region,
		},
		bson.M{
			"$set":   bson.M{"gameName": "", "tagLine": "", "identityAt": time.Time{}},
			"$unset": bson.M{"nameLc": ""}, // aramada da görünmesin
		},
		options.Update().SetCollation(&options.Collation{Locale: "en", Strength: 2}))
	return err
}

// UpsertPlayerIdentity writes just a player's Riot ID (fetch_account worker).
// It must not clobber full profiles: name/tag are $set (Riot IDs change), the
// rest only on insert. updatedAt is left at zero on insert so the first real
// profile visit still counts as stale and triggers a full refresh.
func (s *Store) UpsertPlayerIdentity(ctx context.Context, puuid, gameName, tagLine, platform string) error {
	_, err := s.players.UpdateByID(ctx, puuid, bson.M{
		"$set": bson.M{
			"gameName": gameName, "tagLine": tagLine,
			"nameLc": NormName(gameName), "identityAt": time.Now(),
		},
		"$setOnInsert": bson.M{"region": platform, "updatedAt": time.Time{}},
	}, options.Update().SetUpsert(true))
	return err
}

// SearchPlayers powers the type-ahead: prefix match on nameLc, optionally
// scoped to one platform. Sıralama neden Go tarafında: indeks aralık taraması
// alfabetik döner ("faker" araması FakerFan1 gibi satırlarla dolar), Mongo
// tarafında popülerliğe göre sıralamak tüm eşleşmeleri belleğe alırdı. Bunun
// yerine indeksten ucuz bir aday kümesi alınır, skorlama burada yapılır.
func (s *Store) SearchPlayers(ctx context.Context, query, platform string, limit int) ([]Player, error) {
	q := NormName(query)
	if q == "" {
		return nil, nil
	}
	if limit <= 0 || limit > 20 {
		limit = 10
	}
	filter := bson.M{"nameLc": bson.M{"$gte": q, "$lt": q + "￿"}}
	if platform != "" {
		filter["region"] = platform
	}
	// Aday tavanı: yaygın öneklerde ("a") tüm koleksiyonu değil ilk 200 indeks
	// girdisini okuruz. Alfabetik olarak yakın adlar zaten en alakalı olanlar.
	const candidates = 200
	cur, err := s.players.Find(ctx, filter, options.Find().
		SetLimit(candidates).
		SetProjection(bson.M{
			"gameName": 1, "tagLine": 1, "region": 1, "nameLc": 1,
			"profileIconId": 1, "summonerLevel": 1, "leagueEntries": 1,
		}))
	if err != nil {
		return nil, err
	}
	var rows []Player
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	sort.SliceStable(rows, func(i, j int) bool {
		return searchScore(&rows[i], q) > searchScore(&rows[j], q)
	})
	if len(rows) > limit {
		rows = rows[:limit]
	}
	return rows, nil
}

// searchScore ranks a candidate: tam eşleşme her zaman önde, sonra solo-queue
// derecesi (aranan isim genelde ünlü/yüksek dereceli oyuncudur), en sonda hesap
// seviyesi (dereceli oynamayanlar arasında gerçek hesabı öne çıkarır).
func searchScore(p *Player, q string) int {
	score := 0
	if p.NameLc == q {
		score += 1_000_000
	}
	for _, e := range p.LeagueEntries {
		if e.QueueType != "RANKED_SOLO_5x5" {
			continue
		}
		score += (tierOrder[e.Tier]+1)*1000 + e.LeaguePoints
	}
	return score + p.SummonerLevel
}

// searchNamesMigration marks the one-time nameLc fill (migrations koleksiyonu).
const searchNamesMigration = "search-namelc-v1"

// MigrateSearchNames fills nameLc on rows written before the search index
// existed, once per deployment history. Arka planda çağrılır: $exists:false
// indeks kullanamaz, tek tam tarama gerekir (134k oyuncuda saniyeler).
func (s *Store) MigrateSearchNames(ctx context.Context) (int, error) {
	migr := s.db.Collection("migrations")
	if n, _ := migr.CountDocuments(ctx, bson.M{"_id": searchNamesMigration}, options.Count().SetLimit(1)); n > 0 {
		return 0, nil
	}
	done, err := s.backfillNameLc(ctx)
	if err != nil {
		return done, err
	}
	_, err = migr.UpdateOne(ctx, bson.M{"_id": searchNamesMigration},
		bson.M{"$set": bson.M{"at": time.Now(), "rows": done}}, options.Update().SetUpsert(true))
	return done, err
}

// backfillNameLc: Mongo pipeline'ıyla ($toLower) YAPILMAZ — o yalnız ASCII için
// tanımlı, yazma yolundaki Go normalizasyonuyla ayrışırdı (Kiril/Türkçe adlar
// iki ayrı yazımla kalır, arama tutmaz).
func (s *Store) backfillNameLc(ctx context.Context) (int, error) {
	cur, err := s.players.Find(ctx, bson.M{
		"gameName": bson.M{"$ne": ""},
		"nameLc":   bson.M{"$exists": false},
	}, options.Find().SetProjection(bson.M{"gameName": 1}).SetBatchSize(1000))
	if err != nil {
		return 0, err
	}
	defer cur.Close(ctx)

	var ops []mongo.WriteModel
	done := 0
	flush := func() error {
		if len(ops) == 0 {
			return nil
		}
		if _, err := s.players.BulkWrite(ctx, ops, options.BulkWrite().SetOrdered(false)); err != nil {
			return err
		}
		done += len(ops)
		ops = ops[:0]
		return nil
	}
	for cur.Next(ctx) {
		var p Player
		if err := cur.Decode(&p); err != nil {
			continue
		}
		lc := NormName(p.GameName)
		if lc == "" {
			continue
		}
		ops = append(ops, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": p.PUUID}).
			SetUpdate(bson.M{"$set": bson.M{"nameLc": lc}}))
		if len(ops) >= 1000 {
			if err := flush(); err != nil {
				return done, err
			}
		}
	}
	if err := flush(); err != nil {
		return done, err
	}
	return done, cur.Err()
}

func (s *Store) PlayerByPUUID(ctx context.Context, puuid string) (*Player, error) {
	var p Player
	err := s.players.FindOne(ctx, bson.M{"_id": puuid}).Decode(&p)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Store) PlayerByRiotID(ctx context.Context, gameName, tagLine, region string) (*Player, error) {
	var p Player
	// Riot IDs are case/space-insensitive; store canonical form and query with collation.
	err := s.players.FindOne(ctx,
		bson.M{"gameName": gameName, "tagLine": tagLine, "region": region},
		options.FindOne().SetCollation(&options.Collation{Locale: "en", Strength: 2}),
	).Decode(&p)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// --- lp snapshots ---

// LpSnapshot records a player's LP at a moment in time; series of these give
// per-match LP deltas and LP-over-time graphs. Wins/Losses pin the game count,
// which lets per-match LP attribution be exact (diff==1 game between snapshots).
type LpSnapshot struct {
	PUUID        string    `bson:"puuid"`
	QueueType    string    `bson:"queueType"`
	Tier         string    `bson:"tier"`
	Rank         string    `bson:"rank"`
	LeaguePoints int       `bson:"leaguePoints"`
	Wins         int       `bson:"wins,omitempty"`
	Losses       int       `bson:"losses,omitempty"`
	Ts           time.Time `bson:"ts"`
}

// RecordLpSnapshots inserts one snapshot per entry, skipping entries whose
// state equals the latest stored snapshot (no churn on no-op refreshes).
func (s *Store) RecordLpSnapshots(ctx context.Context, puuid string, entries []LeagueEntry) error {
	now := time.Now()
	for _, e := range entries {
		var last LpSnapshot
		err := s.lpsnaps.FindOne(ctx,
			bson.M{"puuid": puuid, "queueType": e.QueueType},
			options.FindOne().SetSort(bson.D{{Key: "ts", Value: -1}}),
		).Decode(&last)
		if err == nil && last.LeaguePoints == e.LeaguePoints &&
			last.Tier == e.Tier && last.Rank == e.Rank &&
			last.Wins == e.Wins && last.Losses == e.Losses {
			continue
		}
		if err != nil && !errors.Is(err, mongo.ErrNoDocuments) {
			return err
		}
		_, err = s.lpsnaps.InsertOne(ctx, LpSnapshot{
			PUUID: puuid, QueueType: e.QueueType,
			Tier: e.Tier, Rank: e.Rank, LeaguePoints: e.LeaguePoints,
			Wins: e.Wins, Losses: e.Losses, Ts: now,
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// SnapshotLadderChanges records lp_snapshots for ladder rows whose ranked state
// changed since the stored row (and a baseline for first-seen rows). Call it
// BEFORE BulkUpsertLadder — it reads the previous state from the ladder docs.
// This turns the crawler into a dense LP tracker for the whole ladder, which is
// what makes per-match LP attribution possible for players who never visit us.
func (s *Store) SnapshotLadderChanges(ctx context.Context, entries []LadderEntry) error {
	if len(entries) == 0 {
		return nil
	}
	ids := make([]string, len(entries))
	for i, e := range entries {
		ids[i] = e.ID
	}
	cur, err := s.ladder.Find(ctx, bson.M{"_id": bson.M{"$in": ids}},
		options.Find().SetProjection(bson.M{
			"tier": 1, "rank": 1, "leaguePoints": 1, "wins": 1, "losses": 1,
		}))
	if err != nil {
		return err
	}
	var prevRows []struct {
		ID           string `bson:"_id"`
		Tier         string `bson:"tier"`
		Rank         string `bson:"rank"`
		LeaguePoints int    `bson:"leaguePoints"`
		Wins         int    `bson:"wins"`
		Losses       int    `bson:"losses"`
	}
	if err := cur.All(ctx, &prevRows); err != nil {
		return err
	}
	prev := make(map[string]int, len(prevRows)) // id → index
	for i, r := range prevRows {
		prev[r.ID] = i
	}

	now := time.Now()
	var docs []any
	for _, e := range entries {
		if i, ok := prev[e.ID]; ok {
			p := prevRows[i]
			if p.Tier == e.Tier && p.Rank == e.Rank && p.LeaguePoints == e.LeaguePoints &&
				p.Wins == e.Wins && p.Losses == e.Losses {
				continue
			}
		}
		docs = append(docs, LpSnapshot{
			PUUID: e.PUUID, QueueType: e.QueueType,
			Tier: e.Tier, Rank: e.Rank, LeaguePoints: e.LeaguePoints,
			Wins: e.Wins, Losses: e.Losses, Ts: now,
		})
	}
	if len(docs) == 0 {
		return nil
	}
	_, err = s.lpsnaps.InsertMany(ctx, docs, options.InsertMany().SetOrdered(false))
	return err
}

// LpHistory returns snapshots for a queue within the last `days`, oldest first.
func (s *Store) LpHistory(ctx context.Context, puuid, queueType string, days int) ([]LpSnapshot, error) {
	since := time.Now().AddDate(0, 0, -days)
	cur, err := s.lpsnaps.Find(ctx,
		bson.M{"puuid": puuid, "queueType": queueType, "ts": bson.M{"$gte": since}},
		options.Find().SetSort(bson.D{{Key: "ts", Value: 1}}))
	if err != nil {
		return nil, err
	}
	var snaps []LpSnapshot
	if err := cur.All(ctx, &snaps); err != nil {
		return nil, err
	}
	return snaps, nil
}

// RecentPlayers lists the most recently refreshed players (admin view).
func (s *Store) RecentPlayers(ctx context.Context, limit int64) ([]Player, error) {
	cur, err := s.players.Find(ctx, bson.M{},
		options.Find().SetSort(bson.D{{Key: "updatedAt", Value: -1}}).SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var players []Player
	if err := cur.All(ctx, &players); err != nil {
		return nil, err
	}
	return players, nil
}

// --- ladder (league-exp crawler output: current rank state per player) ---

// LadderEntry is a player's current position on a ranked ladder. One doc per
// platform+queue+player; the crawler refreshes these continuously.
type LadderEntry struct {
	ID           string    `bson:"_id"` // platform:queueType:puuid
	PUUID        string    `bson:"puuid"`
	Platform     string    `bson:"platform"`
	QueueType    string    `bson:"queueType"`
	Tier         string    `bson:"tier"`
	Rank         string    `bson:"rank"`
	LeaguePoints int       `bson:"leaguePoints"`
	Wins         int       `bson:"wins"`
	Losses       int       `bson:"losses"`
	Veteran      bool      `bson:"veteran"`
	HotStreak    bool      `bson:"hotStreak"`
	FirstSeenAt  time.Time `bson:"firstSeenAt"`
	UpdatedAt    time.Time `bson:"updatedAt"`
	// Season backfill bookkeeping: has this player's match history been queued?
	BackfillQueued bool `bson:"backfillQueued"`
}

// BulkUpsertLadder writes one page of ladder rows and returns the puuids that
// were inserted for the first time (new discoveries → registration log).
func (s *Store) BulkUpsertLadder(ctx context.Context, entries []LadderEntry) ([]string, error) {
	if len(entries) == 0 {
		return nil, nil
	}
	now := time.Now()
	models := make([]mongo.WriteModel, len(entries))
	for i, e := range entries {
		models[i] = mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": e.ID}).
			SetUpdate(bson.M{
				"$set": bson.M{
					"puuid": e.PUUID, "platform": e.Platform, "queueType": e.QueueType,
					"tier": e.Tier, "rank": e.Rank, "leaguePoints": e.LeaguePoints,
					"wins": e.Wins, "losses": e.Losses,
					"veteran": e.Veteran, "hotStreak": e.HotStreak,
					"updatedAt": now,
				},
				"$setOnInsert": bson.M{"firstSeenAt": now, "backfillQueued": false},
			}).
			SetUpsert(true)
	}
	res, err := s.ladder.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	if err != nil {
		return nil, err
	}
	newIDs := make([]string, 0, len(res.UpsertedIDs))
	for i := range res.UpsertedIDs {
		newIDs = append(newIDs, entries[i].PUUID)
	}
	return newIDs, nil
}

// DiscoveryLog is the registration log: one row per player first seen by the
// crawler (admin "kayıt logu").
type DiscoveryLog struct {
	PUUID    string    `bson:"puuid" json:"puuid"`
	Platform string    `bson:"platform" json:"platform"`
	Tier     string    `bson:"tier" json:"tier"`
	Rank     string    `bson:"rank" json:"rank"`
	Ts       time.Time `bson:"ts" json:"ts"`
}

func (s *Store) LogDiscoveries(ctx context.Context, rows []DiscoveryLog) error {
	if len(rows) == 0 {
		return nil
	}
	docs := make([]any, len(rows))
	for i, r := range rows {
		docs[i] = r
	}
	_, err := s.crawlLog.InsertMany(ctx, docs, options.InsertMany().SetOrdered(false))
	return err
}

// RecentDiscoveries returns the newest registration-log rows.
func (s *Store) RecentDiscoveries(ctx context.Context, limit int64) ([]DiscoveryLog, error) {
	cur, err := s.crawlLog.Find(ctx, bson.M{},
		options.Find().SetSort(bson.D{{Key: "ts", Value: -1}}).SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var rows []DiscoveryLog
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	return rows, nil
}

// UnqueuedLadder returns ladder rows whose season backfill hasn't been queued
// yet, for one platform+tier (the crawler seeds apex-first with this).
func (s *Store) UnqueuedLadder(ctx context.Context, platform, tier string, limit int64) ([]LadderEntry, error) {
	cur, err := s.ladder.Find(ctx, bson.M{
		"platform": platform, "queueType": "RANKED_SOLO_5x5",
		"tier": tier, "backfillQueued": false,
	}, options.Find().SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var rows []LadderEntry
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	return rows, nil
}

// MarkBackfillQueued flags ladder rows as queued for season backfill.
func (s *Store) MarkBackfillQueued(ctx context.Context, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := s.ladder.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": ids}},
		bson.M{"$set": bson.M{"backfillQueued": true}})
	return err
}

// MigrateFlags backfills missing bool flags on docs created before the fields
// existed. Idempotent; call once at startup.
// flagsMigrationVersion: yeni bir bayrak migrasyonu eklediğinde artır —
// yalnız o açılış tam tarama yapar. $exists:false index kullanamadığından
// bu işaret olmadan HER açılış 5× tam koleksiyon taraması yiyordu (926k
// maçta ~3 dk; canlıda kullanıcı kaybı demek — kullanıcı kararı 2026-07-09).
const flagsMigrationVersion = "flags-v4-tlq-tagg"

func (s *Store) MigrateFlags(ctx context.Context) error {
	migr := s.db.Collection("migrations")
	if n, _ := migr.CountDocuments(ctx, bson.M{"_id": flagsMigrationVersion}, options.Count().SetLimit(1)); n > 0 {
		return nil // bu sürüm zaten koştu
	}
	if _, err := s.ladder.UpdateMany(ctx,
		bson.M{"backfillQueued": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"backfillQueued": false}}); err != nil {
		return err
	}
	if _, err := s.matches.UpdateMany(ctx,
		bson.M{"agg": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"agg": false}}); err != nil {
		return err
	}
	if _, err := s.matches.UpdateMany(ctx,
		bson.M{"compact": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"compact": false}}); err != nil {
		return err
	}
	if _, err := s.matches.UpdateMany(ctx,
		bson.M{"pagg": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"pagg": false}}); err != nil {
		return err
	}
	// Timeline ingest bayrakları (2026-07-09): tlq (kuyruklandı) maçlarda,
	// tagg (katlandı) timeline'larda. Tla için migrasyon gerekmez —
	// $exists:false timeline agregatöründe zaten "katlanmadı" okunur (bool zero).
	if _, err := s.matches.UpdateMany(ctx,
		bson.M{"tlq": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"tlq": false}}); err != nil {
		return err
	}
	if _, err := s.timelines.UpdateMany(ctx,
		bson.M{"tagg": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"tagg": false}}); err != nil {
		return err
	}
	_, err := s.db.Collection("migrations").UpdateByID(ctx, flagsMigrationVersion,
		bson.M{"$set": bson.M{"at": time.Now()}}, options.Update().SetUpsert(true))
	return err
}

// LadderCount reports total tracked ladder rows (admin stats).
func (s *Store) LadderCount(ctx context.Context) (int64, error) {
	return s.ladder.EstimatedDocumentCount(ctx)
}

// LadderPosition returns a player's 1-based position among tracked ladder rows
// (platform+queue) and the total tracked count. Ordering: tier > division > LP.
func (s *Store) LadderPosition(ctx context.Context, platform, queueType, tier, rank string, lp int) (int64, int64, error) {
	base := bson.M{"platform": platform, "queueType": queueType}

	var higherTiers []string
	for t, ord := range tierOrder {
		if ord > tierOrder[tier] {
			higherTiers = append(higherTiers, t)
		}
	}
	var higherRanks []string
	for r, ord := range rankOrder {
		if ord > rankOrder[rank] {
			higherRanks = append(higherRanks, r)
		}
	}

	better := int64(0)
	if len(higherTiers) > 0 {
		n, err := s.ladder.CountDocuments(ctx, bson.M{
			"platform": platform, "queueType": queueType, "tier": bson.M{"$in": higherTiers},
		})
		if err != nil {
			return 0, 0, err
		}
		better += n
	}
	if len(higherRanks) > 0 {
		n, err := s.ladder.CountDocuments(ctx, bson.M{
			"platform": platform, "queueType": queueType, "tier": tier,
			"rank": bson.M{"$in": higherRanks},
		})
		if err != nil {
			return 0, 0, err
		}
		better += n
	}
	n, err := s.ladder.CountDocuments(ctx, bson.M{
		"platform": platform, "queueType": queueType, "tier": tier, "rank": rank,
		"leaguePoints": bson.M{"$gt": lp},
	})
	if err != nil {
		return 0, 0, err
	}
	better += n

	total, err := s.ladder.CountDocuments(ctx, base)
	if err != nil {
		return 0, 0, err
	}
	return better + 1, total, nil
}

// PlayersByPUUIDs returns known player identities (name resolution for the
// leaderboard — ladder rows only carry puuids).
func (s *Store) PlayersByPUUIDs(ctx context.Context, puuids []string) (map[string]Player, error) {
	if len(puuids) == 0 {
		return map[string]Player{}, nil
	}
	cur, err := s.players.Find(ctx, bson.M{"_id": bson.M{"$in": puuids}},
		options.Find().SetProjection(bson.M{"gameName": 1, "tagLine": 1, "region": 1, "identityAt": 1}))
	if err != nil {
		return nil, err
	}
	var rows []Player
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	out := make(map[string]Player, len(rows))
	for _, p := range rows {
		out[p.PUUID] = p
	}
	return out, nil
}

// TopLadder returns the highest-LP rows for a platform+queue (leaderboard).
func (s *Store) TopLadder(ctx context.Context, platform, queueType string, limit int64) ([]LadderEntry, error) {
	tierOrder := []string{"CHALLENGER", "GRANDMASTER", "MASTER"}
	var out []LadderEntry
	for _, tier := range tierOrder {
		if int64(len(out)) >= limit {
			break
		}
		cur, err := s.ladder.Find(ctx,
			bson.M{"platform": platform, "queueType": queueType, "tier": tier},
			options.Find().
				SetSort(bson.D{{Key: "leaguePoints", Value: -1}}).
				SetLimit(limit-int64(len(out))))
		if err != nil {
			return nil, err
		}
		var rows []LadderEntry
		if err := cur.All(ctx, &rows); err != nil {
			return nil, err
		}
		out = append(out, rows...)
	}
	return out, nil
}

// --- matches ---

// UpsertMatch stores a raw Match-V5 payload, extracting index fields from it.
// Insert-only semantics: match payloads are immutable, and re-inserting must
// not reset the `agg` flag (that would double-count champion aggregates).
func (s *Store) UpsertMatch(ctx context.Context, regional string, raw json.RawMessage) error {
	var meta struct {
		Metadata struct {
			MatchID      string   `json:"matchId"`
			Participants []string `json:"participants"`
		} `json:"metadata"`
		Info struct {
			GameEndTimestamp int64 `json:"gameEndTimestamp"`
		} `json:"info"`
	}
	if err := json.Unmarshal(raw, &meta); err != nil {
		return err
	}

	var data bson.Raw
	if err := bson.UnmarshalExtJSON(raw, false, &data); err != nil {
		return err
	}

	// Derived metrics are computed exactly once, here; a compute failure must
	// not lose the raw match (readers can fall back to on-the-fly computation).
	derived, err := enrich.FromJSON(raw)
	if err != nil {
		derived = nil
	}

	doc := MatchDoc{
		MatchID:      meta.Metadata.MatchID,
		Region:       regional,
		Participants: meta.Metadata.Participants,
		GameEndTs:    meta.Info.GameEndTimestamp,
		Data:         data,
		FetchedAt:    time.Now(),
		Agg:          false,
		Derived:      derived,
	}
	_, err = s.matches.UpdateByID(ctx, doc.MatchID,
		bson.M{"$setOnInsert": doc}, options.Update().SetUpsert(true))
	return err
}

// UnaggregatedMatches returns a batch of matches not yet folded into champion
// aggregates (uses the partial agg:false index — cheap on a huge collection).
func (s *Store) UnaggregatedMatches(ctx context.Context, limit int64) ([]MatchDoc, error) {
	cur, err := s.matches.Find(ctx, bson.M{"agg": false}, options.Find().SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// MarkAggregated flags matches as folded into champion aggregates.
func (s *Store) MarkAggregated(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.matches.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": matchIDs}},
		bson.M{"$set": bson.M{"agg": true}})
	return err
}

// UnplayerAggregatedMatches returns a batch not yet folded into per-player
// career aggregates (partial pagg:false index; works on compacted docs too —
// they keep every stat field plus the embedded derived block).
func (s *Store) UnplayerAggregatedMatches(ctx context.Context, limit int64) ([]MatchDoc, error) {
	cur, err := s.matches.Find(ctx, bson.M{"pagg": false}, options.Find().SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// MarkPlayerAggregated flags matches as folded into player aggregates.
func (s *Store) MarkPlayerAggregated(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.matches.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": matchIDs}},
		bson.M{"$set": bson.M{"pagg": true}})
	return err
}

// --- timeline ingest/aggregation flags ---

// TimelineCandidate is a match awaiting a timeline fetch job.
type TimelineCandidate struct {
	MatchID string `bson:"_id"`
	Region  string `bson:"region"`
}

// MatchesNeedingTimeline returns recent ranked matches whose timeline hasn't
// been queued yet (tlq:false partial index; newest first so the current patch
// fills up before old games).
func (s *Store) MatchesNeedingTimeline(ctx context.Context, sinceMs int64, limit int64) ([]TimelineCandidate, error) {
	cur, err := s.matches.Find(ctx,
		bson.M{
			"tlq":               false,
			"gameEndTs":         bson.M{"$gt": sinceMs},
			"data.info.queueId": bson.M{"$in": bson.A{420, 440}},
		},
		options.Find().
			SetSort(bson.D{{Key: "gameEndTs", Value: -1}}).
			SetLimit(limit).
			SetProjection(bson.M{"_id": 1, "region": 1}))
	if err != nil {
		return nil, err
	}
	var out []TimelineCandidate
	if err := cur.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// MarkTimelineQueued flags matches whose timeline job has been enqueued.
func (s *Store) MarkTimelineQueued(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.matches.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": matchIDs}},
		bson.M{"$set": bson.M{"tlq": true}})
	return err
}

// TimelineDoc is a raw timeline payload awaiting aggregation.
type TimelineDoc struct {
	MatchID string   `bson:"_id"`
	Region  string   `bson:"region"`
	Data    bson.Raw `bson:"data"`
}

// UnprocessedTimelines returns a batch of timelines not yet folded into
// champion aggregates (tagg:false partial index).
func (s *Store) UnprocessedTimelines(ctx context.Context, limit int64) ([]TimelineDoc, error) {
	cur, err := s.timelines.Find(ctx, bson.M{"tagg": false}, options.Find().SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var docs []TimelineDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// MarkTimelineAggregated flags timeline docs as processed.
func (s *Store) MarkTimelineAggregated(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.timelines.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": matchIDs}},
		bson.M{"$set": bson.M{"tagg": true}})
	return err
}

// DeleteTimelines removes raw timeline payloads (fold-and-delete: ham
// timeline ~400KB — katlandıktan sonra diskte tutmak maliyetin 10 katı;
// 2026-07-09'da dev Docker diskini doldurup Mongo'yu düşürdü. Maç detayı
// altın grafiği gerekirse timeline'ı on-demand yeniden fetch'ler).
func (s *Store) DeleteTimelines(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.timelines.DeleteMany(ctx, bson.M{"_id": bson.M{"$in": matchIDs}})
	return err
}

// ClaimDnaBench atomically claims a match for the DNA benchmark counters
// (dna.* on champion_stats). Fold ile tek seferlik backfill aynı maçı
// yarışabilir — claim kazanan taraf sayaçları işler, kaybeden atlar.
func (s *Store) ClaimDnaBench(ctx context.Context, matchID string) (bool, error) {
	res, err := s.matches.UpdateOne(ctx,
		bson.M{"_id": matchID, "dnab": bson.M{"$ne": true}},
		bson.M{"$set": bson.M{"dnab": true}})
	if err != nil {
		return false, err
	}
	return res.ModifiedCount == 1, nil
}

// EnsureDnaBackfillIndex: backfill taramasının geçici kısmi indeksi — yalnız
// tla:true dokümanları kapsar; sorgu _id sırasıyla YALNIZ katlanmış maçları
// okur (indekssiz hali tam koleksiyon taramasıydı — tl_candidates dersi).
// Anahtar {tla,_id}: tla eşitliği sabit olduğundan ikinci alan _id sırasını
// verir (SORT_MERGE yok). _id TEK BAŞINA anahtar OLAMAZ — Mongo _id indeks
// spec'inde partialFilterExpression'ı reddeder (InvalidIndexSpecificationOption).
// Backfill bitince DropDnaBackfillIndex ile kaldırılır.
func (s *Store) EnsureDnaBackfillIndex(ctx context.Context) error {
	_, err := s.matches.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "tla", Value: 1}, {Key: "_id", Value: 1}},
		Options: options.Index().
			SetName("dna_backfill_scan").
			SetPartialFilterExpression(bson.M{"tla": true}),
	})
	return err
}

func (s *Store) DropDnaBackfillIndex(ctx context.Context) error {
	_, err := s.matches.Indexes().DropOne(ctx, "dna_backfill_scan")
	if err != nil && strings.Contains(err.Error(), "IndexNotFound") {
		return nil
	}
	return err
}

// DnaBackfillBatch pages through already-folded (tla:true) matches that have
// not yet contributed to the DNA benchmark counters. _id sayfalaması: cursor
// aynı dokümanı iki kez göstermez, arka plan tek seferlik tarama için yeter.
func (s *Store) DnaBackfillBatch(ctx context.Context, afterID string, limit int64) ([]MatchDoc, error) {
	filter := bson.M{"tla": true, "dnab": bson.M{"$ne": true}}
	if afterID != "" {
		filter["_id"] = bson.M{"$gt": afterID}
	}
	cur, err := s.matches.Find(ctx, filter, options.Find().
		SetSort(bson.D{{Key: "_id", Value: 1}}).SetLimit(limit).
		SetHint("dna_backfill_scan")) // kısmi indeks: yalnız tla:true okunur
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// MatchesAfterID walks the whole match collection in _id order. Kullanan:
// player_matchups rol kırılımlı yeniden kurma işi — bayrak alanı EKLEMEZ
// (1.5M dokümana yeni alan yazmak diskte ve indekste bedava değil), ilerlemeyi
// çağıran taraf agg_meta'daki imleçte tutar. _id indeksi zaten var.
func (s *Store) MatchesAfterID(ctx context.Context, afterID string, limit int64) ([]MatchDoc, error) {
	filter := bson.M{}
	if afterID != "" {
		filter["_id"] = bson.M{"$gt": afterID}
	}
	cur, err := s.matches.Find(ctx, filter, options.Find().
		SetSort(bson.D{{Key: "_id", Value: 1}}).SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// MarkTimelineFolded stamps the MATCH docs (persistent) so a timeline that
// expires and gets refetched is never folded twice.
func (s *Store) MarkTimelineFolded(ctx context.Context, matchIDs []string) error {
	if len(matchIDs) == 0 {
		return nil
	}
	_, err := s.matches.UpdateMany(ctx,
		bson.M{"_id": bson.M{"$in": matchIDs}},
		bson.M{"$set": bson.M{"tla": true}})
	return err
}

// BulkSetDerivedTl embeds per-participant timeline derivatives into match
// docs (katla-ve-sil'den ÖNCE: ham timeline uçar, kompakt blok maçla yaşar).
func (s *Store) BulkSetDerivedTl(ctx context.Context, embeds map[string]bson.M) error {
	if len(embeds) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, 0, len(embeds))
	for matchID, v := range embeds {
		models = append(models, mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": matchID}).
			SetUpdate(bson.M{"$set": bson.M{"derivedTl": v}}))
	}
	_, err := s.matches.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

// CountTimelines returns the approximate number of stored raw timelines.
// Katla-ve-sil düzeninde koleksiyon = katlanmayı bekleyen stok; backfill'in
// geri-basınç eşiği bu sayıya bakar. EstimatedDocumentCount metadata okur —
// tarama yok, her backfill turunda çağrılabilir.
func (s *Store) CountTimelines(ctx context.Context) (int64, error) {
	return s.timelines.EstimatedDocumentCount(ctx)
}

// HasTimeline reports whether a timeline is already stored (skip refetching).
func (s *Store) HasTimeline(ctx context.Context, matchID string) (bool, error) {
	n, err := s.timelines.CountDocuments(ctx, bson.M{"_id": matchID}, options.Count().SetLimit(1))
	return n > 0, err
}

// MatchesByIDs loads several matches at once (timeline aggregation joins the
// timeline batch back to its matches for bucketing).
func (s *Store) MatchesByIDs(ctx context.Context, matchIDs []string) (map[string]MatchDoc, error) {
	if len(matchIDs) == 0 {
		return map[string]MatchDoc{}, nil
	}
	cur, err := s.matches.Find(ctx, bson.M{"_id": bson.M{"$in": matchIDs}})
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	out := make(map[string]MatchDoc, len(docs))
	for _, d := range docs {
		out[d.MatchID] = d
	}
	return out, nil
}

// CompactableMatches returns matches eligible for payload compaction:
// aggregates consumed them (agg:true), they ended before the retention cutoff,
// and they still carry the full raw payload. Uses the compact:false partial index.
func (s *Store) CompactableMatches(ctx context.Context, endedBefore time.Time, limit int64) ([]MatchDoc, error) {
	cur, err := s.matches.Find(ctx, bson.M{
		"compact": false, "agg": true,
		"gameEndTs": bson.M{"$lt": endedBefore.UnixMilli()},
	}, options.Find().
		SetLimit(limit).
		SetProjection(bson.M{"data": 1, "derived": 1}))
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}

// CompactedUpdate carries one match's compaction result. Nil Data means the
// payload stays untouched (corrupt doc — only the flag is set so the loop
// stops retrying it); nil Derived preserves the doc's existing block.
type CompactedUpdate struct {
	MatchID string
	Data    bson.Raw
	Derived map[string]enrich.Derived
}

// ApplyCompaction writes pruned payloads and flips the compact flag in bulk.
func (s *Store) ApplyCompaction(ctx context.Context, ups []CompactedUpdate) error {
	if len(ups) == 0 {
		return nil
	}
	models := make([]mongo.WriteModel, len(ups))
	for i, u := range ups {
		set := bson.M{"compact": true}
		if u.Data != nil {
			set["data"] = u.Data
		}
		if u.Derived != nil {
			set["derived"] = u.Derived
		}
		models[i] = mongo.NewUpdateOneModel().
			SetFilter(bson.M{"_id": u.MatchID}).
			SetUpdate(bson.M{"$set": set})
	}
	_, err := s.matches.BulkWrite(ctx, models, options.BulkWrite().SetOrdered(false))
	return err
}

// TiersByPUUIDs maps players to their current solo-queue ladder tier (players
// outside the crawled ladder are simply absent from the result).
func (s *Store) TiersByPUUIDs(ctx context.Context, puuids []string) (map[string]string, error) {
	cur, err := s.ladder.Find(ctx,
		bson.M{"puuid": bson.M{"$in": puuids}, "queueType": "RANKED_SOLO_5x5"},
		options.Find().SetProjection(bson.M{"puuid": 1, "tier": 1}))
	if err != nil {
		return nil, err
	}
	var rows []struct {
		PUUID string `bson:"puuid"`
		Tier  string `bson:"tier"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	out := make(map[string]string, len(rows))
	for _, r := range rows {
		out[r.PUUID] = r.Tier
	}
	return out, nil
}

// --- timelines (raw Match-V5 timeline payloads, fetched on demand) ---

// UpsertTimeline stores a raw timeline payload verbatim. tagg:false timeline
// agregatörünü tetikler; maç tarafındaki tla işareti çift katlamayı önler.
func (s *Store) UpsertTimeline(ctx context.Context, regional, matchID string, raw json.RawMessage) error {
	var data bson.Raw
	if err := bson.UnmarshalExtJSON(raw, false, &data); err != nil {
		return err
	}
	_, err := s.timelines.ReplaceOne(ctx,
		bson.M{"_id": matchID},
		bson.M{"_id": matchID, "region": regional, "data": data, "fetchedAt": time.Now(), "tagg": false},
		options.Replace().SetUpsert(true))
	return err
}

// TimelineByID returns a stored timeline's raw payload as JSON, or ErrNotFound.
func (s *Store) TimelineByID(ctx context.Context, matchID string) (json.RawMessage, error) {
	var doc struct {
		Data bson.Raw `bson:"data"`
	}
	err := s.timelines.FindOne(ctx, bson.M{"_id": matchID}).Decode(&doc)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	out, err := bson.MarshalExtJSON(doc.Data, false, false)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// HasMatch reports whether a match is already stored (skip refetching).
func (s *Store) HasMatch(ctx context.Context, matchID string) (bool, error) {
	n, err := s.matches.CountDocuments(ctx, bson.M{"_id": matchID}, options.Count().SetLimit(1))
	return n > 0, err
}

// MatchesPage returns a page of stored matches (newest first) plus a hasNext
// flag, optionally filtered by queue id.
func (s *Store) MatchesPage(ctx context.Context, puuid string, queueID *int, skip, top int64) ([]MatchDoc, bool, error) {
	filter := bson.M{"participants": puuid}
	if queueID != nil {
		filter["data.info.queueId"] = *queueID
	}
	cur, err := s.matches.Find(ctx, filter,
		options.Find().
			SetSort(bson.D{{Key: "gameEndTs", Value: -1}}).
			SetSkip(skip).
			SetLimit(top+1)) // one extra row answers hasNext without a count query
	if err != nil {
		return nil, false, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, false, err
	}
	hasNext := int64(len(docs)) > top
	if hasNext {
		docs = docs[:top]
	}
	return docs, hasNext, nil
}

// --- per-match LP attribution ---

// QueueTypeForQueueID maps Match-V5 ranked queue ids to League-V4 queue types.
func QueueTypeForQueueID(queueID int) string {
	switch queueID {
	case 420:
		return "RANKED_SOLO_5x5"
	case 440:
		return "RANKED_FLEX_SR"
	}
	return ""
}

var tierOrder = map[string]int{
	"IRON": 0, "BRONZE": 1, "SILVER": 2, "GOLD": 3, "PLATINUM": 4,
	"EMERALD": 5, "DIAMOND": 6, "MASTER": 7, "GRANDMASTER": 8, "CHALLENGER": 9,
}
var rankOrder = map[string]int{"IV": 0, "III": 1, "II": 2, "I": 3}

// computeLpChange decides whether a match's LP effect is attributable from the
// two snapshots surrounding it, and builds the result. Attribution is exact:
// the snapshots' win/loss totals must differ by exactly one game — otherwise
// several matches share the window and the diff cannot be split (nil returned).
func computeLpChange(before, after LpSnapshot) *LpChange {
	gamesBetween := (after.Wins + after.Losses) - (before.Wins + before.Losses)
	if gamesBetween != 1 {
		return nil
	}
	lc := &LpChange{
		BeforeTier: before.Tier, BeforeRank: before.Rank, BeforeLp: before.LeaguePoints,
		AfterTier: after.Tier, AfterRank: after.Rank, AfterLp: after.LeaguePoints,
	}
	if before.Tier == after.Tier && before.Rank == after.Rank {
		d := after.LeaguePoints - before.LeaguePoints
		lc.Diff = &d
		return lc
	}
	bv := tierOrder[before.Tier]*10 + rankOrder[before.Rank]
	av := tierOrder[after.Tier]*10 + rankOrder[after.Rank]
	lc.Promoted = av > bv
	lc.Demoted = av < bv
	return lc
}

// ResolveMatchLp returns a match's LP change for one player, resolving it from
// lp_snapshots on first read and embedding the result into the match doc so it
// is never recomputed. Returns (nil, nil) when not (yet) resolvable:
//   - embedded result says ambiguous → permanent nil
//   - no snapshot after the match yet → nil now, retried on a later read
//   - no snapshot before, or ≠1 game between snapshots → ambiguous is embedded
//     so future reads short-circuit
func (s *Store) ResolveMatchLp(ctx context.Context, doc *MatchDoc, puuid string, queueID int) (*LpChange, error) {
	if lc, ok := doc.Lp[puuid]; ok {
		if lc.Ambiguous {
			return nil, nil
		}
		return &lc, nil
	}
	queueType := QueueTypeForQueueID(queueID)
	if queueType == "" {
		return nil, nil
	}

	end := time.UnixMilli(doc.GameEndTs)
	var before, after LpSnapshot
	errA := s.lpsnaps.FindOne(ctx,
		bson.M{"puuid": puuid, "queueType": queueType, "ts": bson.M{"$gt": end}},
		options.FindOne().SetSort(bson.D{{Key: "ts", Value: 1}}),
	).Decode(&after)
	if errors.Is(errA, mongo.ErrNoDocuments) {
		return nil, nil // oyuncu maçtan beri gözlenmedi; sonraki okumada tekrar dene
	}
	if errA != nil {
		return nil, errA
	}
	errB := s.lpsnaps.FindOne(ctx,
		bson.M{"puuid": puuid, "queueType": queueType, "ts": bson.M{"$lte": end}},
		options.FindOne().SetSort(bson.D{{Key: "ts", Value: -1}}),
	).Decode(&before)
	if errors.Is(errB, mongo.ErrNoDocuments) {
		// Maç, takibimizden eski: bir "öncesi" asla oluşmayacak.
		return nil, s.setMatchLp(ctx, doc.MatchID, puuid, LpChange{Ambiguous: true})
	}
	if errB != nil {
		return nil, errB
	}

	lc := computeLpChange(before, after)
	if lc == nil {
		return nil, s.setMatchLp(ctx, doc.MatchID, puuid, LpChange{Ambiguous: true})
	}
	if err := s.setMatchLp(ctx, doc.MatchID, puuid, *lc); err != nil {
		return nil, err
	}
	return lc, nil
}

func (s *Store) setMatchLp(ctx context.Context, matchID, puuid string, lc LpChange) error {
	_, err := s.matches.UpdateByID(ctx, matchID, bson.M{"$set": bson.M{"lp." + puuid: lc}})
	return err
}

// MatchByID loads one stored match.
func (s *Store) MatchByID(ctx context.Context, matchID string) (*MatchDoc, error) {
	var doc MatchDoc
	err := s.matches.FindOne(ctx, bson.M{"_id": matchID}).Decode(&doc)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &doc, nil
}

// ResolveMatchRanks returns each participant's rank around match time,
// resolving once from the snapshot series and embedding into the match doc.
// Preference order per player: latest snapshot ≤ match end (rank AT match),
// else earliest snapshot after it, else the current ladder row. Players with
// no signal are simply absent (frontend falls back to summoner level).
func (s *Store) ResolveMatchRanks(ctx context.Context, doc *MatchDoc, queueID int) (map[string]RankAt, error) {
	if doc.Ranks != nil {
		return doc.Ranks, nil
	}
	queueType := QueueTypeForQueueID(queueID)
	if queueType == "" {
		return nil, nil // derecesiz kuyruk: rank gösterilmez
	}

	end := time.UnixMilli(doc.GameEndTs)
	ranks := make(map[string]RankAt, len(doc.Participants))
	var missing []string
	for _, puuid := range doc.Participants {
		var snap LpSnapshot
		err := s.lpsnaps.FindOne(ctx,
			bson.M{"puuid": puuid, "queueType": queueType, "ts": bson.M{"$lte": end}},
			options.FindOne().SetSort(bson.D{{Key: "ts", Value: -1}}),
		).Decode(&snap)
		if errors.Is(err, mongo.ErrNoDocuments) {
			err = s.lpsnaps.FindOne(ctx,
				bson.M{"puuid": puuid, "queueType": queueType, "ts": bson.M{"$gt": end}},
				options.FindOne().SetSort(bson.D{{Key: "ts", Value: 1}}),
			).Decode(&snap)
		}
		if err == nil {
			ranks[puuid] = RankAt{Tier: snap.Tier, Rank: snap.Rank, Lp: snap.LeaguePoints}
			continue
		}
		if !errors.Is(err, mongo.ErrNoDocuments) {
			return nil, err
		}
		missing = append(missing, puuid)
	}
	// Snapshot'sız oyuncular için ladder'daki güncel satır (tek $in sorgusu).
	if len(missing) > 0 {
		cur, err := s.ladder.Find(ctx,
			bson.M{"puuid": bson.M{"$in": missing}, "queueType": queueType},
			options.Find().SetProjection(bson.M{"puuid": 1, "tier": 1, "rank": 1, "leaguePoints": 1}))
		if err != nil {
			return nil, err
		}
		var rows []LadderEntry
		if err := cur.All(ctx, &rows); err != nil {
			return nil, err
		}
		for _, r := range rows {
			ranks[r.PUUID] = RankAt{Tier: r.Tier, Rank: r.Rank, Lp: r.LeaguePoints}
		}
	}

	_, err := s.matches.UpdateByID(ctx, doc.MatchID, bson.M{"$set": bson.M{"ranks": ranks}})
	if err != nil {
		return nil, err
	}
	doc.Ranks = ranks
	return ranks, nil
}

// ActivityDay aggregates one calendar day of a player's games (UTC buckets).
type ActivityDay struct {
	Date        string `bson:"_id" json:"date"` // YYYY-MM-DD
	Games       int    `bson:"games" json:"games"`
	Wins        int    `bson:"wins" json:"wins"`
	DurationSec int64  `bson:"dur" json:"durationSec"`
}

// PlayerActivity returns per-day game counts / wins / time played for the
// activity heatmap, aggregated in Mongo (all queues).
func (s *Store) PlayerActivity(ctx context.Context, puuid string, days int) ([]ActivityDay, error) {
	cutoff := time.Now().AddDate(0, 0, -days).UnixMilli()
	subject := bson.M{"$arrayElemAt": bson.A{bson.M{"$filter": bson.M{
		"input": "$data.info.participants",
		"cond":  bson.M{"$eq": bson.A{"$$this.puuid", puuid}},
	}}, 0}}
	cur, err := s.matches.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"participants": puuid, "gameEndTs": bson.M{"$gte": cutoff}}}},
		{{Key: "$project", Value: bson.M{
			"day": bson.M{"$dateToString": bson.M{
				"format": "%Y-%m-%d",
				"date":   bson.M{"$toDate": "$gameEndTs"},
			}},
			"dur": "$data.info.gameDuration",
			"win": bson.M{"$let": bson.M{"vars": bson.M{"me": subject}, "in": "$$me.win"}},
		}}},
		{{Key: "$group", Value: bson.M{
			"_id":   "$day",
			"games": bson.M{"$sum": 1},
			"wins":  bson.M{"$sum": bson.M{"$cond": bson.A{"$win", 1, 0}}},
			"dur":   bson.M{"$sum": "$dur"},
		}}},
		{{Key: "$sort", Value: bson.M{"_id": 1}}},
	})
	if err != nil {
		return nil, err
	}
	var out []ActivityDay
	if err := cur.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// MatchesByPUUID returns stored matches for a player, newest first.
func (s *Store) MatchesByPUUID(ctx context.Context, puuid string, limit int64) ([]MatchDoc, error) {
	cur, err := s.matches.Find(ctx,
		bson.M{"participants": puuid},
		options.Find().SetSort(bson.D{{Key: "gameEndTs", Value: -1}}).SetLimit(limit))
	if err != nil {
		return nil, err
	}
	var docs []MatchDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	return docs, nil
}
