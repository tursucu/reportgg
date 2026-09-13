package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/99designs/gqlgen/graphql/handler/extension"
	"github.com/99designs/gqlgen/graphql/handler/transport"
	"github.com/99designs/gqlgen/graphql/playground"

	"github.com/tursucu/reportgg/backend/graph"
	"github.com/tursucu/reportgg/backend/internal/ads"
	"github.com/tursucu/reportgg/backend/internal/aggregate"
	"github.com/tursucu/reportgg/backend/internal/analytics"
	"github.com/tursucu/reportgg/backend/internal/auth"
	"github.com/tursucu/reportgg/backend/internal/blog"
	"github.com/tursucu/reportgg/backend/internal/compact"
	"github.com/tursucu/reportgg/backend/internal/config"
	"github.com/tursucu/reportgg/backend/internal/crawler"
	"github.com/tursucu/reportgg/backend/internal/errlog"
	"github.com/tursucu/reportgg/backend/internal/riot"
	"github.com/tursucu/reportgg/backend/internal/service"
	"github.com/tursucu/reportgg/backend/internal/storage"
	"github.com/tursucu/reportgg/backend/internal/sysmon"
)

func main() {
	cfg := config.Load()
	if cfg.RiotAPIKey == "" {
		log.Fatal("RIOT_API_KEY is not set (put it in backend/.env or the environment)")
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Storage
	cache := storage.NewCache(cfg.RedisAddr)
	defer cache.Close()
	if err := cache.Ping(ctx); err != nil {
		log.Fatalf("redis (%s): %v — is docker compose up?", cfg.RedisAddr, err)
	}

	store, err := storage.NewStore(ctx, cfg.MongoURI, cfg.MongoDB)
	if err != nil {
		log.Fatalf("mongodb (%s): %v — is docker compose up?", cfg.MongoURI, err)
	}
	defer store.Close(context.Background())

	// Riot client + service (rate limits learned from Riot response headers).
	// Emniyet payı worker'lar doğmadan uygulanır: limitin %N'i kullanılır.
	riot.SetHeadroom(cfg.RateHeadroom)
	rc := riot.NewClient(cfg.RiotAPIKey)
	svc := service.New(rc, cache, store)

	// Central error sink: worker + crawler failures group by fingerprint here.
	errs, err := errlog.New(ctx, store.Database())
	if err != nil {
		log.Fatalf("errlog: %v", err)
	}
	svc.SetErrLog(errs)
	svc.SetColdDrain(cfg.ColdDrain)

	// Disk bekçisi: dolulukta YALNIZ arka plan ingest'i durur (crawler +
	// cold/seed + tl backfill); kullanıcı akışları ve kompaksiyon sürer.
	guard := sysmon.NewGuard(cfg.DiskGuardPct)
	go guard.Run(ctx)
	svc.SetIngestGuard(guard.Paused)
	if !cfg.ColdDrain {
		log.Println("worker: COLD_DRAIN=off — cold kuyruk park halinde (dev sessiz modu)")
	}
	if cfg.SeasonStart > 0 {
		svc.SetSeasonStart(cfg.SeasonStart)
		log.Printf("season backfill aktif: %s'den bugüne", time.Unix(cfg.SeasonStart, 0).Format("2006-01-02"))
	}

	// One-time flag migrations for docs created before agg/backfill fields.
	if err := store.MigrateFlags(ctx); err != nil {
		log.Fatalf("migrate flags: %v", err)
	}

	// Anlık arama alanı (nameLc): eski oyuncu satırlarını BİR kez doldurur.
	// Arka planda — açılışı bloklamaz, eksik satırlar dolana dek yalnız o
	// oyuncular öneri listesinde çıkmaz (yeni/yenilenen satırlar zaten dolu).
	go func() {
		n, err := store.MigrateSearchNames(ctx)
		if err != nil {
			log.Printf("search: nameLc backfill: %v", err)
			return
		}
		if n > 0 {
			log.Printf("search: nameLc backfill tamam (%d oyuncu)", n)
		}
	}()

	// Champion aggregate engine: folds new matches into champion_stats.
	agg, err := aggregate.New(ctx, store, errs)
	if err != nil {
		log.Fatalf("aggregate: %v", err)
	}
	go agg.Run(ctx)
	go agg.RunPlayers(ctx) // oyuncu kariyer agregatları (pagg bayrağı)
	// DNA benchmark backfill: deploy öncesi katlanmış maçların derivedTl
	// bloklarından dna.* sayaçlarını BİR kez doldurur (agg_meta işaretli).
	// DNA_BACKFILL=off kapatır — tek seferlik tarama TÜM tla:true maçları
	// okur (indeks kurulumu + 12-78KB'lık dokümanlar); dar RAM/cache'li
	// sunucuda kullanıcı yolunu yavaşlatır (tl_candidates dersi). Kapalıyken
	// benchmark yine dolar, sadece yavaş: yeni katlanan her timeline dna.*
	// sayaçlarını fold-time yolundan besler.
	if os.Getenv("DNA_BACKFILL") == "off" {
		log.Println("aggregate/dna: DNA_BACKFILL=off — tek seferlik benchmark taraması kapalı")
	} else {
		go agg.RunDnaBackfill(ctx)
	}
	// player_matchups rol kırılımlı yeniden kurma (tek seferlik, imleçli).
	// VARSAYILAN KAPALI: 1.5M maçın tam taraması dar cache'li bir kutuda
	// kullanıcı yolunu yavaşlatır (DNA_BACKFILL ile aynı gerekçe). Açılana dek
	// rol filtresi yalnız yeni katlanan maçlarda çalışır, okuma yolu eski
	// rolsüz satırlara düşer ve UI bunu dürüstçe etiketler.
	if os.Getenv("PLAYER_MATCHUP_REBUILD") == "on" {
		go agg.RunPlayerMatchupRebuild(ctx)
	}
	// Timeline hattı: backfiller taze ranked maçlara fetch_timeline kuyruklar,
	// agregatör inen timeline'ları champion_stats'a katlar (ability order,
	// item timing, alım-sıralı buildler). TL_INGEST=off ikisini de kapatır.
	if cfg.TimelineIngest {
		go svc.RunTimelineBackfill(ctx, cfg.TimelineDays, cfg.TimelineMaxBacklog)
		go agg.RunTimelines(ctx)
	} else {
		log.Println("timeline: TL_INGEST=off — timeline ingest/agregasyon kapalı")
	}

	// Old-match compaction: prunes aggregated, aged-out raw payloads.
	if cfg.CompactEnabled {
		go compact.New(store, errs, cfg.CompactAfterDays).Run(ctx)
	} else {
		log.Println("compact: COMPACT_ENABLED=false — eski maç kompaksiyonu kapalı")
	}

	// Analytics (usage events) + ad slot management
	an, err := analytics.New(cfg.RedisAddr, store.Database())
	if err != nil {
		log.Fatalf("analytics: %v", err)
	}
	// Cloudflare karşılaştırması: token varsa admin traffic sorgusu edge
	// sayılarını da getirir (1 sa cache; kullanıcı istek yolunda ASLA).
	an.SetCloudflare(cfg.CFAnalyticsToken, cfg.CFZoneTag, cfg.CFAccountTag)
	if cfg.CFAnalyticsToken == "" {
		log.Println("analytics: CF_ANALYTICS_TOKEN yok — Cloudflare karşılaştırması kapalı (kendi sayımımız çalışıyor)")
	}

	adsSvc := ads.New(store.Database())
	blogSvc := blog.New(store.Database()) // panelden yönetilen editoryal içerik

	// Üyelik: Google OAuth + e-posta/şifre (RSO YOK — 2026-08-19 ürün kararı).
	// Google client id / SMTP env'i olmadan da açılır: Google girişi kapalı
	// görünür, e-postalar log taşıyıcısına düşer (bkz. internal/auth).
	authSvc, err := auth.New(ctx, store.Database(), auth.Options{
		Mailer:  auth.MailerFromEnv(),
		Google:  auth.GoogleConfigFromEnv(),
		SiteURL: cfg.SiteURL,
	})
	if err != nil {
		log.Fatalf("auth: %v", err)
	}
	authSvc.SetCookies(auth.CookieConfigFromEnv(cfg.SiteURL))
	log.Printf("auth: google=%v mail=%s site=%s",
		authSvc.GoogleEnabled(), authSvc.MailerName(), cfg.SiteURL)

	if cfg.AdminToken == "" {
		log.Println("UYARI: ADMIN_TOKEN ayarlanmamış — admin API kapalı")
	}

	// Kuyruk kurtarma + tek seferlik migrasyonlar. Split, worker'lar doğmadan
	// ÖNCE bitmeli (temp key + RENAME ile kuyruk yeniden kurar); legacy
	// taşıma arka planda sürebilir (worker'lar bölgesel kuyruklardan okur).
	svc.RecoverStuckJobs(ctx)
	if n, err := cache.SplitColdQueues(ctx); err != nil {
		log.Fatalf("queue split: %v", err)
	} else if n > 0 {
		log.Printf("queue split: %d keşif işi seed kuyruklarına ayrıldı", n)
	}
	go func() {
		if n, err := cache.MigrateLegacyColdQueue(ctx); err != nil && ctx.Err() == nil {
			log.Printf("queue migration: %v (kalan işler legacy kuyrukta güvende)", err)
		} else if n > 0 {
			log.Printf("queue migration: %d cold iş bölgesel kuyruklara taşındı", n)
		}
	}()

	// İnteraktif havuz: yalnızca kullanıcı isteklerini işler — arka plan
	// backlog'u ne kadar büyük olursa olsun kullanıcı asla beklemez.
	for i := 0; i < cfg.WorkersInteractive; i++ {
		go svc.RunInteractiveWorker(ctx)
	}
	// Bölgesel havuzlar: cluster başına ayrı worker seti → 4 kümenin rate
	// limit bütçesi aynı anda dolar (limiter zaten host başına paceliyor).
	// Her havuzda 1 worker keşif (seed) kuyruğunu tercih eder: isim çözümü ve
	// maç keşfi, indirme backlog'u ne kadar derin olursa olsun akmaya devam eder.
	for _, cluster := range storage.Clusters {
		for i := 0; i < cfg.WorkersPerRegion; i++ {
			go svc.RunRegionalWorker(ctx, cluster, i == 0)
		}
	}
	log.Printf("workers: %d interactive + %d×%d regional (bölge başına 1 seed-öncelikli)",
		cfg.WorkersInteractive, len(storage.Clusters), cfg.WorkersPerRegion)

	// Ladder crawler: League-EXP sweep across all platforms (Platinum+).
	if cfg.CrawlEnabled {
		ccfg := crawler.DefaultConfig()
		if len(cfg.CrawlPlatforms) > 0 {
			ccfg.Platforms = cfg.CrawlPlatforms
		}
		if cfg.CrawlMinTier != "" {
			ccfg.MinTier = cfg.CrawlMinTier
		}
		if cfg.CrawlBackfillPerCycle > 0 {
			ccfg.BackfillPerCycle = cfg.CrawlBackfillPerCycle
		}
		ccfg.Paused = guard.Paused
		go crawler.New(rc, store, cache, errs, ccfg).Run(riot.Background(ctx))
	} else {
		log.Println("crawler: CRAWL_ENABLED=false — ladder taraması kapalı")
	}

	// GraphQL server
	rsv := &graph.Resolver{
		Svc:        svc,
		An:         an,
		Ads:        adsSvc,
		Blog:       blogSvc,
		Errs:       errs,
		Agg:        agg,
		Sys:        guard,
		Auth:       authSvc,
		AdminToken: cfg.AdminToken,
	}
	srv := handler.New(graph.NewExecutableSchema(graph.Config{Resolvers: rsv}))
	// Deploy sonrası ilk ziyaretçi soğuk sorgu beklemesin: varsayılan kombolar
	// açılışta ısınır; sonrasını stale-while-revalidate taşır.
	go rsv.Warm()
	srv.AddTransport(transport.Options{})
	srv.AddTransport(transport.GET{})
	srv.AddTransport(transport.POST{})
	// Prod'da şema keşfi kapalı: sorgu gövdeleri zaten sunucu tarafında
	// (gqlOps registry) — introspection + playground yalnız dev kolaylığı.
	devTools := os.Getenv("DEV_TOOLS") != "off"
	if devTools {
		srv.Use(extension.Introspection{})
	}

	// --- public sunucu (:8080): oyun API'si + analitik toplama ---
	// Admin alanları burada ÇÖZÜLEMEZ: admin kanal işareti yalnızca admin
	// sunucusunda ctx'e konur; doğru token bile public porttan reddedilir.
	publicMux := http.NewServeMux()
	if devTools {
		publicMux.Handle("/", playground.Handler("reportgg", "/query"))
	}
	// Oturum çerezi middleware'i: isteği anonim de bırakabilir (public
	// sorgular herkese açık), ama giriş yapmışsa ctx'e kullanıcıyı koyar ve
	// mutasyonların çerez yazmasına izin verir.
	origins := append([]string{cfg.PublicOrigin}, cfg.PublicOrigins...)
	publicMux.Handle("/query", cors(origins, authSvc.Middleware(srv)))
	publicMux.Handle("/events", cors(origins, an.Handler()))
	// Google OAuth yönlendirmeleri (tarayıcı üst-seviye gezinme; CORS dışı).
	publicMux.Handle("/auth/", authSvc.Handler())
	publicMux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	// --- admin sunucu (:8081): dashboard API'si, ayrı port ---
	adminAuth := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx := graph.WithAdminChannel(
				graph.WithAdminToken(r.Context(), r.Header.Get("X-Admin-Token")))
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
	adminMux := http.NewServeMux()
	if devTools {
		adminMux.Handle("/", playground.Handler("reportgg admin", "/query"))
	}
	adminMux.Handle("/query", cors([]string{cfg.AdminOrigin}, adminAuth(srv)))
	adminMux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	publicSrv := &http.Server{Addr: ":" + cfg.Port, Handler: publicMux}
	// Dev + prod'da loopback: dış dünya kontrol.report.gg'ye aynı makinedeki
	// reverse proxy üzerinden gelir (bkz. docs/deployment.md). ADMIN_BIND ile
	// değiştirilebilir ama gerekmedikçe değiştirme.
	adminSrv := &http.Server{Addr: cfg.AdminBind + ":" + cfg.AdminPort, Handler: adminMux}
	go func() {
		log.Printf("reportgg public → http://localhost:%s (playground, /query, /events)", cfg.Port)
		if err := publicSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("public http: %v", err)
		}
	}()
	go func() {
		log.Printf("reportgg admin  → http://localhost:%s (playground, /query — X-Admin-Token)", cfg.AdminPort)
		if err := adminSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("admin http: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = publicSrv.Shutdown(shutdownCtx)
	_ = adminSrv.Shutdown(shutdownCtx)
}

// cors allows the configured frontend origins to call the API.
//
// Çerezli (credentials) istekler joker "*" origin KABUL ETMEZ — bu yüzden
// gelen Origin başlığı listeye karşı doğrulanır ve birebir yansıtılır.
// Liste dışı origin'de başlık hiç yazılmaz (tarayıcı isteği düşürür).
func cors(allowed []string, next http.Handler) http.Handler {
	set := make(map[string]bool, len(allowed))
	for _, o := range allowed {
		if o != "" {
			set[o] = true
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && set[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Add("Vary", "Origin")
		} else if origin == "" && len(allowed) > 0 {
			// Tarayıcı dışı çağrı (curl/SSR): eski davranış korunur.
			w.Header().Set("Access-Control-Allow-Origin", allowed[0])
		}
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
