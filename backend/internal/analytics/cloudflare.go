package analytics

// Cloudflare karşılaştırma katmanı: kendi ölçümümüzün yanına edge'in gördüğü
// gerçeği koyar (istek/tekil IP + RUM sayfa yüklemesi/ziyaret). Neden gerekli:
// 6 Eylül'de Cache Rule + bot filtresi sonrası RUM tek başına "insan" demiyor
// artık; iki kaynağı yan yana görmeden hangi sayının doğru olduğunu bilemiyoruz.
//
// Kurallar:
//   - YALNIZCA admin sorgusundan tetiklenir; kullanıcı istek yolunda asla.
//   - Sonuç Redis'te 1 saat cache'lenir (`rgg:cf:traffic:<days>`).
//   - Token yoksa/hata varsa panel çalışmaya DEVAM eder: cfAvailable=false +
//     cfError, kendi verimiz her koşulda döner.
//   - Zaman aşımı 10 sn (panel Cloudflare'i beklerken kilitlenmesin).

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"time"
)

const (
	cfEndpoint  = "https://api.cloudflare.com/client/v4/graphql"
	cfCacheTTL  = time.Hour
	cfCachePfx  = "rgg:cf:traffic:"
	cfTimeout   = 10 * time.Second
	cfMaxDays   = 31 // Cloudflare analytics sorgularında limit
	cfNoTokenTR = "CF_ANALYTICS_TOKEN yok"
)

// cfConfig — env'den gelir (main.go → SetCloudflare). Token boşsa katman kapalı.
type cfConfig struct {
	Token      string
	ZoneTag    string
	AccountTag string
}

// SetCloudflare, karşılaştırma katmanını yapılandırır. Token boşsa panel
// yalnızca kendi verimizi gösterir.
func (a *Analytics) SetCloudflare(token, zoneTag, accountTag string) {
	a.cf = cfConfig{Token: token, ZoneTag: zoneTag, AccountTag: accountTag}
}

// cfDay — gün başına Cloudflare karşılaştırma satırı.
type cfDay struct {
	Requests     int `json:"requests"`
	Uniques      int `json:"uniques"`
	RumPageloads int `json:"rumPageloads"`
	RumVisits    int `json:"rumVisits"`
}

// cloudflareTraffic, gün → CF satırı haritasını döner. Token yoksa (nil, hata)
// döner; çağıran hatayı cfError olarak taşır ve kendi verisini yine gösterir.
func (a *Analytics) cloudflareTraffic(ctx context.Context, days int) (map[string]cfDay, error) {
	if a.cf.Token == "" {
		return nil, errors.New(cfNoTokenTR)
	}
	if days > cfMaxDays {
		days = cfMaxDays
	}
	cacheKey := cfCachePfx + strconv.Itoa(days)

	var cached map[string]cfDay
	if err := a.getJSON(ctx, cacheKey, &cached); err == nil && cached != nil {
		return cached, nil
	}

	ctx, cancel := context.WithTimeout(ctx, cfTimeout)
	defer cancel()

	today := time.Now().UTC()
	from := today.AddDate(0, 0, -(days - 1)).Format(dayFmt)
	to := today.Format(dayFmt)

	out := map[string]cfDay{}
	var firstErr error

	// 1) Zone: HTTP istek/sayfa görüntüleme/tekil IP (bot dahil edge gerçeği)
	if a.cf.ZoneTag != "" {
		q := fmt.Sprintf(`{ viewer { zones(filter:{zoneTag:%q}) { httpRequests1dGroups(limit:%d, filter:{date_geq:%q,date_leq:%q}, orderBy:[date_ASC]) { dimensions{date} sum{requests pageViews} uniq{uniques} } } } }`,
			a.cf.ZoneTag, days, from, to)
		var resp struct {
			Viewer struct {
				Zones []struct {
					Groups []struct {
						Dimensions struct{ Date string } `json:"dimensions"`
						Sum        struct {
							Requests  int `json:"requests"`
							PageViews int `json:"pageViews"`
						} `json:"sum"`
						Uniq struct {
							Uniques int `json:"uniques"`
						} `json:"uniq"`
					} `json:"httpRequests1dGroups"`
				} `json:"zones"`
			} `json:"viewer"`
		}
		if err := a.cfQuery(ctx, q, &resp); err != nil {
			firstErr = err
		} else {
			for _, z := range resp.Viewer.Zones {
				for _, g := range z.Groups {
					row := out[g.Dimensions.Date]
					row.Requests = g.Sum.Requests
					row.Uniques = g.Uniq.Uniques
					out[g.Dimensions.Date] = row
				}
			}
		}
	}

	// 2) Account RUM: gerçek tarayıcıda çalışan beacon (JS-bot'lar dahil)
	if a.cf.AccountTag != "" {
		q := fmt.Sprintf(`{ viewer { accounts(filter:{accountTag:%q}) { rumPageloadEventsAdaptiveGroups(limit:%d, filter:{date_geq:%q,date_leq:%q}, orderBy:[date_ASC]) { dimensions{date} count sum{visits} } } } }`,
			a.cf.AccountTag, days, from, to)
		var resp struct {
			Viewer struct {
				Accounts []struct {
					Groups []struct {
						Dimensions struct{ Date string } `json:"dimensions"`
						Count      int                   `json:"count"`
						Sum        struct {
							Visits int `json:"visits"`
						} `json:"sum"`
					} `json:"rumPageloadEventsAdaptiveGroups"`
				} `json:"accounts"`
			} `json:"viewer"`
		}
		if err := a.cfQuery(ctx, q, &resp); err != nil {
			if firstErr == nil {
				firstErr = err
			}
		} else {
			for _, acc := range resp.Viewer.Accounts {
				for _, g := range acc.Groups {
					row := out[g.Dimensions.Date]
					row.RumPageloads = g.Count
					row.RumVisits = g.Sum.Visits
					out[g.Dimensions.Date] = row
				}
			}
		}
	}

	if len(out) == 0 {
		// Operatör sunucu log'undan haberdar olsun (yanlış/süresi dolmuş token
		// aksi hâlde yalnız panel açılınca fark edilir). Hatalı yanıt
		// cache'lenmediği için bu satır en çok panel yenileme sıklığında basılır.
		if firstErr != nil {
			log.Printf("analytics/cloudflare: %v", firstErr)
			return nil, firstErr
		}
		log.Printf("analytics/cloudflare: boş yanıt — token izinlerini kontrol et")
		return nil, errors.New("cloudflare: boş yanıt (izinler: Zone Analytics:Read + Account Analytics:Read)")
	}
	// Kısmi başarı da (iki sorgudan biri tutmuşsa) cache'lenir — saat başına
	// en çok 2 CF isteği. Panelde eksik kolon null görünür.
	_ = a.setJSON(ctx, cacheKey, out, cfCacheTTL)
	return out, nil
}

// cfQuery, Cloudflare GraphQL'e tek sorgu atar ve `data`'yı out'a çözer.
func (a *Analytics) cfQuery(ctx context.Context, query string, out any) error {
	body, err := json.Marshal(map[string]string{"query": query})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfEndpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+a.cf.Token)
	req.Header.Set("Content-Type", "application/json")

	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("cloudflare: HTTP %d", res.StatusCode)
	}
	var env struct {
		Data   json.RawMessage `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.NewDecoder(res.Body).Decode(&env); err != nil {
		return err
	}
	if len(env.Errors) > 0 {
		return fmt.Errorf("cloudflare: %s", env.Errors[0].Message)
	}
	if len(env.Data) == 0 {
		return errors.New("cloudflare: yanıtta data yok")
	}
	return json.Unmarshal(env.Data, out)
}

// --- küçük Redis JSON yardımcıları (storage.Cache'e bağlanmamak için) ---

func (a *Analytics) getJSON(ctx context.Context, key string, out any) error {
	b, err := a.rdb.Get(ctx, key).Bytes()
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (a *Analytics) setJSON(ctx context.Context, key string, v any, ttl time.Duration) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return a.rdb.Set(ctx, key, b, ttl).Err()
}
