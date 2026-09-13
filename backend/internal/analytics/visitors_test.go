package analytics

// Birim testler (Redis/Mongo gerektirmez) + canlı sayım doğrulaması.
// Canlı test Redis + Mongo ister ve şöyle koşar:
//
//	ANALYTICS_VERIFY=1 go test ./internal/analytics -run TestLive -v
//
// Canlı test GEÇİCİ Mongo veritabanı (reportgg_antest_<zaman>) ve AYRI Redis
// DB'si (9) kullanır; dev sayaçlarına dokunmaz.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func TestIsBotUA(t *testing.T) {
	bots := []string{
		"",
		"Googlebot/2.1 (+http://www.google.com/bot.html)",
		"Mozilla/5.0 (compatible; bingbot/2.0)",
		"Mozilla/5.0 (compatible; SemrushBot/7~bl)",
		"python-requests/2.31.0",
		"curl/8.4.0",
		"Wget/1.21",
		"HeadlessChrome/120.0.0.0",
		"Mozilla/5.0 ... Preview/1.0", // link önizlemesi
		"Go-http-client/1.1",
		"Applebot/0.1",
	}
	for _, ua := range bots {
		if !IsBotUA(ua) {
			t.Errorf("bot sayılmalıydı: %q", ua)
		}
	}
	humans := []string{
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:129.0) Gecko/20100101 Firefox/129.0",
	}
	for _, ua := range humans {
		if IsBotUA(ua) {
			t.Errorf("insan sayılmalıydı: %q", ua)
		}
	}
}

func TestCountablePath(t *testing.T) {
	for _, p := range []string{"", "/admin", "/admin/users"} {
		if countablePath(p) {
			t.Errorf("sayılmamalıydı: %q", p)
		}
	}
	for _, p := range []string{"/", "/tr/champions", "/lol/dna"} {
		if !countablePath(p) {
			t.Errorf("sayılmalıydı: %q", p)
		}
	}
}

func TestClientIPPrecedence(t *testing.T) {
	mk := func(headers map[string]string, remote string) *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/events", nil)
		r.RemoteAddr = remote
		for k, v := range headers {
			r.Header.Set(k, v)
		}
		return r
	}
	cases := []struct {
		name string
		req  *http.Request
		want string
	}{
		{"cf kazanır", mk(map[string]string{
			"CF-Connecting-IP": "1.2.3.4", "X-Forwarded-For": "9.9.9.9",
		}, "127.0.0.1:5555"), "1.2.3.4"},
		{"xff ilk değer", mk(map[string]string{
			"X-Forwarded-For": "5.6.7.8, 10.0.0.1, 172.16.0.9",
		}, "127.0.0.1:5555"), "5.6.7.8"},
		{"boş xff → remoteAddr", mk(map[string]string{
			"X-Forwarded-For": "",
		}, "203.0.113.7:44321"), "203.0.113.7"},
		{"başlık yok", mk(nil, "203.0.113.9:1234"), "203.0.113.9"},
	}
	for _, c := range cases {
		if got := clientIP(c.req); got != c.want {
			t.Errorf("%s: clientIP=%q, beklenen %q", c.name, got, c.want)
		}
	}
}

func TestVisitorHashIsSaltedAndStable(t *testing.T) {
	const ip, ua = "1.2.3.4", "Mozilla/5.0 (Macintosh) Chrome/128"
	a := visitorHash("salt-bugun", ip, ua)
	if a != visitorHash("salt-bugun", ip, ua) {
		t.Fatal("aynı gün + aynı istemci aynı özeti vermeli")
	}
	if len(a) != 64 {
		t.Fatalf("sha-256 hex 64 karakter olmalı, %d geldi", len(a))
	}
	// Gün dönünce tuz değişir → dünün özeti bugünle ilişkilendirilemez.
	if a == visitorHash("salt-yarin", ip, ua) {
		t.Fatal("tuz değişince özet de değişmeli (kimlik kalıcı olmamalı)")
	}
	// Farklı istemci farklı özet.
	if a == visitorHash("salt-bugun", "1.2.3.5", ua) {
		t.Fatal("farklı IP farklı özet vermeli")
	}
	if strings.Contains(a, ip) {
		t.Fatal("özet ham IP taşımamalı")
	}
}

// --- canlı: HLL sayımı uçtan uca (hit → visitors/pageviews) ---

func liveAnalytics(t *testing.T) (*Analytics, func()) {
	t.Helper()
	if os.Getenv("ANALYTICS_VERIFY") == "" {
		t.Skip("ANALYTICS_VERIFY boş — canlı Redis/Mongo sayım testi atlandı")
	}
	uri := os.Getenv("MONGO_URI")
	if uri == "" {
		uri = "mongodb://localhost:27017"
	}
	addr := os.Getenv("REDIS_ADDR")
	if addr == "" {
		addr = "localhost:6379"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cl, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		t.Fatalf("mongo connect: %v", err)
	}
	if err := cl.Ping(ctx, nil); err != nil {
		t.Fatalf("mongo ping: %v", err)
	}
	name := fmt.Sprintf("reportgg_antest_%d", time.Now().UnixNano())
	db := cl.Database(name)
	a, err := New(addr, db)
	if err != nil {
		t.Fatalf("analytics.New: %v", err)
	}
	// İzolasyon: dev sayaçları DB 0'da yaşar, test DB 9'a yazar.
	a.rdb = redis.NewClient(&redis.Options{Addr: addr, DB: 9})
	if err := a.rdb.Ping(ctx).Err(); err != nil {
		t.Fatalf("redis ping: %v", err)
	}
	day := time.Now().UTC().Format(dayFmt)
	keys := []string{visPrefix + day, saltPrefix + day, cfCachePfx + "1"}
	a.rdb.Del(ctx, keys...)

	return a, func() {
		bg := context.Background()
		a.rdb.Del(bg, keys...)
		_ = a.rdb.Close()
		_ = db.Drop(bg)
		_ = cl.Disconnect(bg)
	}
}

func TestLiveHitCounting(t *testing.T) {
	a, done := liveAnalytics(t)
	defer done()

	h := a.Handler()
	post := func(ua, ip, path string) int {
		body, _ := json.Marshal(map[string]string{"type": "hit", "path": path})
		r := httptest.NewRequest(http.MethodPost, "/events", strings.NewReader(string(body)))
		r.Header.Set("User-Agent", ua)
		r.Header.Set("X-Forwarded-For", ip)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	const human = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36"

	// 3 farklı ziyaretçi, biri iki sayfa gezdi → visitors 3, pageviews 4
	if code := post(human, "1.1.1.1", "/"); code != http.StatusNoContent {
		t.Fatalf("hit 204 dönmeliydi, %d geldi", code)
	}
	post(human, "1.1.1.1", "/champions")
	post(human, "2.2.2.2", "/")
	post(human, "3.3.3.3", "/tr/lol/dna")

	// Sayılmayanlar: bot UA + /admin yolu (ikisi de 204 döner — sızdırmayız)
	if code := post("Googlebot/2.1", "4.4.4.4", "/"); code != http.StatusNoContent {
		t.Fatalf("bot isteği de 204 dönmeli, %d geldi", code)
	}
	post(human, "5.5.5.5", "/admin/users")

	// sessionId'siz pageview (eski tip) hâlâ 400 — davranış korunuyor
	badBody := `{"type":"pageview","path":"/"}`
	r := httptest.NewRequest(http.MethodPost, "/events", strings.NewReader(badBody))
	r.Header.Set("User-Agent", human)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("sessionId'siz pageview 400 olmalı, %d geldi", w.Code)
	}

	rep, err := a.Traffic(context.Background(), 1)
	if err != nil {
		t.Fatalf("Traffic: %v", err)
	}
	if len(rep.Days) != 1 {
		t.Fatalf("1 gün beklendi, %d geldi", len(rep.Days))
	}
	d := rep.Days[0]
	if d.Visitors != 3 {
		t.Errorf("visitors=%d, beklenen 3 (bot ve /admin sayılmamalı)", d.Visitors)
	}
	if d.Pageviews != 4 {
		t.Errorf("pageviews=%d, beklenen 4", d.Pageviews)
	}
	if rep.MonthVisitors != 3 {
		t.Errorf("monthVisitors=%d, beklenen 3", rep.MonthVisitors)
	}
	if rep.MonthPageviews != 4 {
		t.Errorf("monthPageviews=%d, beklenen 4", rep.MonthPageviews)
	}
	// CF token'ı olmayan ortamda panel yine çalışır.
	if a.cf.Token == "" {
		if rep.CFAvailable {
			t.Error("token yokken cfAvailable true olmamalı")
		}
		if rep.CFError == "" {
			t.Error("token yokken cfError dolu olmalı")
		}
	}
}
