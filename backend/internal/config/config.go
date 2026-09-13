package config

import (
	"bufio"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds runtime configuration for the server.
type Config struct {
	RiotAPIKey string
	Port       string // public oyun API'si (:8080)
	AdminPort  string // admin API ayrı sunucu (:8081) — public porttan erişilemez
	RedisAddr  string
	MongoURI   string
	MongoDB    string
	AdminToken string // X-Admin-Token değeri; boşsa admin API kapalı

	// Domain ayrımı: report.gg (public) / kontrol.report.gg (admin).
	PublicOrigin string // public /query CORS izni (frontend origin'i)
	// PublicOrigins: birden çok tarayıcı origin'i (üyelik member.report.gg'de
	// ayrı host'ta yaşıyor). PUBLIC_ORIGINS="https://report.gg,https://member.report.gg".
	// Boşsa yalnız PublicOrigin geçerlidir. Çerezli (credentials) istekler
	// joker origin kabul etmez — liste bu yüzden AÇIK tutulur.
	PublicOrigins []string
	// SiteURL: e-posta bağlantılarının ve OAuth dönüşlerinin tabanı.
	SiteURL     string
	AdminOrigin string // admin /query CORS izni (kontrol paneli origin'i)
	AdminBind   string // admin sunucu bind adresi; prod'da reverse proxy arkasında localhost kalır

	// Ladder crawler (League-EXP). CRAWL_ENABLED=false kapatır;
	// CRAWL_PLATFORMS="tr1,euw1" ile bölge kısıtlanır (boş = hepsi).
	CrawlEnabled   bool
	CrawlPlatforms []string
	CrawlMinTier   string // en düşük taranan tier, default PLATINUM
	// CrawlBackfillPerCycle: döngüde platform başına sezon backfill'ine kuyruklanan
	// oyuncu sayısı. 0 = crawler varsayılanı (2000). CX23'te 15 platform × 2000
	// Mongo'yu boğdu (2026-09-06); küçük makinede düşür (ör. 200).
	CrawlBackfillPerCycle int

	// Sezon backfill: bu tarihten (YYYY-MM-DD) bugüne tüm ranked solo maçları
	// indirilir. Boş string = kapalı (yalnızca son 20 maç modu).
	SeasonStart int64 // epoch saniye; 0 = kapalı

	// COLD_DRAIN=off: worker cold (crawler) kuyruğuna hiç dokunmaz — dev'de
	// birikmiş yüz binlerce backfill işinin sürekli maç indirmesini durdurur.
	// Interactive kuyruk (kullanıcı update'leri) her zaman çalışır.
	ColdDrain bool

	// Worker havuzları: interaktif havuz yalnızca kullanıcı isteklerini işler
	// (backfill'in arkasında asla beklemez); bölgesel havuzlar cluster başına
	// cold kuyruğu boşaltır — 4 kümenin rate limit bütçesi aynı anda dolar.
	WorkersInteractive int // default 4
	WorkersPerRegion   int // default 8 (×4 küme = 32 arka plan worker'ı)

	// Rate limit emniyet payı: Riot'un duyurduğu limitin bu ORANI kullanılır
	// (0.95 = %5 tampon; 429'a hiç yaklaşmamak için). 0.5-1.0 arası.
	RateHeadroom float64

	// Eski maç kompaksiyonu: agg:true + bitişi COMPACT_AFTER_DAYS'ten eski
	// maçların data alanı okuma yolu alanlarına indirgenir (~%90+ küçülme).
	// COMPACT_ENABLED=false kapatır.
	CompactEnabled   bool
	CompactAfterDays int

	// Timeline ingest: son TL_WINDOW_DAYS içindeki ranked maçlara timeline
	// fetch işi kuyruklanır (maç başına +1 Riot isteği — bütçeyi paylaşır).
	// Şampiyon detayının ability order / item timing / build order verisi
	// buradan gelir. TL_INGEST=off kapatır.
	TimelineIngest bool
	TimelineDays   int // pencere, default 28 (≈ 2 patch — champion analytics ufku)
	// Geri-basınç eşiği: katlanmayı bekleyen ham timeline sayısı bunu aşarsa
	// backfill yeni fetch_timeline kuyruklamaz (2026-07-09: katlama indirmeye
	// yetişemeyince 65k doc / 9.2GB birikti, disk %94'e vurdu). TL_MAX_BACKLOG.
	TimelineMaxBacklog int
	// Disk bekçisi eşiği (%%; DISK_GUARD_PCT, default 85; hysteresis -5).
	DiskGuardPct float64

	// Cloudflare Analytics karşılaştırması (admin traffic sorgusu). Token
	// boşsa panel yalnız kendi çerezsiz sayımımızı gösterir (cfAvailable=false).
	// İzinler: Zone Analytics:Read + Account Analytics:Read (zone report.gg).
	CFAnalyticsToken string
	CFZoneTag        string
	CFAccountTag     string
}

// Load reads configuration from the environment, optionally seeding it from a
// .env file in the current working directory first. Real environment variables
// always win over .env values.
func Load() Config {
	loadDotEnv(".env")

	var platforms []string
	if raw := os.Getenv("CRAWL_PLATFORMS"); raw != "" {
		for _, p := range strings.Split(raw, ",") {
			if p = strings.TrimSpace(p); p != "" {
				platforms = append(platforms, p)
			}
		}
	}

	return Config{
		RiotAPIKey: os.Getenv("RIOT_API_KEY"),
		Port:       envDefault("PORT", "8080"),
		AdminPort:  envDefault("ADMIN_PORT", "8081"),
		RedisAddr:  envDefault("REDIS_ADDR", "localhost:6379"),
		MongoURI:   envDefault("MONGO_URI", "mongodb://localhost:27017"),
		MongoDB:    envDefault("MONGO_DB", "reportgg"),
		AdminToken: os.Getenv("ADMIN_TOKEN"),

		PublicOrigin:  envDefault("PUBLIC_ORIGIN", "http://localhost:3000"),
		PublicOrigins: splitList(os.Getenv("PUBLIC_ORIGINS")),
		SiteURL:       envDefault("SITE_URL", envDefault("PUBLIC_ORIGIN", "http://localhost:3000")),
		AdminOrigin:   envDefault("ADMIN_ORIGIN", "http://localhost:3000"),
		AdminBind:     envDefault("ADMIN_BIND", "localhost"),

		CrawlEnabled:          envDefault("CRAWL_ENABLED", "true") != "false",
		CrawlPlatforms:        platforms,
		CrawlMinTier:          strings.ToUpper(envDefault("CRAWL_MIN_TIER", "PLATINUM")),
		CrawlBackfillPerCycle: envInt("CRAWL_BACKFILL_PER_CYCLE", 0),

		SeasonStart: parseSeasonStart(envDefault("SEASON_START", "2026-01-08")),
		ColdDrain:   envDefault("COLD_DRAIN", "on") != "off",

		WorkersInteractive: atoiDefault(envDefault("WORKERS_INTERACTIVE", "4"), 4),
		WorkersPerRegion:   atoiDefault(envDefault("WORKERS_PER_REGION", "8"), 8),

		RateHeadroom: parseFloat(envDefault("RATE_HEADROOM", "0.95"), 0.95),

		CompactEnabled:   envDefault("COMPACT_ENABLED", "true") != "false",
		CompactAfterDays: atoiDefault(envDefault("COMPACT_AFTER_DAYS", "28"), 28),

		TimelineIngest:     envDefault("TL_INGEST", "on") != "off",
		TimelineDays:       atoiDefault(envDefault("TL_WINDOW_DAYS", "28"), 28),
		TimelineMaxBacklog: atoiDefault(envDefault("TL_MAX_BACKLOG", "5000"), 5000),
		DiskGuardPct:       parseFloat(envDefault("DISK_GUARD_PCT", "85"), 85),

		CFAnalyticsToken: os.Getenv("CF_ANALYTICS_TOKEN"),
		CFZoneTag:        envDefault("CF_ZONE_TAG", "4cf7daab5c691501bdc5886427e35416"),
		CFAccountTag:     envDefault("CF_ACCOUNT_TAG", "dec779e88b475d1c889940d3d7d14569"),
	}
}

// parseFloat parses a float, falling back on bad input.
func parseFloat(v string, fallback float64) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil {
		return fallback
	}
	return f
}

// atoiDefault parses a positive integer, falling back on bad input.
func atoiDefault(v string, fallback int) int {
	n := 0
	for _, c := range v {
		if c < '0' || c > '9' {
			return fallback
		}
		n = n*10 + int(c-'0')
	}
	if n == 0 {
		return fallback
	}
	return n
}

// parseSeasonStart accepts "YYYY-MM-DD" (UTC midnight) or "off"/"" to disable.
func parseSeasonStart(v string) int64 {
	v = strings.TrimSpace(v)
	if v == "" || strings.EqualFold(v, "off") {
		return 0
	}
	t, err := time.Parse("2006-01-02", v)
	if err != nil {
		return 0
	}
	return t.Unix()
}

// envInt: sayısal env; boş veya bozuksa fallback.
func envInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil {
			return n
		}
	}
	return fallback
}

func envDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// loadDotEnv parses a simple KEY=VALUE file and sets any variables that are
// not already present in the environment. A missing file is not an error.
func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.Trim(strings.TrimSpace(value), `"'`)
		if _, exists := os.LookupEnv(key); !exists {
			os.Setenv(key, value)
		}
	}
}

// splitList parses a comma separated env list, trimming blanks.
func splitList(raw string) []string {
	var out []string
	for _, p := range strings.Split(raw, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
