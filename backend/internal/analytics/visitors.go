package analytics

// ONAY GEREKTİRMEYEN ZİYARETÇİ SAYIMI (Plausible modeli, 2026-09-14).
//
// Sorun: mevcut beacon (`pageview`/`heartbeat`, sessionId'li) YALNIZCA çerez
// onayı verenlerde çalışıyordu → günde ~37 olay sayarken Cloudflare RUM ~300
// sayfa yüklemesi görüyordu. Kendi panelimizde gerçek sayıyı istiyoruz.
//
// Çözüm: `{"type":"hit","path":"/..."}` olayı — sessionId YOK, çerez YOK,
// kalıcı kimlik YOK. Ziyaretçi ayrımı GÜNLÜK DÖNEN TUZLA yapılır:
//
//	visitorID = SHA-256( günlük_tuz | istemci_IP | User-Agent )
//
//   - Tuz Redis'te yaşar (`rgg:vis:salt:YYYY-MM-DD`, TTL 48 sa) ve gün
//     dönünce ÇÖPE gider → dünün özeti bugünün özetiyle ilişkilendirilemez,
//     geriye dönük bir kimlik kurulamaz (GDPR/ePrivacy'de onaysız sayımın
//     dayanağı budur; aynı desen Plausible/Fathom).
//   - Özet HİÇBİR YERE ham yazılmaz: doğrudan HyperLogLog'a (`rgg:vis:<gün>`)
//     eklenir. HLL yalnız KARDİNALİTE tutar, üyeleri saklamaz → "bu IP siteye
//     girdi mi" sorusu veriden CEVAPLANAMAZ.
//   - Sayfa görüntüleme sayacı Mongo `web_daily` (gün başına tek belge).
//
// Okuma yolunda Redis FLUSHALL'a karşı dayanıklılık: geçmiş günlerin HLL
// sayımı okuma anında `web_daily.visitors`'a sabitlenir (Traffic içindeki
// BulkWrite). Ayrı bir cron/saatlik göreve gerek YOK — panel her açıldığında
// dünü mühürler; HLL kaybolursa okuma sabitlenmiş değere düşer.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

const (
	saltPrefix = "rgg:vis:salt:" // günlük tuz (TTL 48 sa — gün dönünce ölür)
	visPrefix  = "rgg:vis:"      // HLL: rgg:vis:YYYY-MM-DD
	visTTL     = 400 * 24 * time.Hour
	saltTTL    = 48 * time.Hour
	dayFmt     = "2006-01-02"
)

// botUA: sayılmayan istemciler. Cloudflare Bot Fight Mode zaten çoğunu
// kesiyor; bu ikinci savunma hattı (JS çalıştıran scraper'lar RUM'da "insan"
// görünüyor — 2026-08-29 ölçümü).
var botUA = regexp.MustCompile(`(?i)bot|crawl|spider|slurp|preview|headless|python|curl|wget|http`)

// IsBotUA, User-Agent'a göre isteğin sayılıp sayılmayacağını söyler.
// Boş UA da bot sayılır (gerçek tarayıcı her zaman UA gönderir).
func IsBotUA(ua string) bool {
	ua = strings.TrimSpace(ua)
	return ua == "" || botUA.MatchString(ua)
}

// countablePath: /admin altı panel gezintisi trafik sayılmaz.
func countablePath(path string) bool {
	return path != "" && !strings.HasPrefix(path, "/admin")
}

// clientIP: Cloudflare → Next proxy → backend zinciri. Next `/api/events`
// rotası user-agent + x-forwarded-for başlıklarını aynen taşır.
// (auth.ClientIP ile aynı sıra; analytics paketi üyelik paketine bağlanmasın
// diye kopyalandı — davranış değişirse ikisini birlikte güncelle.)
func clientIP(r *http.Request) string {
	if v := r.Header.Get("CF-Connecting-IP"); v != "" {
		return strings.TrimSpace(v)
	}
	if v := r.Header.Get("X-Forwarded-For"); v != "" {
		if i := strings.IndexByte(v, ','); i > 0 {
			return strings.TrimSpace(v[:i])
		}
		if v = strings.TrimSpace(v); v != "" {
			return v
		}
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// saltCache: aynı günün tuzunu her istek için Redis'ten çekmemek için.
type saltCache struct {
	mu   sync.Mutex
	day  string
	salt string
}

// dailySalt, gün için tuzu döner; yoksa rastgele üretir (SETNX — yarış
// durumunda ilk yazan kazanır, ikinci okuyan onun değerini alır).
func (a *Analytics) dailySalt(ctx context.Context, day string) (string, error) {
	a.salt.mu.Lock()
	if a.salt.day == day && a.salt.salt != "" {
		s := a.salt.salt
		a.salt.mu.Unlock()
		return s, nil
	}
	a.salt.mu.Unlock()

	key := saltPrefix + day
	s, err := a.rdb.Get(ctx, key).Result()
	if err == redis.Nil {
		buf := make([]byte, 32)
		if _, err := rand.Read(buf); err != nil {
			return "", err
		}
		fresh := hex.EncodeToString(buf)
		if err := a.rdb.SetArgs(ctx, key, fresh, redis.SetArgs{Mode: "NX", TTL: saltTTL}).Err(); err != nil && err != redis.Nil {
			return "", err
		}
		// NX kaybettiysek kazananın değerini oku.
		if s, err = a.rdb.Get(ctx, key).Result(); err != nil {
			return "", err
		}
	} else if err != nil {
		return "", err
	}

	a.salt.mu.Lock()
	a.salt.day, a.salt.salt = day, s
	a.salt.mu.Unlock()
	return s, nil
}

// visitorHash: günlük tuzla anahtarlanmış, geri döndürülemez ziyaretçi özeti.
func visitorHash(salt, ip, ua string) string {
	h := sha256.Sum256([]byte(salt + "|" + ip + "|" + ua))
	return hex.EncodeToString(h[:])
}

// recordHit, onaysız sayımın tek yazma yolu: HLL'e benzersiz ziyaretçi +
// web_daily'ye sayfa görüntüleme. Bot/panel istekleri sessizce düşer
// (istemciye yine 204 döner — sayılıp sayılmadığını sızdırmayız).
func (a *Analytics) recordHit(ctx context.Context, r *http.Request, path string) {
	ua := r.UserAgent()
	if IsBotUA(ua) || !countablePath(path) {
		return
	}
	now := time.Now().UTC()
	day := now.Format(dayFmt)

	salt, err := a.dailySalt(ctx, day)
	if err != nil {
		return // tuz yoksa sayma (ham IP'yi asla yedek anahtar yapmayız)
	}
	id := visitorHash(salt, clientIP(r), ua)

	pipe := a.rdb.Pipeline()
	pipe.PFAdd(ctx, visPrefix+day, id)
	pipe.Expire(ctx, visPrefix+day, visTTL)
	_, _ = pipe.Exec(ctx)

	a.daily.UpdateByID(ctx, day,
		bson.M{"$inc": bson.M{"pageviews": 1}},
		options.Update().SetUpsert(true))
}

// --- admin okuma yolu ---

// TrafficDay — panelin gün satırı. CF alanları token yoksa nil kalır.
type TrafficDay struct {
	Date      string
	Visitors  int
	Pageviews int
	Sessions  int

	CFRequests     *int
	CFUniques      *int
	CFRumPageloads *int
	CFRumVisits    *int
}

// TrafficReport — kendi ölçümümüz + (varsa) Cloudflare karşılaştırması.
type TrafficReport struct {
	Days           []TrafficDay
	MonthVisitors  int
	MonthPageviews int
	CFAvailable    bool
	CFError        string
}

// Traffic, son `days` günün trafiğini döner (bugün dahil, eskiden yeniye).
// Kendi verimiz her koşulda döner; Cloudflare karşılaştırması best-effort.
func (a *Analytics) Traffic(ctx context.Context, days int) (*TrafficReport, error) {
	if days <= 0 {
		days = 30
	}
	if days > 90 {
		days = 90
	}
	today := time.Now().UTC()
	dayKeys := make([]string, days)
	for i := 0; i < days; i++ {
		dayKeys[i] = today.AddDate(0, 0, -(days - 1 - i)).Format(dayFmt)
	}

	// 1) benzersiz ziyaretçi: gün başına PFCOUNT (tek pipeline)
	pipe := a.rdb.Pipeline()
	cmds := make([]*redis.IntCmd, days)
	for i, d := range dayKeys {
		cmds[i] = pipe.PFCount(ctx, visPrefix+d)
	}
	_, _ = pipe.Exec(ctx) // eksik anahtar 0 döner; hata gün bazında yutulur

	// 2) sayfa görüntüleme + (varsa) sabitlenmiş ziyaretçi: web_daily
	pv := map[string]int{}
	storedVis := map[string]int{}
	cur, err := a.daily.Find(ctx, bson.M{"_id": bson.M{"$gte": dayKeys[0], "$lte": dayKeys[days-1]}})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Day       string `bson:"_id"`
		Pageviews int    `bson:"pageviews"`
		Visitors  int    `bson:"visitors"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	for _, r := range rows {
		pv[r.Day] = r.Pageviews
		storedVis[r.Day] = r.Visitors
	}

	// 3) onaylı oturumlar (eski beacon) — karşılaştırma kolonu
	sess, err := a.sessionsPerDay(ctx, dayKeys[0])
	if err != nil {
		return nil, err
	}

	out := &TrafficReport{Days: make([]TrafficDay, days)}
	todayKey := today.Format(dayFmt)
	var persist []mongo.WriteModel
	for i, d := range dayKeys {
		vis := 0
		if cmds[i].Err() == nil {
			vis = int(cmds[i].Val())
		}
		// HLL kaybolmuşsa (Redis FLUSHALL / TTL) sabitlenmiş değere düş.
		if vis == 0 && storedVis[d] > 0 {
			vis = storedVis[d]
		} else if d != todayKey && vis > 0 && vis != storedVis[d] {
			persist = append(persist, mongo.NewUpdateOneModel().
				SetFilter(bson.M{"_id": d}).
				SetUpdate(bson.M{"$set": bson.M{"visitors": vis}}).
				SetUpsert(true))
		}
		out.Days[i] = TrafficDay{Date: d, Visitors: vis, Pageviews: pv[d], Sessions: sess[d]}
	}
	if len(persist) > 0 {
		_, _ = a.daily.BulkWrite(ctx, persist, options.BulkWrite().SetOrdered(false))
	}

	// Aylık benzersiz: gün HLL'lerinin BİRLEŞİMİ (PFCOUNT çok anahtarla
	// birleşimi hesaplar — toplama yapmak aynı ziyaretçiyi günlerce sayardı).
	monthKeys := make([]string, 0, 30)
	for i := 0; i < 30; i++ {
		monthKeys = append(monthKeys, visPrefix+today.AddDate(0, 0, -i).Format(dayFmt))
	}
	if n, err := a.rdb.PFCount(ctx, monthKeys...).Result(); err == nil {
		out.MonthVisitors = int(n)
	}
	// Aylık sayfa görüntüleme de pencereden BAĞIMSIZ son 30 gün — panel iki
	// sayıyı yan yana "aylık" diye gösteriyor; 7 günlük pencerede 7 günlük
	// toplam vermek yanıltıcıydı (QA 2026-09-14).
	monthCur, err := a.daily.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"_id": bson.M{"$gte": monthKeys[len(monthKeys)-1]}}}},
		{{Key: "$group", Value: bson.M{"_id": nil, "pv": bson.M{"$sum": "$pageviews"}}}},
	})
	if err == nil {
		var agg []struct {
			PV int `bson:"pv"`
		}
		if err := monthCur.All(ctx, &agg); err == nil && len(agg) > 0 {
			out.MonthPageviews = agg[0].PV
		}
	}

	// Cloudflare karşılaştırması (best-effort, 1 sa cache)
	cf, cfErr := a.cloudflareTraffic(ctx, days)
	if cfErr != nil {
		out.CFError = cfErr.Error()
	} else if cf != nil {
		out.CFAvailable = true
		for i, d := range out.Days {
			if row, ok := cf[d.Date]; ok {
				out.Days[i].CFRequests = intPtr(row.Requests)
				out.Days[i].CFUniques = intPtr(row.Uniques)
				out.Days[i].CFRumPageloads = intPtr(row.RumPageloads)
				out.Days[i].CFRumVisits = intPtr(row.RumVisits)
			}
		}
	}
	return out, nil
}

func intPtr(v int) *int { return &v }

// sessionsPerDay, eski (onaylı) beacon oturumlarını lastSeen gününe göre sayar.
func (a *Analytics) sessionsPerDay(ctx context.Context, sinceDay string) (map[string]int, error) {
	since, err := time.Parse(dayFmt, sinceDay)
	if err != nil {
		return nil, err
	}
	cur, err := a.sessions.Aggregate(ctx, mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"lastSeen": bson.M{"$gte": since}}}},
		{{Key: "$group", Value: bson.M{
			// DİKKAT: $dateToString Mongo biçimi ister (%Y-%m-%d), Go layout'u
			// DEĞİL — dayFmt geçirmek her satıra "2006-01-02" yazdırıyordu
			// (sessions kolonu hep 0 görünüyordu, curl'de yakalandı).
			"_id": bson.M{"$dateToString": bson.M{
				"format": "%Y-%m-%d", "date": "$lastSeen", "timezone": "UTC",
			}},
			"n": bson.M{"$sum": 1},
		}}},
	})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Day string `bson:"_id"`
		N   int    `bson:"n"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	out := make(map[string]int, len(rows))
	for _, r := range rows {
		out[r.Day] = r.N
	}
	return out, nil
}
