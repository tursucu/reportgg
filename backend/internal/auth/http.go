// HTTP katmanı: oturum çerezi, istek bağlamı (ctx) ve Google yönlendirme
// uçları. GraphQL mutasyonları çerezi ctx'teki ResponseWriter üzerinden yazar
// (gqlgen resolver'ının http erişimi ancak böyle olur).
package auth

import (
	"context"
	"crypto/subtle"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// SessionCookie — çerez adı. Alt alan adları (member.report.gg) aynı oturumu
// görsün diye COOKIE_DOMAIN=".report.gg" verilir.
const SessionCookie = "rgg_session"
const stateCookie = "rgg_oauth_state"

type ctxKey int

const (
	ctxUser ctxKey = iota
	ctxToken
	ctxWriter
	ctxRequest
)

// CookieConfig — çerez davranışı (env: COOKIE_DOMAIN, COOKIE_SECURE).
type CookieConfig struct {
	Domain string
	Secure bool
}

// CookieConfigFromEnv: COOKIE_SECURE verilmezse SITE_URL https ise true.
func CookieConfigFromEnv(siteURL string) CookieConfig {
	secure := strings.HasPrefix(strings.ToLower(siteURL), "https://")
	switch strings.ToLower(os.Getenv("COOKIE_SECURE")) {
	case "true", "1", "on":
		secure = true
	case "false", "0", "off":
		secure = false
	}
	return CookieConfig{Domain: os.Getenv("COOKIE_DOMAIN"), Secure: secure}
}

// SetCookies wires the cookie policy used by SetSessionCookie/ClearSession.
func (s *Service) SetCookies(c CookieConfig) { s.cookies = c }

// Middleware resolves the session cookie into ctx and exposes the
// ResponseWriter so mutasyonlar çerez yazabilsin. Oturum yoksa istek anonim
// devam eder (hata DEĞİL) — public sorgular herkese açık.
func (s *Service) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := context.WithValue(r.Context(), ctxWriter, w)
		ctx = context.WithValue(ctx, ctxRequest, r)
		if c, err := r.Cookie(SessionCookie); err == nil && c.Value != "" {
			ctx = context.WithValue(ctx, ctxToken, c.Value)
			if u, err := s.SessionUser(ctx, c.Value); err == nil {
				ctx = context.WithValue(ctx, ctxUser, u)
			}
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// UserFrom returns the authenticated user of the request, if any.
func UserFrom(ctx context.Context) *User {
	u, _ := ctx.Value(ctxUser).(*User)
	return u
}

// TokenFrom returns the raw session token of the request, if any.
func TokenFrom(ctx context.Context) string {
	t, _ := ctx.Value(ctxToken).(string)
	return t
}

func writerFrom(ctx context.Context) http.ResponseWriter {
	w, _ := ctx.Value(ctxWriter).(http.ResponseWriter)
	return w
}

// RequestFrom: IP/UA gibi istek meta verisi için.
func RequestFrom(ctx context.Context) *http.Request {
	r, _ := ctx.Value(ctxRequest).(*http.Request)
	return r
}

// ClientIP: rate limit anahtarı. Cloudflare arkasında CF-Connecting-IP,
// yoksa X-Forwarded-For'un İLK girdisi, yoksa RemoteAddr.
func ClientIP(r *http.Request) string {
	if r == nil {
		return ""
	}
	if v := r.Header.Get("CF-Connecting-IP"); v != "" {
		return strings.TrimSpace(v)
	}
	if v := r.Header.Get("X-Forwarded-For"); v != "" {
		if i := strings.IndexByte(v, ','); i > 0 {
			return strings.TrimSpace(v[:i])
		}
		return strings.TrimSpace(v)
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// SetSessionCookie writes the session cookie for the current request.
func (s *Service) SetSessionCookie(ctx context.Context, token string) {
	w := writerFrom(ctx)
	if w == nil {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookie,
		Value:    token,
		Path:     "/",
		Domain:   s.cookies.Domain,
		Expires:  s.now().Add(SessionTTL),
		MaxAge:   int(SessionTTL / time.Second),
		HttpOnly: true,
		Secure:   s.cookies.Secure,
		// Lax: giriş sonrası Google'dan dönen üst-seviye GET yönlendirmesinde
		// çerez gider; üçüncü taraf POST'unda gitmez (CSRF freni).
		SameSite: http.SameSiteLaxMode,
	})
}

// ClearSessionCookie expires the cookie (logout).
func (s *Service) ClearSessionCookie(ctx context.Context) {
	w := writerFrom(ctx)
	if w == nil {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: SessionCookie, Value: "", Path: "/", Domain: s.cookies.Domain,
		Expires: time.Unix(0, 0), MaxAge: -1,
		HttpOnly: true, Secure: s.cookies.Secure, SameSite: http.SameSiteLaxMode,
	})
}

// Handler mounts /auth/google/start and /auth/google/callback. Public
// sunucuya "/auth/" ön ekiyle bağlanır (bkz. cmd/server/main.go).
func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/auth/google/start", s.googleStart)
	mux.HandleFunc("/auth/google/callback", s.googleCallback)
	return mux
}

func (s *Service) googleStart(w http.ResponseWriter, r *http.Request) {
	if !s.google.Enabled() {
		// Yapılandırma gelmeden buton görünmemeli; yine de dürüst cevap ver.
		http.Error(w, "google oauth is not configured", http.StatusServiceUnavailable)
		return
	}
	state, _ := newToken()
	next := SafeNext(r.URL.Query().Get("next"))
	http.SetCookie(w, &http.Cookie{
		Name: stateCookie, Value: state + "|" + next, Path: "/",
		Domain: s.cookies.Domain, MaxAge: 600,
		HttpOnly: true, Secure: s.cookies.Secure, SameSite: http.SameSiteLaxMode,
	})
	u, err := s.AuthURL(state)
	if err != nil {
		http.Error(w, "google oauth is not configured", http.StatusServiceUnavailable)
		return
	}
	http.Redirect(w, r, u, http.StatusFound)
}

func (s *Service) googleCallback(w http.ResponseWriter, r *http.Request) {
	next := "/"
	fail := func(reason string) {
		log.Printf("auth/google: callback reddedildi (%s)", reason)
		http.Redirect(w, r, s.siteURL+"/accounts/login?error=oauth", http.StatusFound)
	}
	c, err := r.Cookie(stateCookie)
	if err != nil || c.Value == "" {
		fail("state çerezi yok")
		return
	}
	// Tek kullanımlık: state çerezini hemen düşür.
	http.SetCookie(w, &http.Cookie{
		Name: stateCookie, Value: "", Path: "/", Domain: s.cookies.Domain,
		MaxAge: -1, HttpOnly: true, Secure: s.cookies.Secure, SameSite: http.SameSiteLaxMode,
	})
	want, rest, _ := strings.Cut(c.Value, "|")
	if rest != "" {
		next = SafeNext(rest)
	}
	got := r.URL.Query().Get("state")
	if subtle.ConstantTimeCompare([]byte(want), []byte(got)) != 1 {
		fail("state uyuşmadı")
		return
	}
	if e := r.URL.Query().Get("error"); e != "" {
		fail("google hatası: " + e)
		return
	}
	gi, err := s.Exchange(r.Context(), r.URL.Query().Get("code"))
	if err != nil {
		fail(err.Error())
		return
	}
	_, token, err := s.LoginWithGoogle(r.Context(), gi, ClientIP(r), r.UserAgent())
	if err != nil {
		fail(err.Error())
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: SessionCookie, Value: token, Path: "/", Domain: s.cookies.Domain,
		Expires: s.now().Add(SessionTTL), MaxAge: int(SessionTTL / time.Second),
		HttpOnly: true, Secure: s.cookies.Secure, SameSite: http.SameSiteLaxMode,
	})
	http.Redirect(w, r, s.siteURL+next, http.StatusFound)
}

// SafeNext: açık yönlendirme (open redirect) koruması — yalnız kendi
// sitemizdeki mutlak YOL kabul edilir. "//evil.com" ve "https://evil.com"
// reddedilir, "/" döner.
func SafeNext(p string) string {
	if p == "" || !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") {
		return "/"
	}
	if u, err := url.Parse(p); err != nil || u.Host != "" || u.Scheme != "" {
		return "/"
	}
	return p
}
