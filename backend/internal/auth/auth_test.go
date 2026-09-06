package auth

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestValidEmail(t *testing.T) {
	ok := []string{"a@b.co", "Mehmet.Tursucu@Report.gg", "foo+tag@sub.domain.com"}
	// Not: baştaki/sondaki boşluk NormalizeEmail'de kırpılır (kayıt yolu da
	// aynı normalizasyondan geçtiği için tutarlı) — bu yüzden geçerli sayılır.
	bad := []string{"", "a@b", "no-at.example.com", "a b@c.com", "<a@b.com>",
		"a@@b.com", strings.Repeat("x", 250) + "@b.com"}
	for _, e := range ok {
		if !ValidEmail(e) {
			t.Errorf("ValidEmail(%q) = false, geçerli olmalıydı", e)
		}
	}
	for _, e := range bad {
		if ValidEmail(e) {
			t.Errorf("ValidEmail(%q) = true, reddedilmeliydi", e)
		}
	}
}

func TestNormalizeEmailIsIdempotent(t *testing.T) {
	got := NormalizeEmail("  Mehmet@Report.GG ")
	if got != "mehmet@report.gg" {
		t.Fatalf("normalize = %q", got)
	}
	if NormalizeEmail(got) != got {
		t.Fatal("normalize idempotent değil")
	}
}

func TestValidPassword(t *testing.T) {
	if ValidPassword("1234567") {
		t.Error("7 karakter kabul edildi")
	}
	if !ValidPassword("12345678") {
		t.Error("8 karakter reddedildi")
	}
	if !ValidPassword(strings.Repeat("a", 128)) {
		t.Error("128 karakter reddedildi")
	}
	// bcrypt 72 bayttan sonrasını yok sayar; sessizce kesmek yerine reddet.
	if ValidPassword(strings.Repeat("a", 129)) {
		t.Error("129 karakter kabul edildi — bcrypt sessiz kesme riski")
	}
}

func TestPasswordHashRoundTrip(t *testing.T) {
	h, err := HashPassword("dogru-sifre-123")
	if err != nil {
		t.Fatal(err)
	}
	if h == "dogru-sifre-123" || len(h) < 50 {
		t.Fatalf("hash düz metin gibi görünüyor: %q", h)
	}
	if !CheckPassword(h, "dogru-sifre-123") {
		t.Error("doğru şifre reddedildi")
	}
	if CheckPassword(h, "yanlis-sifre-123") {
		t.Error("yanlış şifre kabul edildi")
	}
	h2, _ := HashPassword("dogru-sifre-123")
	if h == h2 {
		t.Error("aynı şifre aynı hash'i verdi — tuz yok")
	}
}

func TestTokenHashing(t *testing.T) {
	raw, hash := newToken()
	if len(raw) < 40 {
		t.Fatalf("token çok kısa: %d", len(raw))
	}
	if strings.Contains(hash, raw) || hash == raw {
		t.Fatal("özet ham token'ı içeriyor")
	}
	if HashToken(raw) != hash {
		t.Fatal("HashToken deterministik değil")
	}
	raw2, _ := newToken()
	if raw == raw2 {
		t.Fatal("iki token aynı çıktı")
	}
}

func TestSafeNextBlocksOpenRedirect(t *testing.T) {
	cases := map[string]string{
		"":                    "/",
		"/lol/profile/tr1":    "/lol/profile/tr1",
		"//evil.com":          "/",
		"https://evil.com":    "/",
		"http://evil.com/x":   "/",
		"javascript:alert(1)": "/",
		"lol/champions":       "/",
	}
	for in, want := range cases {
		if got := SafeNext(in); got != want {
			t.Errorf("SafeNext(%q) = %q, beklenen %q", in, got, want)
		}
	}
}

func TestPickIconNeverMatchesCurrent(t *testing.T) {
	inPool := func(v int) bool {
		for _, c := range claimIcons {
			if c == v {
				return true
			}
		}
		return false
	}
	for _, cur := range []int{0, 5, 28, 9999} {
		for i := 0; i < 200; i++ {
			got := pickIcon(cur)
			if got == cur {
				t.Fatalf("pickIcon(%d) mevcut simgeyi döndü", cur)
			}
			if !inPool(got) {
				t.Fatalf("pickIcon(%d) = %d havuz dışında", cur, got)
			}
		}
	}
}

func TestClientIPPrecedence(t *testing.T) {
	r, _ := http.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.1:5555"
	if got := ClientIP(r); got != "10.0.0.1" {
		t.Errorf("RemoteAddr → %q", got)
	}
	r.Header.Set("X-Forwarded-For", "203.0.113.9, 70.41.3.18")
	if got := ClientIP(r); got != "203.0.113.9" {
		t.Errorf("XFF → %q", got)
	}
	r.Header.Set("CF-Connecting-IP", "198.51.100.7")
	if got := ClientIP(r); got != "198.51.100.7" {
		t.Errorf("CF → %q", got)
	}
}

func TestBuildMessageStripsHeaderInjection(t *testing.T) {
	msg := buildMessage("report.gg <contact@report.gg>", "victim@example.com",
		"Merhaba\r\nBcc: attacker@evil.com", "gövde")
	// Enjeksiyon = YENİ bir başlık satırı doğması. Satır sonları temizlendiği
	// için "Bcc:" metni Subject'in İÇİNDE kalır, kendi satırına çıkamaz.
	if strings.Contains(msg, "\r\nBcc:") {
		t.Fatal("konu satırından başlık enjeksiyonu geçti")
	}
	if !strings.Contains(msg, "Subject: Merhaba  Bcc: attacker@evil.com\r\n") {
		t.Fatalf("konu temizlenmedi:\n%s", msg)
	}
}

// --- Google id_token ayrıştırma ---

func mkIDToken(t *testing.T, claims map[string]any) string {
	t.Helper()
	b, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	enc := base64.RawURLEncoding.EncodeToString
	return enc([]byte(`{"alg":"RS256"}`)) + "." + enc(b) + ".signature"
}

func TestParseIDToken(t *testing.T) {
	now := time.Unix(1_780_000_000, 0)
	base := map[string]any{
		"iss": "https://accounts.google.com", "aud": "client-123",
		"sub": "google-sub-1", "email": "Player@Gmail.com",
		"email_verified": true, "name": "Player", "exp": now.Add(time.Hour).Unix(),
	}
	gi, err := ParseIDToken(mkIDToken(t, base), "client-123", now)
	if err != nil {
		t.Fatalf("geçerli token reddedildi: %v", err)
	}
	if gi.Sub != "google-sub-1" || gi.Email != "player@gmail.com" || !gi.EmailVerified {
		t.Fatalf("kimlik yanlış çözüldü: %+v", gi)
	}

	bad := []struct {
		name  string
		mut   func(m map[string]any)
		token string
	}{
		{name: "yanlış aud", mut: func(m map[string]any) { m["aud"] = "baska-client" }},
		{name: "yanlış iss", mut: func(m map[string]any) { m["iss"] = "https://evil.example" }},
		{name: "süresi geçmiş", mut: func(m map[string]any) { m["exp"] = now.Add(-time.Hour).Unix() }},
		{name: "doğrulanmamış e-posta", mut: func(m map[string]any) { m["email_verified"] = false }},
		{name: "e-postasız", mut: func(m map[string]any) { delete(m, "email") }},
		{name: "sub'suz", mut: func(m map[string]any) { delete(m, "sub") }},
		{name: "bozuk jwt", token: "not-a-jwt"},
	}
	for _, c := range bad {
		tok := c.token
		if tok == "" {
			m := map[string]any{}
			for k, v := range base {
				m[k] = v
			}
			c.mut(m)
			tok = mkIDToken(t, m)
		}
		if _, err := ParseIDToken(tok, "client-123", now); err == nil {
			t.Errorf("%s: token kabul edildi, reddedilmeliydi", c.name)
		}
	}

	// aud dizi olarak da gelebilir (JWT spec).
	arr := map[string]any{}
	for k, v := range base {
		arr[k] = v
	}
	arr["aud"] = []string{"other", "client-123"}
	if _, err := ParseIDToken(mkIDToken(t, arr), "client-123", now); err != nil {
		t.Errorf("dizi aud reddedildi: %v", err)
	}
}

func TestGoogleDisabledWithoutConfig(t *testing.T) {
	var g GoogleConfig
	if g.Enabled() {
		t.Fatal("boş yapılandırma aktif göründü")
	}
	g = GoogleConfig{ClientID: "a", ClientSecret: "b"}
	if g.Enabled() {
		t.Fatal("redirect URL olmadan aktif göründü")
	}
	g.RedirectURL = "https://member.report.gg/auth/google/callback"
	if !g.Enabled() {
		t.Fatal("tam yapılandırma kapalı göründü")
	}
}

func TestCookieSecureDefaultsFromSiteURL(t *testing.T) {
	t.Setenv("COOKIE_SECURE", "")
	if CookieConfigFromEnv("https://report.gg").Secure != true {
		t.Error("https site için Secure=false")
	}
	if CookieConfigFromEnv("http://localhost:3000").Secure != false {
		t.Error("localhost için Secure=true (dev'de çerez hiç yazılmazdı)")
	}
	t.Setenv("COOKIE_SECURE", "true")
	if !CookieConfigFromEnv("http://localhost:3000").Secure {
		t.Error("COOKIE_SECURE=true geçersiz kaldı")
	}
}

// --- Google kod→jeton değişimi (sahte uç noktayla) ---

func TestGoogleExchange(t *testing.T) {
	now := time.Now()
	idTok := mkIDToken(t, map[string]any{
		"iss": "https://accounts.google.com", "aud": "client-abc",
		"sub": "sub-xyz", "email": "user@gmail.com", "email_verified": true,
		"name": "User", "exp": now.Add(time.Hour).Unix(),
	})
	var gotForm url.Values
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		gotForm = r.PostForm
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"access_token":"at","id_token":%q}`, idTok)
	}))
	defer srv.Close()
	t.Setenv("GOOGLE_TOKEN_ENDPOINT", srv.URL)

	s := &Service{now: time.Now, google: GoogleConfig{
		ClientID: "client-abc", ClientSecret: "secret", RedirectURL: "https://member.report.gg/auth/google/callback",
	}}
	gi, err := s.Exchange(context.Background(), "code-123")
	if err != nil {
		t.Fatalf("exchange: %v", err)
	}
	if gi.Sub != "sub-xyz" || gi.Email != "user@gmail.com" {
		t.Fatalf("kimlik yanlış: %+v", gi)
	}
	if gotForm.Get("code") != "code-123" || gotForm.Get("grant_type") != "authorization_code" {
		t.Fatalf("token isteği yanlış: %v", gotForm)
	}
	if gotForm.Get("client_secret") != "secret" {
		t.Fatal("client_secret gönderilmedi")
	}

	// Başka bir istemciye ait id_token reddedilmeli (aud kontrolü).
	s.google.ClientID = "baska-client"
	if _, err := s.Exchange(context.Background(), "code-123"); err == nil {
		t.Fatal("yabancı aud kabul edildi")
	}
}

func TestGoogleExchangeDisabled(t *testing.T) {
	s := &Service{now: time.Now}
	if _, err := s.Exchange(context.Background(), "code"); err != ErrGoogleDisabled {
		t.Fatalf("yapılandırmasız değişim = %v", err)
	}
}

func TestGoogleCallbackRejectsBadState(t *testing.T) {
	s := &Service{now: time.Now, siteURL: "https://report.gg", google: GoogleConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "https://member.report.gg/auth/google/callback",
	}}
	// 1) state çerezi yok
	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/auth/google/callback?code=x&state=abc", nil)
	s.Handler().ServeHTTP(rec, req)
	if loc := rec.Header().Get("Location"); !strings.Contains(loc, "/accounts/login?error=oauth") {
		t.Fatalf("çerezsiz callback = %d %q", rec.Code, loc)
	}
	// 2) state uyuşmuyor
	rec = httptest.NewRecorder()
	req = httptest.NewRequest("GET", "/auth/google/callback?code=x&state=abc", nil)
	req.AddCookie(&http.Cookie{Name: stateCookie, Value: "baska-state|/"})
	s.Handler().ServeHTTP(rec, req)
	if loc := rec.Header().Get("Location"); !strings.Contains(loc, "error=oauth") {
		t.Fatalf("uyuşmayan state kabul edildi: %q", loc)
	}
}

func TestGoogleStartSetsStateCookie(t *testing.T) {
	s := &Service{now: time.Now, siteURL: "https://report.gg", google: GoogleConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "https://member.report.gg/auth/google/callback",
	}}
	rec := httptest.NewRecorder()
	// Açık yönlendirme denemesi: next dış siteye işaret ediyor.
	req := httptest.NewRequest("GET", "/auth/google/start?next=https://evil.com", nil)
	s.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusFound {
		t.Fatalf("start = %d", rec.Code)
	}
	loc := rec.Header().Get("Location")
	if !strings.HasPrefix(loc, googleAuthEndpoint) || !strings.Contains(loc, "client_id=c") {
		t.Fatalf("yönlendirme yanlış: %q", loc)
	}
	var state string
	for _, c := range rec.Result().Cookies() {
		if c.Name == stateCookie {
			state = c.Value
		}
	}
	if state == "" {
		t.Fatal("state çerezi yazılmadı")
	}
	if !strings.HasSuffix(state, "|/") {
		t.Fatalf("dış next temizlenmedi: %q", state)
	}
	if !strings.Contains(loc, "state="+strings.Split(state, "|")[0]) {
		t.Fatal("çerezdeki state URL'dekiyle aynı değil")
	}
}
