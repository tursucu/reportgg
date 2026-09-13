package graph

// This file will not be regenerated automatically.
//
// It serves as dependency injection for your app, add any dependencies you require
// here.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/tursucu/reportgg/backend/graph/model"
	"github.com/tursucu/reportgg/backend/internal/ads"
	"github.com/tursucu/reportgg/backend/internal/aggregate"
	"github.com/tursucu/reportgg/backend/internal/analytics"
	"github.com/tursucu/reportgg/backend/internal/auth"
	"github.com/tursucu/reportgg/backend/internal/blog"
	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/insight"
	"github.com/tursucu/reportgg/backend/internal/riot"
	"github.com/tursucu/reportgg/backend/internal/service"
	"github.com/tursucu/reportgg/backend/internal/storage"
	"github.com/tursucu/reportgg/backend/internal/sysmon"
	"go.mongodb.org/mongo-driver/bson"
)

type Resolver struct {
	Svc        *service.Service
	An         *analytics.Analytics
	Ads        *ads.Service
	Blog       *blog.Service
	Errs       *errlog.Logger
	Agg        *aggregate.Service
	Sys        *sysmon.Guard // disk/RAM göstergesi + ingest bekçisi durumu
	Auth       *auth.Service // üyelik: Google OAuth + e-posta/şifre + hesap sahiplenme
	AdminToken string        // boşsa admin API tamamen kapalı

	memo sync.Map // championStats/championDetail yanıt cache'i (kısa TTL)
}

type memoEntry struct {
	val        any
	exp        time.Time
	refreshing *atomic.Bool
}

// memoized serves hot analytics queries from a short-lived in-memory cache so
// a traffic spike doesn't multiply identical Mongo aggregations.
//
// STALE-WHILE-REVALIDATE (2026-07-18 canlı olayı): TTL dolduğunda istek
// SOĞUK hesaplamayı beklemez — bayat değer ANINDA döner, tazeleme tek bir
// arka plan goroutine'inde koşar. CX23'te Mongo agregasyon backlog'u eritirken
// (%150+ CPU patlamaları) soğuk championStats 4-5sn sürebiliyor; kullanıcı
// bunu asla görmemeli. Yalnızca hayattaki İLK hesaplama bloklar (deploy
// sonrası ilk istek). Agregatlar 2dk'lık batch'lerle ilerlediğinden birkaç
// dakikalık bayatlık görünür tazelik kaybı değildir.
func (r *Resolver) memoized(key string, ttl time.Duration, fill func(ctx context.Context) (any, error)) (any, error) {
	if e, ok := r.memo.Load(key); ok {
		me := e.(memoEntry)
		if time.Now().Before(me.exp) {
			return me.val, nil
		}
		// Bayat: hemen dön, tazelemeyi (tek sefer) arka plana at.
		if me.refreshing.CompareAndSwap(false, true) {
			go func() {
				defer me.refreshing.Store(false)
				ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
				defer cancel()
				if v, err := fill(ctx); err == nil {
					r.memo.Store(key, memoEntry{val: v, exp: time.Now().Add(ttl), refreshing: me.refreshing})
				}
			}()
		}
		return me.val, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	v, err := fill(ctx)
	if err != nil {
		return nil, err
	}
	r.memo.Store(key, memoEntry{val: v, exp: time.Now().Add(ttl), refreshing: &atomic.Bool{}})
	return v, nil
}

// Warm pre-fills the memo for the default filter combos (champions/tiers
// sayfalarının ilk yükü: ALL ve EMERALD+ × GLOBAL) so even the first visitor
// after a deploy never waits on a cold aggregation. Key formatı
// schema.resolvers.go'daki ChampionStats wrapper'ıyla AYNI olmalı.
func (r *Resolver) Warm() {
	for _, tier := range []string{"ALL", "EMERALD+"} {
		tier := tier
		key := "stats|420|" + tier + "|||GLOBAL"
		_, _ = r.memoized(key, 5*time.Minute, func(ctx context.Context) (any, error) {
			return r.championStats(ctx, 420, tier, nil, nil, "GLOBAL")
		})
	}
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// --- admin auth (token HTTP middleware'den ctx'e taşınır) ---

type ctxKey int

const (
	adminTokenKey   ctxKey = 1
	adminChannelKey ctxKey = 2
)

// WithAdminToken stores the X-Admin-Token header value on the context.
func WithAdminToken(ctx context.Context, token string) context.Context {
	return context.WithValue(ctx, adminTokenKey, token)
}

// WithAdminChannel marks requests arriving over the dedicated admin server.
// Admin fields refuse to resolve without this mark, so they are unreachable
// from the public port even with a valid token.
func WithAdminChannel(ctx context.Context) context.Context {
	return context.WithValue(ctx, adminChannelKey, true)
}

// ErrUnauthorized is returned for admin fields without a valid token.
var ErrUnauthorized = errors.New("admin: geçersiz veya eksik X-Admin-Token")

func (r *Resolver) requireAdmin(ctx context.Context) error {
	if ok, _ := ctx.Value(adminChannelKey).(bool); !ok {
		return errors.New("admin: bu alan yalnızca admin portundan erişilebilir")
	}
	if r.AdminToken == "" {
		return errors.New("admin: ADMIN_TOKEN ayarlanmamış, admin API kapalı")
	}
	got, _ := ctx.Value(adminTokenKey).(string)
	if got != r.AdminToken {
		return ErrUnauthorized
	}
	return nil
}

// --- champion analytics helpers (schema.resolvers.go regenerate edilir; bunlar burada yaşar) ---
// DİKKAT: gqlgen generate, schema.resolvers.go içindeki resolver-dışı fonksiyonları
// düşürebiliyor — champion sorgularının gövdeleri de dahil TÜM yardımcılar bu dosyada kalmalı.

// normalizeRegion, API'ye gelen bölge argümanını iç platform id'sine çevirir
// ("euw"→"euw1"; agregat kovaları ve ladder platform id anahtarlı). GLOBAL ve
// bilinmeyen değerler aynen geçer; çıkışlar riot.Pretty() ile kısa koda döner.
func normalizeRegion(region string) string {
	if region == "" || region == "GLOBAL" {
		return region
	}
	if p := riot.Platform(region); p != "" {
		return p
	}
	return region
}

// Riot'un Match-V5 `championName` alanı ile Data Dragon'un şampiyon id'si TEK
// bir şampiyonda ayrışıyor: maç verisi "FiddleSticks", DDragon "Fiddlesticks"
// (16.15.1'de 173 şampiyonun tamamı karşılaştırıldı, tek fark bu). Agregat
// anahtarları maç verisinden geldiği için depoda Riot yazımı var; DDragon
// yazımı ise ikon/splash dosya adı ve sayfa URL'i demek — yanlış olan
// tarafta kırık görsel ve boş analiz sayfası çıkıyordu (kullanıcı bildirimi).
//
// Çözüm depoyu yeniden anahtarlamak DEĞİL (champion_stats _id'si bileşik bir
// dize; dört koleksiyonda _id yeniden yazımı gerekirdi): sınır katmanında
// çeviriyoruz — GELEN argüman DDragon→Riot, GİDEN ad Riot→DDragon. Böylece
// frontend hiçbir zaman tuhaf yazımı görmez, depo Riot'un verdiğiyle kalır.
var ddToRiotChampion = map[string]string{"fiddlesticks": "FiddleSticks"}
var riotToDdChampion = map[string]string{"FiddleSticks": "Fiddlesticks"}

// riotChampion maps an incoming (DDragon-spelled) champion argument to the
// spelling used in our aggregate keys.
func riotChampion(name string) string {
	if v, ok := ddToRiotChampion[strings.ToLower(name)]; ok {
		return v
	}
	return name
}

// ddChampion maps a stored champion name to its Data Dragon id (asset paths +
// canonical URLs).
func ddChampion(name string) string {
	if v, ok := riotToDdChampion[name]; ok {
		return v
	}
	return name
}

// resolvePatch defaults an empty patch argument to the newest aggregated one.
func (r *Resolver) resolvePatch(ctx context.Context, patch *string, queue int) (string, error) {
	if patch != nil && *patch != "" {
		return *patch, nil
	}
	return r.Agg.LatestPatch(ctx, queue)
}

// championStats is the memoized body of Query.championStats: one bucket
// (patch|queue|tier|region) scan converted into ranked champion rows.
func (r *Resolver) championStats(ctx context.Context, queue int, tier string, patch *string, role *string, region string) (*model.ChampionStatsPage, error) {
	region = normalizeRegion(region)
	p, err := r.resolvePatch(ctx, patch, queue)
	if err != nil {
		return nil, err
	}
	page := &model.ChampionStatsPage{Patch: p, Tier: tier, Items: []*model.ChampionStat{}}
	if p == "" {
		return page, nil // henüz agregat veri yok
	}
	if ts, err := r.Agg.LastAggregatedAt(ctx); err == nil && !ts.IsZero() {
		s := ts.UTC().Format(time.RFC3339)
		page.UpdatedAt = &s
	}
	total, err := r.Agg.TotalMatches(ctx, p, queue, tier, region)
	if err != nil {
		return nil, err
	}
	bans, err := r.Agg.BanCounts(ctx, p, queue, tier, region)
	if err != nil {
		return nil, err
	}
	rows, err := r.Agg.ChampionRows(ctx, p, queue, tier, region, "", deref(role))
	if err != nil {
		return nil, err
	}
	// "Weak against" kolonu: tüm şampiyonların en kötü eşleşmeleri tek taramada.
	counters, err := r.Agg.WorstMatchups(ctx, p, queue, 10, 3)
	if err != nil {
		return nil, err
	}
	page.TotalMatches = int(total)
	for _, row := range rows {
		st := toChampionStat(row, total, bans)
		for _, mu := range counters[row.Champ+"|"+row.Role] {
			st.Counters = append(st.Counters, toMatchupStat(mu))
		}
		page.Items = append(page.Items, st)
	}
	return page, nil
}

// fingerprint is the memoized body of Player.fingerprint: son 60 ranked solo
// maçtan Parmak İzi + LP Reçetesi (internal/insight — formüller orada yaşar).
func (r *Resolver) fingerprint(ctx context.Context, puuid string) (*model.Fingerprint, error) {
	queue := 420
	docs, _, err := r.Svc.MatchesPage(ctx, puuid, &queue, 0, 60)
	if err != nil {
		return nil, err
	}
	fp := insight.FromMatches(docs, puuid)
	if fp == nil {
		return nil, nil
	}
	out := &model.Fingerprint{
		Archetype: fp.Archetype,
		Games:     fp.Games,
		Axes:      make([]*model.FingerprintAxis, len(fp.Axes)),
		Recipes:   make([]*model.FingerprintRecipe, len(fp.Recipes)),
	}
	for i, a := range fp.Axes {
		out.Axes[i] = &model.FingerprintAxis{Key: a.Key, Value: a.Value}
	}
	for i, rec := range fp.Recipes {
		out.Recipes[i] = &model.FingerprintRecipe{
			Kind: rec.Kind, WrA: rec.WrA, WrB: rec.WrB, NA: rec.NA, NB: rec.NB, Extra: rec.Extra,
		}
	}
	if fp.Games > 0 {
		out.Benchmark = r.dnaBenchmark(ctx, puuid, fp.MainRole)
	}
	return out, nil
}

// dnaBenchmark: oyuncunun tier'ının ortalama DNA eksenleri (radar benchmark
// katmanı). Örneklem daralınca kademeli genişler: tier+rol → tier → global
// (etiketler dürüst döner). Sayaçlar champion_stats'ta patch'siz toplanır;
// tier|rol başına 1 saat memoize — tüm oyuncular paylaşır. Hata/yokluk =
// null (benchmark tali veri, profili düşürmez).
// Tier BİLİNMEYEN oyuncu (ladder'ımızda yok — derecesiz, taranmamış bölge ya
// da yeni hesap) yine de global ortalamayla kıyaslanır: "Global avg" etiketi
// dürüst, kıyassız radardan iyi.
func (r *Resolver) dnaBenchmark(ctx context.Context, puuid, mainRole string) *model.FingerprintBenchmark {
	const minBench = 100 // maç-katılımcı örneklemi — altında ortalama satmayız
	tier, _ := r.Agg.PlayerTier(ctx, puuid)
	try := func(t, role string) *model.FingerprintBenchmark {
		key := "dnabench|" + t + "|" + role
		v, err := r.memoized(key, time.Hour, func(ctx context.Context) (any, error) {
			sums, err := r.Agg.DnaBench(ctx, 420, t, role)
			if err != nil {
				return nil, err
			}
			if sums.N < minBench {
				return (*model.FingerprintBenchmark)(nil), nil
			}
			label := t
			if label == "" {
				label = "ALL"
			}
			b := &model.FingerprintBenchmark{Tier: label, Role: role, Games: sums.N}
			for _, a := range insight.AxesFromSums(sums) {
				b.Axes = append(b.Axes, &model.FingerprintAxis{Key: a.Key, Value: a.Value})
			}
			return b, nil
		})
		if err != nil {
			return nil
		}
		b, _ := v.(*model.FingerprintBenchmark)
		return b
	}
	if b := try(tier, mainRole); b != nil {
		return b
	}
	if b := try(tier, ""); b != nil {
		return b
	}
	return try("", "")
}

// matchupPairs is the memoized body of Query.matchupPairs: sitemap'in
// /champions/X/vs/Y URL envanteri. Patch başında güncel patch'in örneklemi
// henüz ince olur — envanter boşalmasın diye en yeni 3 patch'ten ilk dolu
// olanı kullanılır (sitemap URL'leri patch'siz, içerik zaten hep günceli okur).
func (r *Resolver) matchupPairs(ctx context.Context, queue, minGames, perChamp int) ([]*model.MatchupPair, error) {
	patches, err := r.Agg.Patches(ctx)
	if err != nil {
		return nil, err
	}
	if len(patches) > 3 {
		patches = patches[:3]
	}
	for _, p := range patches {
		rows, err := r.Agg.TopMatchupPairs(ctx, p, queue, int64(minGames), perChamp)
		if err != nil {
			return nil, err
		}
		if len(rows) == 0 {
			continue
		}
		out := make([]*model.MatchupPair, len(rows))
		for i, mu := range rows {
			out[i] = &model.MatchupPair{Champion: ddChampion(mu.Champion), Opponent: ddChampion(mu.Opponent), Games: int(mu.Games)}
		}
		return out, nil
	}
	return []*model.MatchupPair{}, nil
}

// championDetail is the memoized body of Query.championDetail: roles + builds
// for one champion. Matchups are stored globally (cardinality), so no region.
// role filters builds/runes/perks/spells/matchups/topPlayers; roles stays full.
func (r *Resolver) championDetail(ctx context.Context, champion string, queue int, tier string, patch *string, region string, role *string) (*model.ChampionDetail, error) {
	region = normalizeRegion(region)
	champion = riotChampion(champion)
	p, err := r.resolvePatch(ctx, patch, queue)
	if err != nil {
		return nil, err
	}
	rl := deref(role)
	detail := &model.ChampionDetail{
		Champion: ddChampion(champion), Patch: p, Tier: tier,
		Roles: []*model.ChampionStat{}, Items: []*model.ItemCount{},
		Runes: []*model.RuneCount{}, Spells: []*model.SpellPair{},
		Perks: []*model.PerkCount{}, Builds: []*model.BuildCount{},
		Matchups: []*model.MatchupStat{}, TopPlayers: []*model.ChampionPlayer{},
		SkillLevels: []*model.SkillLevelCount{}, MaxOrders: []*model.MaxOrderCount{},
		StarterItems: []*model.ItemCount{}, ItemTimings: []*model.ItemTiming{},
		BuildOrders: []*model.BuildCount{}, ItemSlots: []*model.SlotItemCount{},
		RunePages: []*model.RunePageCount{}, StatShards: []*model.ShardCount{},
	}
	if p == "" {
		return detail, nil
	}
	total, err := r.Agg.TotalMatches(ctx, p, queue, tier, region)
	if err != nil {
		return nil, err
	}
	detail.TotalMatches = int(total)
	bans, err := r.Agg.BanCounts(ctx, p, queue, tier, region)
	if err != nil {
		return nil, err
	}
	rows, err := r.Agg.ChampionRows(ctx, p, queue, tier, region, champion, "")
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		detail.Roles = append(detail.Roles, toChampionStat(row, total, bans))
		if rl == "" || row.Role == rl {
			detail.TimelineGames += int(row.Tlg)
		}
	}

	items, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "items", 20)
	if err != nil {
		return nil, err
	}
	for _, it := range items {
		detail.Items = append(detail.Items, &model.ItemCount{
			ItemID: atoiSafe(it.Key), Games: int(it.Games), Wins: int(it.Wins),
		})
	}
	runes, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "runes", 10)
	if err != nil {
		return nil, err
	}
	for _, rn := range runes {
		key, sub := splitPair(rn.Key)
		detail.Runes = append(detail.Runes, &model.RuneCount{
			Keystone: key, SubStyle: sub, Games: int(rn.Games), Wins: int(rn.Wins),
		})
	}
	spells, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "spells", 8)
	if err != nil {
		return nil, err
	}
	for _, sp := range spells {
		s1, s2 := splitPair(sp.Key)
		detail.Spells = append(detail.Spells, &model.SpellPair{
			Spell1: s1, Spell2: s2, Games: int(sp.Games), Wins: int(sp.Wins),
		})
	}
	perks, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "perks", 80)
	if err != nil {
		return nil, err
	}
	for _, pk := range perks {
		detail.Perks = append(detail.Perks, &model.PerkCount{
			Perk: atoiSafe(pk.Key), Games: int(pk.Games), Wins: int(pk.Wins),
		})
	}
	builds, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "builds", 12)
	if err != nil {
		return nil, err
	}
	for _, b := range builds {
		detail.Builds = append(detail.Builds, &model.BuildCount{
			Items: splitInts(b.Key), Games: int(b.Games), Wins: int(b.Wins),
		})
	}
	matchups, err := r.Agg.Matchups(ctx, p, queue, champion, rl, 10)
	if err != nil {
		return nil, err
	}
	for _, mu := range matchups {
		detail.Matchups = append(detail.Matchups, toMatchupStat(mu))
	}
	// Timeline türevleri (ability order matrisi + eşya zamanlamaları).
	skills, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "sk", 80)
	if err != nil {
		return nil, err
	}
	for _, sl := range skills {
		lvl, slot := splitPair(sl.Key)
		detail.SkillLevels = append(detail.SkillLevels, &model.SkillLevelCount{
			Level: lvl, Slot: slot, Games: int(sl.Games),
		})
	}
	maxos, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "maxo", 6)
	if err != nil {
		return nil, err
	}
	for _, mo := range maxos {
		detail.MaxOrders = append(detail.MaxOrders, &model.MaxOrderCount{
			Slots: splitInts(mo.Key), Games: int(mo.Games),
		})
	}
	starters, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "st", 8)
	if err != nil {
		return nil, err
	}
	for _, st := range starters {
		detail.StarterItems = append(detail.StarterItems, &model.ItemCount{
			ItemID: atoiSafe(st.Key), Games: int(st.Games),
		})
	}
	timings, err := r.Agg.KeyedTimings(ctx, p, queue, tier, region, champion, rl, 40)
	if err != nil {
		return nil, err
	}
	for _, tm := range timings {
		detail.ItemTimings = append(detail.ItemTimings, &model.ItemTiming{
			ItemID: atoiSafe(tm.Key), Count: int(tm.Count),
			AvgSec: float64(tm.SumSec) / float64(max64(1, tm.Count)),
		})
	}
	bos, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "bo", 12)
	if err != nil {
		return nil, err
	}
	for _, b := range bos {
		detail.BuildOrders = append(detail.BuildOrders, &model.BuildCount{
			Items: splitInts(b.Key), Games: int(b.Games), Wins: int(b.Wins),
		})
	}

	// Tam rün sayfaları + stat shard'ları (masaüstü aktarım sözleşmesi).
	pages, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "pages", 6)
	if err != nil {
		return nil, err
	}
	for _, pg := range pages {
		ids := splitInts(pg.Key) // style k p2 p3 p4 sub s1 s2
		if len(ids) != 8 {
			continue
		}
		detail.RunePages = append(detail.RunePages, &model.RunePageCount{
			PrimaryStyle: ids[0], Primary: ids[1:5],
			SubStyle: ids[5], Secondary: ids[6:8],
			Games: int(pg.Games), Wins: int(pg.Wins),
		})
	}
	shards, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, "shards", 6)
	if err != nil {
		return nil, err
	}
	for _, sh := range shards {
		ids := splitInts(sh.Key)
		if len(ids) != 3 {
			continue
		}
		detail.StatShards = append(detail.StatShards, &model.ShardCount{
			Offense: ids[0], Flex: ids[1], Defense: ids[2],
			Games: int(sh.Games), Wins: int(sh.Wins),
		})
	}

	// 4./5./6. eşya seçenekleri (timeline alım pozisyonundan).
	for slot, field := range map[int]string{4: "i4", 5: "i5", 6: "i6"} {
		rows, err := r.Agg.KeyedCounts(ctx, p, queue, tier, region, champion, rl, field, 6)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			detail.ItemSlots = append(detail.ItemSlots, &model.SlotItemCount{
				Slot: slot, ItemID: atoiSafe(row.Key), Games: int(row.Games), Wins: int(row.Wins),
			})
		}
	}

	players, err := r.Agg.TopChampionPlayers(ctx, champion, queue, rl, 5)
	if err != nil {
		return nil, err
	}
	for i := range players {
		detail.TopPlayers = append(detail.TopPlayers, toModelChampionPlayer(&players[i]))
	}
	return detail, nil
}

// playerChampionBuild is the memoized body of Query.playerChampionBuild.
func (r *Resolver) playerChampionBuild(ctx context.Context, puuid, champion string, queue int) (*model.PlayerChampionBuild, error) {
	champion = riotChampion(champion)
	pb, err := r.Agg.PlayerChampionBuild(ctx, puuid, champion, queue)
	if err != nil {
		return nil, err
	}
	out := &model.PlayerChampionBuild{
		Games: pb.Games, Wins: pb.Wins,
		Spell1: pb.Spell1, Spell2: pb.Spell2,
		Items: []*model.ItemCount{}, Starters: pb.Starters,
		SkillLevels: []*model.SkillLevelCount{},
	}
	for _, sk := range pb.Skills {
		lvl, slot := splitPair(sk.Key)
		out.SkillLevels = append(out.SkillLevels, &model.SkillLevelCount{Level: lvl, Slot: slot, Games: int(sk.Games)})
	}
	if out.Starters == nil {
		out.Starters = []int{}
	}
	if ids := splitInts(pb.PageKey); len(ids) == 8 {
		out.RunePage = &model.RunePageCount{
			PrimaryStyle: ids[0], Primary: ids[1:5],
			SubStyle: ids[5], Secondary: ids[6:8],
			Games: pb.Games, Wins: pb.Wins,
		}
	}
	if ids := splitInts(pb.ShardKey); len(ids) == 3 {
		out.Shards = &model.ShardCount{Offense: ids[0], Flex: ids[1], Defense: ids[2], Games: pb.Games, Wins: pb.Wins}
	}
	for _, it := range pb.Items {
		out.Items = append(out.Items, &model.ItemCount{ItemID: atoiSafe(it.Key), Games: int(it.Games), Wins: int(it.Wins)})
	}
	return out, nil
}

// toMatchupStat projects an aggregate matchup row into the GraphQL model.
func toMatchupStat(mu aggregate.MatchupRow) *model.MatchupStat {
	return &model.MatchupStat{
		Opponent: ddChampion(mu.Opponent), Role: mu.Role,
		Games: int(mu.Games), Wins: int(mu.Wins),
		Winrate: float64(mu.Wins) / float64(max64(1, mu.Games)) * 100,
	}
}

// toChampionStat converts an aggregate row into the GraphQL model, computing
// derived rates against the bucket's match count.
func toChampionStat(row aggregate.ChampionRow, totalMatches int64, bans map[string]int64) *model.ChampionStat {
	g := float64(row.Games)
	if g == 0 {
		g = 1
	}
	durMin := float64(row.DurSec) / 60
	if durMin == 0 {
		durMin = 1
	}
	winrate := float64(row.Wins) / g * 100
	pickrate, banrate := 0.0, 0.0
	if totalMatches > 0 {
		pickrate = float64(row.Games) / float64(totalMatches) * 100
		banrate = float64(bans[row.Champ]) / float64(totalMatches) * 100
	}
	kda := float64(row.K+row.A) / float64(max64(1, row.D))
	return &model.ChampionStat{
		Champion:     ddChampion(row.Champ),
		Counters:     []*model.MatchupStat{},
		Role:         row.Role,
		Games:        int(row.Games),
		Wins:         int(row.Wins),
		Winrate:      winrate,
		Pickrate:     pickrate,
		Banrate:      banrate,
		Kda:          kda,
		AvgKills:     float64(row.K) / g,
		AvgDeaths:    float64(row.D) / g,
		AvgAssists:   float64(row.A) / g,
		Cspm:         float64(row.CS) / durMin,
		GoldPerMin:   float64(row.Gold) / durMin,
		DamagePerMin: float64(row.Dmg) / durMin,
	}
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func atoiSafe(s string) int {
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0
		}
		n = n*10 + int(c-'0')
	}
	return n
}

func splitPair(key string) (int, int) {
	for i := 0; i < len(key); i++ {
		if key[i] == '_' {
			return atoiSafe(key[:i]), atoiSafe(key[i+1:])
		}
	}
	return atoiSafe(key), 0
}

// splitInts parses "a_b_c" style aggregate keys (builds/buildOrders/maxOrders).
func splitInts(key string) []int {
	out := make([]int, 0, 3)
	for _, part := range strings.Split(key, "_") {
		out = append(out, atoiSafe(part))
	}
	return out
}

// --- storage → GraphQL model converters ---

func toModelSummoner(p *storage.Player) *model.Summoner {
	entries := make([]*model.LeagueEntry, len(p.LeagueEntries))
	for i, e := range p.LeagueEntries {
		entries[i] = &model.LeagueEntry{
			QueueType:    e.QueueType,
			Tier:         e.Tier,
			Rank:         e.Rank,
			LeaguePoints: e.LeaguePoints,
			Wins:         e.Wins,
			Losses:       e.Losses,
		}
	}
	return &model.Summoner{
		Puuid:         p.PUUID,
		GameName:      p.GameName,
		TagLine:       p.TagLine,
		Region:        riot.Pretty(p.Region),
		ProfileIconID: p.ProfileIconID,
		SummonerLevel: p.SummonerLevel,
		UpdatedAt:     p.UpdatedAt.UTC().Format(time.RFC3339),
		LeagueEntries: entries,
	}
}

// championLeaderboard: bir şampiyonun en çok oynayan oyuncuları. Aynı
// aggregate yolu championDetail.topPlayers ile paylaşılır; burada limit
// yüksek ve sonuç kendi anahtarıyla memoize edilir (sayfa SSR'ında soğuk
// hesap kullanıcıyı bekletmesin).
func (r *Resolver) championLeaderboard(ctx context.Context, champion string, queue int, role string, limit int) ([]*model.ChampionPlayer, error) {
	champion = riotChampion(champion)
	if limit < 1 || limit > 200 {
		limit = 100
	}
	key := fmt.Sprintf("champlb|%s|%d|%s|%d", champion, queue, role, limit)
	v, err := r.memoized(key, 5*time.Minute, func(ctx context.Context) (any, error) {
		rows, err := r.Agg.TopChampionPlayers(ctx, champion, queue, role, limit)
		if err != nil {
			return nil, err
		}
		out := make([]*model.ChampionPlayer, 0, len(rows))
		for i := range rows {
			out = append(out, toModelChampionPlayer(&rows[i]))
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	rows, _ := v.([]*model.ChampionPlayer)
	return rows, nil
}

// toModelChampionPlayer: kariyer toplamlarını maç-başı ortalamaya çevirir
// (satırlar toplam tutar; UI ortalama gösterir — tek yerde bölünsün).
func toModelChampionPlayer(tp *aggregate.TopPlayerRow) *model.ChampionPlayer {
	games := float64(max64(1, tp.Games))
	cp := &model.ChampionPlayer{
		Puuid: tp.PUUID, GameName: tp.GameName, TagLine: tp.TagLine,
		Region: riot.Pretty(tp.Region), Games: int(tp.Games), Wins: int(tp.Wins),
		Winrate:    float64(tp.Wins) / games * 100,
		AvgKills:   float64(tp.Kills) / games,
		AvgDeaths:  float64(tp.Deaths) / games,
		AvgAssists: float64(tp.Assists) / games,
		Kda:        float64(tp.Kills+tp.Assists) / math.Max(1, float64(tp.Deaths)),
	}
	if tp.Tier != "" {
		t := tp.Tier
		cp.Tier = &t
	}
	return cp
}

// --- blog (panelden yönetilen editoryal içerik) ---
//
// Gövdeler resolver.go'da yaşar: gqlgen generate schema.resolvers.go'yu
// yeniden yazıyor (CLAUDE.md uyarısı), oradaki resolver'lar ince sarmalayıcı.

func toModelBlogPost(p *blog.Post) *model.BlogPost {
	strPtr := func(v string) *string {
		if v == "" {
			return nil
		}
		return &v
	}
	tags := p.Tags
	if tags == nil {
		tags = []string{}
	}
	blocks := p.BlocksJSON
	if blocks == "" {
		blocks = "[]"
	}
	return &model.BlogPost{
		Slug:        p.Slug,
		Title:       p.Title,
		Description: p.Description,
		Date:        p.Date,
		Updated:     strPtr(p.Updated),
		Tags:        tags,
		Minutes:     p.Minutes,
		Cover:       strPtr(p.Cover),
		Blocks:      blocks,
		Published:   p.Published,
		UpdatedAt:   p.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

// blogList backs Query.blogPosts (publishedOnly=true) ve Admin.blogPosts
// (publishedOnly=false).
func (r *Resolver) blogList(ctx context.Context, publishedOnly bool) ([]*model.BlogPost, error) {
	posts, err := r.Blog.List(ctx, publishedOnly)
	if err != nil {
		return nil, err
	}
	out := make([]*model.BlogPost, len(posts))
	for i := range posts {
		out[i] = toModelBlogPost(&posts[i])
	}
	return out, nil
}

func (r *Resolver) blogOne(ctx context.Context, slug string) (*model.BlogPost, error) {
	p, err := r.Blog.Get(ctx, blog.NormalizeSlug(slug), true)
	if err != nil || p == nil {
		return nil, err
	}
	return toModelBlogPost(p), nil
}

// blogUpsert validates the admin input and persists it. Blok JSON'u burada
// doğrulanır: bozuk JSON veritabanına girerse okuma yolu sessizce boş yazı
// gösterirdi — hata panelde görünsün.
func (r *Resolver) blogUpsert(ctx context.Context, in model.BlogPostInput) (*model.BlogPost, error) {
	p := blog.Post{
		Slug:        in.Slug,
		Title:       strings.TrimSpace(in.Title),
		Description: strings.TrimSpace(in.Description),
		Published:   in.Published,
		Tags:        in.Tags,
	}
	// Opsiyonel alanlar ATLANIRSA mevcut değer korunur. Kayıt tam belge $set
	// olduğundan, aksi halde "yalnız yayına al" gibi kısmi bir çağrı
	// minutes/tags/cover'ı sessizce sıfırlardı (ölçüldü: 2026-08-02).
	var prev *blog.Post
	if existing, err := r.Blog.Get(ctx, blog.NormalizeSlug(in.Slug), false); err == nil {
		prev = existing
	}
	if prev != nil {
		p.Date, p.Updated, p.Minutes, p.Cover = prev.Date, prev.Updated, prev.Minutes, prev.Cover
		p.BlocksJSON = prev.BlocksJSON
		if in.Tags == nil {
			p.Tags = prev.Tags
		}
	}
	if in.Date != nil {
		p.Date = *in.Date
	}
	if in.Updated != nil {
		p.Updated = *in.Updated
	}
	if in.Minutes != nil {
		p.Minutes = *in.Minutes
	}
	if in.Cover != nil {
		p.Cover = strings.TrimSpace(*in.Cover)
	}
	if in.Blocks != nil && strings.TrimSpace(*in.Blocks) != "" {
		var probe []map[string]any
		if err := json.Unmarshal([]byte(*in.Blocks), &probe); err != nil {
			return nil, fmt.Errorf("blocks geçerli bir JSON dizisi değil: %w", err)
		}
		p.BlocksJSON = *in.Blocks
	}
	saved, err := r.Blog.Upsert(ctx, p)
	if err != nil {
		return nil, err
	}
	return toModelBlogPost(saved), nil
}

func toModelAdSlot(s *ads.Slot) *model.AdSlot {
	fmtTime := func(t *time.Time) *string {
		if t == nil {
			return nil
		}
		v := t.UTC().Format(time.RFC3339)
		return &v
	}
	strPtr := func(v string) *string {
		if v == "" {
			return nil
		}
		return &v
	}
	return &model.AdSlot{
		Key:       s.Key,
		Name:      s.Name,
		Enabled:   s.Enabled,
		Kind:      s.Kind,
		ImageURL:  strPtr(s.ImageURL),
		LinkURL:   strPtr(s.LinkURL),
		HTML:      strPtr(s.HTML),
		StartsAt:  fmtTime(s.StartsAt),
		EndsAt:    fmtTime(s.EndsAt),
		UpdatedAt: s.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

// matchPayload mirrors the slice of Match-V5 we project into GraphQL.
type matchPayload struct {
	Metadata struct {
		MatchID string `bson:"matchId"`
	} `bson:"metadata"`
	Info struct {
		QueueID          int   `bson:"queueId"`
		GameDuration     int   `bson:"gameDuration"`
		GameEndTimestamp int64 `bson:"gameEndTimestamp"`
		Teams            []struct {
			TeamID     int  `bson:"teamId"`
			Win        bool `bson:"win"`
			Objectives struct {
				Champion struct {
					Kills int `bson:"kills"`
				} `bson:"champion"`
				Tower struct {
					Kills int `bson:"kills"`
				} `bson:"tower"`
				Inhibitor struct {
					Kills int `bson:"kills"`
				} `bson:"inhibitor"`
				Baron struct {
					Kills int `bson:"kills"`
				} `bson:"baron"`
				Dragon struct {
					Kills int `bson:"kills"`
				} `bson:"dragon"`
				RiftHerald struct {
					Kills int `bson:"kills"`
				} `bson:"riftHerald"`
			} `bson:"objectives"`
		} `bson:"teams"`
		Participants []struct {
			PUUID                       string `bson:"puuid"`
			RiotIDGameName              string `bson:"riotIdGameName"`
			RiotIDTagline               string `bson:"riotIdTagline"`
			ChampionName                string `bson:"championName"`
			ChampLevel                  int    `bson:"champLevel"`
			SummonerLevel               int    `bson:"summonerLevel"`
			TeamID                      int    `bson:"teamId"`
			TeamPosition                string `bson:"teamPosition"`
			Kills                       int    `bson:"kills"`
			Deaths                      int    `bson:"deaths"`
			Assists                     int    `bson:"assists"`
			TotalMinionsKilled          int    `bson:"totalMinionsKilled"`
			NeutralMinionsKilled        int    `bson:"neutralMinionsKilled"`
			GoldEarned                  int    `bson:"goldEarned"`
			TotalDamageDealtToChampions int    `bson:"totalDamageDealtToChampions"`
			TotalDamageTaken            int    `bson:"totalDamageTaken"`
			VisionScore                 int    `bson:"visionScore"`
			Summoner1ID                 int    `bson:"summoner1Id"`
			Summoner2ID                 int    `bson:"summoner2Id"`
			Perks                       struct {
				Styles []struct {
					Style      int `bson:"style"`
					Selections []struct {
						Perk int `bson:"perk"`
					} `bson:"selections"`
				} `bson:"styles"`
			} `bson:"perks"`
			Item0 int  `bson:"item0"`
			Item1 int  `bson:"item1"`
			Item2 int  `bson:"item2"`
			Item3 int  `bson:"item3"`
			Item4 int  `bson:"item4"`
			Item5 int  `bson:"item5"`
			Item6 int  `bson:"item6"`
			Win   bool `bson:"win"`
		} `bson:"participants"`
	} `bson:"info"`
}

// toModelMatch projects a stored match. subjectPuuid, when non-empty, fills
// Match.subject with that player's participant. Derived metrics come from the
// doc's ingestion-time block; docs from before enrichment fall back to an
// on-the-fly computation over the raw payload.
func toModelMatch(doc storage.MatchDoc, subjectPuuid string) (*model.Match, error) {
	var p matchPayload
	if err := bson.Unmarshal(doc.Data, &p); err != nil {
		return nil, err
	}

	durMin := math.Max(1, float64(p.Info.GameDuration)/60)

	derived := doc.Derived
	if derived == nil {
		if d, err := enrich.FromBSON(doc.Data); err == nil {
			derived = d
		}
	}

	parts := make([]*model.Participant, len(p.Info.Participants))
	var subject *model.Participant
	for i, pp := range p.Info.Participants {
		cs := pp.TotalMinionsKilled + pp.NeutralMinionsKilled

		cspm := math.Round(float64(cs)/durMin*10) / 10
		var kp, csDiff10, mvpScore *float64
		if d, ok := derived[pp.PUUID]; ok {
			cspm = d.Cspm
			kp = d.Kp
			csDiff10 = d.CsDiff10
			mvp := d.MvpScore
			mvpScore = &mvp
		}

		keystone, subStyle := 0, 0
		if len(pp.Perks.Styles) > 0 && len(pp.Perks.Styles[0].Selections) > 0 {
			keystone = pp.Perks.Styles[0].Selections[0].Perk
		}
		if len(pp.Perks.Styles) > 1 {
			subStyle = pp.Perks.Styles[1].Style
		}

		parts[i] = &model.Participant{
			Puuid:             pp.PUUID,
			GameName:          pp.RiotIDGameName,
			TagLine:           pp.RiotIDTagline,
			ChampionName:      ddChampion(pp.ChampionName),
			ChampLevel:        pp.ChampLevel,
			SummonerLevel:     pp.SummonerLevel,
			TeamID:            pp.TeamID,
			TeamPosition:      pp.TeamPosition,
			Kills:             pp.Kills,
			Deaths:            pp.Deaths,
			Assists:           pp.Assists,
			Cs:                cs,
			GoldEarned:        pp.GoldEarned,
			DamageToChampions: pp.TotalDamageDealtToChampions,
			DamageTaken:       pp.TotalDamageTaken,
			VisionScore:       pp.VisionScore,
			Items:             []int{pp.Item0, pp.Item1, pp.Item2, pp.Item3, pp.Item4, pp.Item5, pp.Item6},
			Spell1Id:          pp.Summoner1ID,
			Spell2Id:          pp.Summoner2ID,
			KeystoneID:        keystone,
			SubStyleID:        subStyle,
			Win:               pp.Win,
			Kp:                kp,
			Cspm:              cspm,
			CsDiff10:          csDiff10,
			MvpScore:          mvpScore,
		}
		// Skor v2: timeline türevi inmişse (derivedTl sv≥2) faz kırılımlı
		// puan; formül yalnız enrich'te yaşar. Yoksa alan null → UI mvpScore'a düşer.
		if dtl, ok := doc.DerivedTl[pp.PUUID]; ok {
			if ps := enrich.PhaseScoresFor(dtl.TlFeatures, pp.TeamPosition, pp.Win, p.Info.GameDuration); ps != nil {
				m := &model.PhaseScore{Laning: ps.Laning, Mid: ps.Mid, Late: ps.Late, Total: ps.Total}
				if ps.Comeback > 0 {
					cb := ps.Comeback
					m.Comeback = &cb
				}
				parts[i].PhaseScore = m
			}
		}
		if subjectPuuid != "" && pp.PUUID == subjectPuuid {
			subject = parts[i]
		}
	}

	teams := make([]*model.TeamObjectives, len(p.Info.Teams))
	for i, t := range p.Info.Teams {
		teams[i] = &model.TeamObjectives{
			TeamID:         t.TeamID,
			Win:            t.Win,
			ChampionKills:  t.Objectives.Champion.Kills,
			TowerKills:     t.Objectives.Tower.Kills,
			InhibitorKills: t.Objectives.Inhibitor.Kills,
			BaronKills:     t.Objectives.Baron.Kills,
			DragonKills:    t.Objectives.Dragon.Kills,
			HeraldKills:    t.Objectives.RiftHerald.Kills,
		}
	}

	return &model.Match{
		MatchID:         p.Metadata.MatchID,
		QueueID:         p.Info.QueueID,
		GameDurationSec: p.Info.GameDuration,
		GameEndTs:       float64(p.Info.GameEndTimestamp),
		Teams:           teams,
		Participants:    parts,
		Subject:         subject,
	}, nil
}

// matchRanks is the body of Query.matchRanks (kept here — see gqlgen warning above).
func (r *Resolver) matchRanks(ctx context.Context, matchID string) ([]*model.ParticipantRank, error) {
	ranks, err := r.Svc.MatchRanks(ctx, matchID)
	if err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			return []*model.ParticipantRank{}, nil
		}
		return nil, err
	}
	out := make([]*model.ParticipantRank, 0, len(ranks))
	for puuid, ra := range ranks {
		out = append(out, &model.ParticipantRank{
			Puuid: puuid, Tier: ra.Tier, Division: ra.Rank, LeaguePoints: ra.Lp,
		})
	}
	return out, nil
}

// playerActivity is the body of Player.activity.
func (r *Resolver) playerActivity(ctx context.Context, puuid string, days int) ([]*model.ActivityDay, error) {
	if days < 1 {
		days = 120
	}
	if days > 370 {
		days = 370
	}
	rows, err := r.Svc.PlayerActivity(ctx, puuid, days)
	if err != nil {
		return nil, err
	}
	out := make([]*model.ActivityDay, len(rows))
	for i, d := range rows {
		out[i] = &model.ActivityDay{
			Date: d.Date, Games: d.Games, Wins: d.Wins, DurationSec: int(d.DurationSec),
		}
	}
	return out, nil
}

// playerChampionStats is the body of Player.championStats: the season career
// table from player_champion_stats (no raw-match scan). queueId nil = solo+flex
// rows merged per champion+role.
func (r *Resolver) playerChampionStats(ctx context.Context, puuid string, queueID *int, season *string) ([]*model.PlayerChampionStat, error) {
	rows, err := r.Agg.PlayerChampionStats(ctx, puuid, queueID, deref(season))
	if err != nil {
		return nil, err
	}
	if queueID == nil {
		rows = mergePlayerRows(rows, func(row aggregate.PlayerChampionRow) string {
			return row.Champ + "|" + row.Role
		})
	}
	// "vs X" satır altı etiketi: şampiyon başına en çok karşılaşılan rakip.
	topOpp, err := r.Agg.PlayerTopOpponents(ctx, puuid, queueID, deref(season))
	if err != nil {
		return nil, err
	}
	out := make([]*model.PlayerChampionStat, len(rows))
	for i, row := range rows {
		c := toPlayerCareer(row)
		var opp *string
		if o, ok := topOpp[row.Champ]; ok {
			o = ddChampion(o)
			opp = &o
		}
		out[i] = &model.PlayerChampionStat{
			Champion: ddChampion(row.Champ), Role: row.Role, TopOpponent: opp,
			Games: c.games, Wins: c.wins, Winrate: c.winrate,
			AvgKills: c.avgK, AvgDeaths: c.avgD, AvgAssists: c.avgA, Kda: c.kda,
			Cspm: c.cspm, GoldPerMin: c.gpm, DamagePerMin: c.dpm, VisionPerGame: c.vpg,
			AvgCsDiff10: c.csd, AvgKp: c.kp, AvgScore: c.score,
			DoubleKills: int(row.Dbl), TripleKills: int(row.Tpl),
			QuadraKills: int(row.Quad), PentaKills: int(row.Penta),
		}
	}
	return out, nil
}

// playerChampionMatchups is the body of Player.championMatchups.
func (r *Resolver) playerChampionMatchups(ctx context.Context, puuid, champion string, queueID *int, season, role *string) ([]*model.PlayerMatchupStat, error) {
	champion = riotChampion(champion)
	rows, err := r.Agg.PlayerMatchups(ctx, puuid, champion, queueID, deref(season), deref(role))
	if err != nil {
		return nil, err
	}
	// Rol verilmediyse satırlar rol başına bölünmüş olabilir (yeni anahtar):
	// rakibe göre toplanır. queueId de verilmediyse aynı geçişte solo+flex
	// birleşir — iki merge tek anahtarla yapılır.
	if queueID == nil || deref(role) == "" {
		rows = mergePlayerRows(rows, func(row aggregate.PlayerChampionRow) string {
			return row.Champ + "|" + row.Opp
		})
	}
	out := make([]*model.PlayerMatchupStat, len(rows))
	for i, row := range rows {
		c := toPlayerCareer(row)
		out[i] = &model.PlayerMatchupStat{
			Champion: ddChampion(row.Champ), Opponent: ddChampion(row.Opp),
			Role:  row.Role,
			Games: c.games, Wins: c.wins, Winrate: c.winrate,
			AvgKills: c.avgK, AvgDeaths: c.avgD, AvgAssists: c.avgA, Kda: c.kda,
			Cspm: c.cspm, GoldPerMin: c.gpm, DamagePerMin: c.dpm, VisionPerGame: c.vpg,
			AvgCsDiff10: c.csd, AvgKp: c.kp, AvgScore: c.score,
			DoubleKills: int(row.Dbl), TripleKills: int(row.Tpl),
			QuadraKills: int(row.Quad), PentaKills: int(row.Penta),
		}
	}
	return out, nil
}

// mergePlayerRows sums rows sharing a key (solo+flex birleşimi), preserving
// most-played-first order.
func mergePlayerRows(rows []aggregate.PlayerChampionRow, key func(aggregate.PlayerChampionRow) string) []aggregate.PlayerChampionRow {
	idx := map[string]int{}
	out := make([]aggregate.PlayerChampionRow, 0, len(rows))
	for _, row := range rows {
		k := key(row)
		if i, ok := idx[k]; ok {
			m := &out[i]
			m.Games += row.Games
			m.Wins += row.Wins
			m.K += row.K
			m.D += row.D
			m.A += row.A
			m.CS += row.CS
			m.Gold += row.Gold
			m.Dmg += row.Dmg
			m.Vision += row.Vision
			m.DurSec += row.DurSec
			m.Dbl += row.Dbl
			m.Tpl += row.Tpl
			m.Quad += row.Quad
			m.Penta += row.Penta
			m.Csd10 += row.Csd10
			m.CsdN += row.CsdN
			m.Kp1000 += row.Kp1000
			m.KpN += row.KpN
			m.Mvp10 += row.Mvp10
			m.MvpN += row.MvpN
			continue
		}
		idx[k] = len(out)
		out = append(out, row)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Games > out[j].Games })
	return out
}

// playerCareer holds the derived averages of one aggregate row.
type playerCareer struct {
	games, wins               int
	winrate, avgK, avgD, avgA float64
	kda, cspm, gpm, dpm, vpg  float64
	csd, kp, score            *float64
}

// toPlayerCareer converts running sums into the averages the UI shows.
func toPlayerCareer(row aggregate.PlayerChampionRow) playerCareer {
	g := float64(row.Games)
	if g == 0 {
		g = 1
	}
	durMin := float64(row.DurSec) / 60
	if durMin == 0 {
		durMin = 1
	}
	c := playerCareer{
		games: int(row.Games), wins: int(row.Wins),
		winrate: float64(row.Wins) / g * 100,
		avgK:    float64(row.K) / g,
		avgD:    float64(row.D) / g,
		avgA:    float64(row.A) / g,
		kda:     float64(row.K+row.A) / float64(max64(1, row.D)),
		cspm:    float64(row.CS) / durMin,
		gpm:     float64(row.Gold) / durMin,
		dpm:     float64(row.Dmg) / durMin,
		vpg:     float64(row.Vision) / g,
	}
	if row.CsdN > 0 {
		v := float64(row.Csd10) / 10 / float64(row.CsdN)
		c.csd = &v
	}
	if row.KpN > 0 {
		v := float64(row.Kp1000) / 1000 / float64(row.KpN)
		c.kp = &v
	}
	if row.MvpN > 0 {
		v := float64(row.Mvp10) / 10 / float64(row.MvpN)
		c.score = &v
	}
	return c
}

// playerLadderRank is the body of Player.ladderRank: solo-queue position in the
// tracked ladder (nil for unranked or off-ladder players).
func (r *Resolver) playerLadderRank(ctx context.Context, p *storage.Player) (*model.LadderRank, error) {
	for _, e := range p.LeagueEntries {
		if e.QueueType != "RANKED_SOLO_5x5" {
			continue
		}
		pos, total, err := r.Svc.LadderPosition(ctx, p.Region, e.QueueType, e.Tier, e.Rank, e.LeaguePoints)
		if err != nil {
			return nil, err
		}
		if total == 0 {
			return nil, nil
		}
		// Oyuncu takip edilen ladder'ın DIŞINDAYSA (ör. yalnız Challenger
		// taranırken GM biri) pozisyon toplamı aşabilir → "ilk %102" gibi
		// saçma yüzdeler çıkar. Toplam, en az oyuncunun pozisyonu kadardır.
		if pos > total {
			total = pos
		}
		return &model.LadderRank{Position: int(pos), Total: int(total)}, nil
	}
	return nil, nil
}

// leaderboard is the body of Query.leaderboard.
func (r *Resolver) leaderboard(ctx context.Context, region, queue string, limit int) ([]*model.LeaderboardRow, error) {
	region = normalizeRegion(region)
	if limit < 1 {
		limit = 100
	}
	if limit > 500 {
		limit = 500 // sitemap bölge dosyaları 500 profil/bölge ister (op.gg paritesi)
	}
	rows, err := r.Svc.TopLadder(ctx, region, queue, int64(limit))
	if err != nil {
		return nil, err
	}
	puuids := make([]string, len(rows))
	for i, row := range rows {
		puuids[i] = row.PUUID
	}
	names, err := r.Svc.PlayersByPUUIDs(ctx, puuids)
	if err != nil {
		return nil, err
	}
	out := make([]*model.LeaderboardRow, len(rows))
	for i, row := range rows {
		lr := &model.LeaderboardRow{
			Position: i + 1, Puuid: row.PUUID,
			Tier: row.Tier, Division: row.Rank, LeaguePoints: row.LeaguePoints,
			Wins: row.Wins, Losses: row.Losses,
		}
		if p, ok := names[row.PUUID]; ok && p.GameName != "" {
			gn, tl := p.GameName, p.TagLine
			lr.GameName, lr.TagLine = &gn, &tl
		}
		out[i] = lr
	}
	return out, nil
}

// searchPlayers powers the type-ahead. İstek yolunda Riot çağrısı yok, cache
// yok: nameLc önek indeksinden okur (aday tavanı storage tarafında).
func (r *Resolver) searchPlayers(ctx context.Context, query, region string, limit int) ([]*model.PlayerSuggestion, error) {
	platform := ""
	if region != "" && !strings.EqualFold(region, "GLOBAL") {
		platform = normalizeRegion(region)
	}
	rows, err := r.Svc.SearchPlayers(ctx, query, platform, limit)
	if err != nil {
		return nil, err
	}
	out := make([]*model.PlayerSuggestion, 0, len(rows))
	for _, p := range rows {
		s := &model.PlayerSuggestion{
			Puuid: p.PUUID, GameName: p.GameName, TagLine: p.TagLine,
			Region: p.Region, ProfileIconID: p.ProfileIconID, SummonerLevel: p.SummonerLevel,
		}
		for _, e := range p.LeagueEntries {
			if e.QueueType != "RANKED_SOLO_5x5" {
				continue
			}
			tier, div, lp := e.Tier, e.Rank, e.LeaguePoints
			s.Tier, s.Division, s.LeaguePoints = &tier, &div, &lp
			break
		}
		out = append(out, s)
	}
	return out, nil
}

// toModelLpChange projects an embedded LP attribution result.
func toModelLpChange(lc *storage.LpChange) *model.LpChange {
	if lc == nil {
		return nil
	}
	return &model.LpChange{
		Diff:       lc.Diff,
		BeforeLp:   lc.BeforeLp,
		BeforeTier: lc.BeforeTier,
		BeforeRank: lc.BeforeRank,
		AfterLp:    lc.AfterLp,
		AfterTier:  lc.AfterTier,
		AfterRank:  lc.AfterRank,
		Promoted:   lc.Promoted,
		Demoted:    lc.Demoted,
	}
}

// ---------------------------------------------------------------------------
// Üyelik (internal/auth) — Google OAuth + e-posta/şifre + simge doğrulamalı
// hesap sahiplenme. Gövdeler BURADA yaşar; schema.resolvers.go'daki
// resolver'lar ince sarmalayıcıdır (gqlgen generate o dosyayı yeniden yazar).
// ---------------------------------------------------------------------------

// authPayloadErr: tipli hata taşıyan boş yanıt.
func authPayloadErr(code, msg string) *model.AuthPayload {
	return &model.AuthPayload{Error: &model.AuthError{Code: code, Message: msg}}
}

func claimPayloadErr(code, msg string) *model.ClaimPayload {
	return &model.ClaimPayload{Error: &model.AuthError{Code: code, Message: msg}}
}

// authErrorOf maps internal/auth + service errors to stable UI codes.
// Bilinmeyen hata nil döner → çağıran GraphQL error'a yükseltir (gerçek
// sistem hatası kullanıcıya "yanlış şifre" gibi gösterilmemeli).
func authErrorOf(err error) *model.AuthError {
	code, msg := "", ""
	switch {
	case errors.Is(err, auth.ErrInvalidEmail):
		code, msg = "INVALID_EMAIL", "Geçerli bir e-posta adresi gir."
	case errors.Is(err, auth.ErrWeakPassword):
		code, msg = "WEAK_PASSWORD", "Şifre en az 8, en fazla 128 karakter olmalı."
	case errors.Is(err, auth.ErrEmailTaken):
		code, msg = "EMAIL_TAKEN", "Bu e-posta zaten kayıtlı."
	case errors.Is(err, auth.ErrInvalidLogin):
		code, msg = "INVALID_CREDENTIALS", "E-posta veya şifre hatalı."
	case errors.Is(err, auth.ErrNoPassword):
		code, msg = "NO_PASSWORD", "Bu hesap Google ile açılmış; Google ile giriş yap."
	case errors.Is(err, auth.ErrRateLimited):
		code, msg = "RATE_LIMITED", "Çok fazla deneme. Biraz sonra tekrar dene."
	case errors.Is(err, auth.ErrInvalidToken):
		code, msg = "INVALID_TOKEN", "Bağlantı geçersiz ya da süresi dolmuş."
	case errors.Is(err, auth.ErrNotFound):
		code, msg = "UNAUTHENTICATED", "Oturum bulunamadı."
	case errors.Is(err, auth.ErrClaimExists):
		code, msg = "ALREADY_CLAIMED", "Zaten bağlı bir hesabın var."
	case errors.Is(err, auth.ErrAccountTaken):
		code, msg = "ACCOUNT_TAKEN", "Bu hesap başka bir kullanıcı tarafından sahiplenilmiş."
	case errors.Is(err, auth.ErrClaimMismatch):
		code, msg = "ICON_MISMATCH", "Profil simgesi henüz istenen simge değil."
	case errors.Is(err, auth.ErrNoClaim):
		code, msg = "NO_CLAIM", "Bekleyen bir doğrulama yok."
	case errors.Is(err, riot.ErrNotFound):
		code, msg = "PLAYER_NOT_FOUND", "Bu Riot ID bu bölgede bulunamadı."
	case errors.Is(err, service.ErrUnknownRegion):
		code, msg = "UNKNOWN_REGION", "Bilinmeyen bölge."
	case errors.Is(err, service.ErrCooldown):
		code, msg = "COOLDOWN", "Profil az önce yenilendi; 1 dakika sonra tekrar dene."
	default:
		return nil
	}
	return &model.AuthError{Code: code, Message: msg}
}

// authReady: auth servisi bağlı mı (env eksikse main nil bırakabilir).
func (r *Resolver) authReady() bool { return r.Auth != nil }

// meModel converts a user record to the GraphQL type, including the pending
// icon challenge (tek ek Mongo okuması).
func (r *Resolver) meModel(ctx context.Context, u *auth.User) *model.Me {
	if u == nil {
		return nil
	}
	m := &model.Me{
		ID: u.ID, Email: u.Email, EmailVerified: u.EmailVerified,
		Plan: u.Plan,
	}
	if m.Plan == "" {
		m.Plan = "free"
	}
	if u.Name != "" {
		n := u.Name
		m.Name = &n
	}
	if u.Picture != "" {
		p := u.Picture
		m.Picture = &p
	}
	if u.PUUID != "" {
		m.Account = &model.ClaimedAccount{
			Puuid: u.PUUID, GameName: u.GameName, TagLine: u.TagLine,
			Region: u.Region, ClaimedAt: u.ClaimedAt.UTC().Format(time.RFC3339),
		}
	} else if c, err := r.Auth.PendingClaim(ctx, u.ID); err == nil {
		m.PendingClaim = claimModel(c)
	}
	return m
}

func claimModel(c *auth.Claim) *model.AccountClaim {
	if c == nil {
		return nil
	}
	return &model.AccountClaim{
		GameName: c.GameName, TagLine: c.TagLine, Region: c.Region,
		TargetIcon: c.TargetIcon, FromIcon: c.FromIcon,
		ExpiresAt: c.ExpiresAt.UTC().Format(time.RFC3339),
	}
}

// currentUser: istek bağlamındaki oturum sahibi (middleware koyar).
func currentUser(ctx context.Context) *auth.User { return auth.UserFrom(ctx) }

// clientMeta: rate limit + oturum kaydı için IP/UA.
func clientMeta(ctx context.Context) (ip, ua string) {
	req := auth.RequestFrom(ctx)
	if req == nil {
		return "", ""
	}
	return auth.ClientIP(req), req.UserAgent()
}

// me is the body of Query.me.
func (r *Resolver) me(ctx context.Context) (*model.Me, error) {
	if !r.authReady() {
		return nil, nil
	}
	u := currentUser(ctx)
	if u == nil {
		return nil, nil // oturum yok = anonim; hata değil
	}
	return r.meModel(ctx, u), nil
}

// authConfig is the body of Query.authConfig.
func (r *Resolver) authConfig() *model.AuthConfig {
	if !r.authReady() {
		return &model.AuthConfig{GoogleEnabled: false, GoogleStartPath: "/auth/google/start", Mailer: "none"}
	}
	return &model.AuthConfig{
		GoogleEnabled:   r.Auth.GoogleEnabled(),
		GoogleStartPath: "/auth/google/start",
		Mailer:          r.Auth.MailerName(),
	}
}

// register is the body of Mutation.register.
func (r *Resolver) register(ctx context.Context, email, password string) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	ip, ua := clientMeta(ctx)
	u, token, err := r.Auth.Register(ctx, email, password, ip, ua)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	r.Auth.SetSessionCookie(ctx, token)
	return &model.AuthPayload{Me: r.meModel(ctx, u)}, nil
}

// login is the body of Mutation.login.
func (r *Resolver) login(ctx context.Context, email, password string) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	ip, ua := clientMeta(ctx)
	u, token, err := r.Auth.Login(ctx, email, password, ip, ua)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	r.Auth.SetSessionCookie(ctx, token)
	return &model.AuthPayload{Me: r.meModel(ctx, u)}, nil
}

// logout is the body of Mutation.logout.
func (r *Resolver) logout(ctx context.Context) (bool, error) {
	if !r.authReady() {
		return false, nil
	}
	if err := r.Auth.Logout(ctx, auth.TokenFrom(ctx)); err != nil {
		return false, err
	}
	r.Auth.ClearSessionCookie(ctx)
	return true, nil
}

// requestPasswordReset is the body of Mutation.requestPasswordReset. Hesap
// sayımı sızdırmamak için her durumda true döner.
func (r *Resolver) requestPasswordReset(ctx context.Context, email string) (bool, error) {
	if !r.authReady() {
		return false, nil
	}
	ip, _ := clientMeta(ctx)
	if err := r.Auth.RequestPasswordReset(ctx, email, ip); err != nil && !errors.Is(err, auth.ErrRateLimited) {
		if r.Errs != nil {
			r.Errs.Capture(ctx, "auth", "reset_mail", err, nil)
		}
	}
	return true, nil
}

// resetPassword is the body of Mutation.resetPassword.
func (r *Resolver) resetPassword(ctx context.Context, token, password string) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u, err := r.Auth.ResetPassword(ctx, token, password)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	// Sıfırlama TÜM oturumları düşürür; kullanıcı burada yeniden giriş yapar.
	r.Auth.ClearSessionCookie(ctx)
	return &model.AuthPayload{Me: r.meModel(ctx, u)}, nil
}

// verifyEmail is the body of Mutation.verifyEmail.
func (r *Resolver) verifyEmail(ctx context.Context, token string) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u, err := r.Auth.VerifyEmail(ctx, token)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	return &model.AuthPayload{Me: r.meModel(ctx, u)}, nil
}

// resendVerification is the body of Mutation.resendVerification.
func (r *Resolver) resendVerification(ctx context.Context) (bool, error) {
	if !r.authReady() {
		return false, nil
	}
	u := currentUser(ctx)
	if u == nil {
		return false, nil
	}
	if err := r.Auth.SendVerification(ctx, u); err != nil {
		if r.Errs != nil {
			r.Errs.Capture(ctx, "auth", "verify_mail", err, nil)
		}
		return false, nil
	}
	return true, nil
}

// changePassword is the body of Mutation.changePassword.
func (r *Resolver) changePassword(ctx context.Context, oldPassword, newPassword string) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u := currentUser(ctx)
	if u == nil {
		return authPayloadErr("UNAUTHENTICATED", "Önce giriş yap."), nil
	}
	if err := r.Auth.ChangePassword(ctx, u.ID, oldPassword, newPassword); err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	fresh, err := r.Auth.UserByID(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	return &model.AuthPayload{Me: r.meModel(ctx, fresh)}, nil
}

// startAccountClaim is the body of Mutation.startAccountClaim: hedef profil
// simgesini üretir. Profil OKUMA yolundan gelir (cache→Mongo→Riot) — ekstra
// Riot çağrısı yaratmaz.
func (r *Resolver) startAccountClaim(ctx context.Context, gameName, tagLine, region string) (*model.ClaimPayload, error) {
	if !r.authReady() {
		return claimPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u := currentUser(ctx)
	if u == nil {
		return claimPayloadErr("UNAUTHENTICATED", "Önce giriş yap."), nil
	}
	p, err := r.Svc.GetSummoner(ctx, gameName, tagLine, region)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.ClaimPayload{Error: ae}, nil
		}
		return nil, err
	}
	c, err := r.Auth.StartClaim(ctx, u.ID, auth.ClaimTarget{
		PUUID: p.PUUID, GameName: p.GameName, TagLine: p.TagLine, Region: p.Region,
	}, p.ProfileIconID)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.ClaimPayload{Error: ae}, nil
		}
		return nil, err
	}
	fresh, err := r.Auth.UserByID(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	return &model.ClaimPayload{Claim: claimModel(c), Me: r.meModel(ctx, fresh)}, nil
}

// verifyAccountClaim is the body of Mutation.verifyAccountClaim: profili
// TAZELER (service.UpdateSummoner — 60sn cooldown + rate limiter aynen
// geçerli) ve simge hedefi tutuyorsa hesabı bağlar. Bayat profille
// doğrulama YAPILMAZ; cooldown'a takılırsa dürüst COOLDOWN kodu döner.
func (r *Resolver) verifyAccountClaim(ctx context.Context) (*model.ClaimPayload, error) {
	if !r.authReady() {
		return claimPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u := currentUser(ctx)
	if u == nil {
		return claimPayloadErr("UNAUTHENTICATED", "Önce giriş yap."), nil
	}
	c, err := r.Auth.PendingClaim(ctx, u.ID)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.ClaimPayload{Error: ae}, nil
		}
		return nil, err
	}
	p, err := r.Svc.UpdateSummoner(ctx, c.GameName, c.TagLine, c.Region)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.ClaimPayload{Claim: claimModel(c), Error: ae}, nil
		}
		return nil, err
	}
	fresh, err := r.Auth.CompleteClaim(ctx, u.ID, p.ProfileIconID)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.ClaimPayload{Claim: claimModel(c), Error: ae}, nil
		}
		return nil, err
	}
	return &model.ClaimPayload{Me: r.meModel(ctx, fresh)}, nil
}

// releaseAccount is the body of Mutation.releaseAccount.
func (r *Resolver) releaseAccount(ctx context.Context) (*model.AuthPayload, error) {
	if !r.authReady() {
		return authPayloadErr("INTERNAL", "Üyelik servisi kapalı."), nil
	}
	u := currentUser(ctx)
	if u == nil {
		return authPayloadErr("UNAUTHENTICATED", "Önce giriş yap."), nil
	}
	fresh, err := r.Auth.ReleaseClaim(ctx, u.ID)
	if err != nil {
		if ae := authErrorOf(err); ae != nil {
			return &model.AuthPayload{Error: ae}, nil
		}
		return nil, err
	}
	return &model.AuthPayload{Me: r.meModel(ctx, fresh)}, nil
}

// --- admin: üyelik + trafik (gövdeler burada; schema.resolvers.go ince sarmalayıcı) ---

// adminUserStats backs Admin.userStats.
func (r *Resolver) adminUserStats(ctx context.Context) (*model.UserStats, error) {
	if r.Auth == nil {
		return &model.UserStats{}, nil // üyelik servisi kapalıysa panel boş sayaç görür
	}
	s, err := r.Auth.UserStats(ctx)
	if err != nil {
		return nil, err
	}
	return &model.UserStats{
		Total: s.Total, Last24h: s.Last24h, Last7d: s.Last7d, Last30d: s.Last30d,
		Verified: s.Verified, Claimed: s.Claimed, Premium: s.Premium,
	}, nil
}

// adminUsers backs Admin.users. Şifre özeti servis katmanında boşaltılır
// (auth.ListUsers); GraphQL modelinde böyle bir alan hiç yok.
func (r *Resolver) adminUsers(ctx context.Context, limit, offset int, search *string) (*model.UserPage, error) {
	if r.Auth == nil {
		return &model.UserPage{Items: []*model.AdminUser{}}, nil
	}
	users, total, err := r.Auth.ListUsers(ctx, limit, offset, deref(search))
	if err != nil {
		return nil, err
	}
	items := make([]*model.AdminUser, len(users))
	for i := range users {
		u := &users[i]
		row := &model.AdminUser{
			ID:            u.ID,
			Email:         u.Email,
			Plan:          u.Plan,
			EmailVerified: u.EmailVerified,
			Provider:      u.Provider(),
			CreatedAt:     u.CreatedAt.UTC().Format(time.RFC3339),
		}
		if row.Plan == "" {
			row.Plan = "free"
		}
		if u.Name != "" {
			row.Name = &u.Name
		}
		if u.GameName != "" {
			row.GameName = &u.GameName
			row.TagLine = &u.TagLine
			row.Region = &u.Region
		}
		if !u.LastLoginAt.IsZero() {
			ts := u.LastLoginAt.UTC().Format(time.RFC3339)
			row.LastLoginAt = &ts
		}
		items[i] = row
	}
	return &model.UserPage{Items: items, Total: total}, nil
}

// adminTraffic backs Admin.traffic: kendi çerezsiz sayımımız + Cloudflare
// karşılaştırması. CF çağrısı yalnız buradan tetiklenir (1 sa cache) ve
// başarısız olsa bile kendi verimiz döner.
func (r *Resolver) adminTraffic(ctx context.Context, days int) (*model.TrafficReport, error) {
	rep, err := r.An.Traffic(ctx, days)
	if err != nil {
		return nil, err
	}
	out := &model.TrafficReport{
		Days:           make([]*model.TrafficDay, len(rep.Days)),
		MonthVisitors:  rep.MonthVisitors,
		MonthPageviews: rep.MonthPageviews,
		CfAvailable:    rep.CFAvailable,
	}
	if rep.CFError != "" {
		msg := rep.CFError
		out.CfError = &msg
	}
	for i := range rep.Days {
		d := rep.Days[i]
		out.Days[i] = &model.TrafficDay{
			Date:           d.Date,
			Visitors:       d.Visitors,
			Pageviews:      d.Pageviews,
			Sessions:       d.Sessions,
			CfRequests:     d.CFRequests,
			CfUniques:      d.CFUniques,
			CfRumPageloads: d.CFRumPageloads,
			CfRumVisits:    d.CFRumVisits,
		}
	}
	return out, nil
}
