// Google OAuth 2.0 / OpenID Connect — yetkilendirme kodu akışı.
//
// **BEKLEYEN ENGEL (2026-08-19):** Google Cloud Console OAuth client HENÜZ
// OLUŞTURULMADI [kullanıcıda]. Kod tamamen env'den yapılandırılır ve client
// id yokken kendini KAPALI sayar (GoogleEnabled=false → frontend butonu
// gizler). Client gelince tek yapılacak: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
// / GOOGLE_REDIRECT_URL env'lerini vermek — kod değişmez.
//
// Konsolda tanımlanacak yönlendirme URI'si (kullanıcı için not):
//
//	https://member.report.gg/auth/google/callback   (prod)
//	http://localhost:8080/auth/google/callback      (dev)
package auth

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const (
	googleAuthEndpoint  = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenEndpoint = "https://oauth2.googleapis.com/token"
	googleIssuer1       = "https://accounts.google.com"
	googleIssuer2       = "accounts.google.com"
)

// GoogleConfig — OAuth client bilgileri (hepsi env'den).
type GoogleConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string
	// HTTPClient: testlerde token uç noktasını taklit etmek için.
	HTTPClient *http.Client
}

func (g GoogleConfig) Enabled() bool {
	return g.ClientID != "" && g.ClientSecret != "" && g.RedirectURL != ""
}

// GoogleConfigFromEnv reads GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET /
// GOOGLE_REDIRECT_URL. Hiçbiri zorunlu değil — eksikse Google girişi kapalı.
func GoogleConfigFromEnv() GoogleConfig {
	return GoogleConfig{
		ClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		ClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		RedirectURL:  os.Getenv("GOOGLE_REDIRECT_URL"),
	}
}

// GoogleIdentity — doğrulanmış Google kimliği.
type GoogleIdentity struct {
	Sub           string
	Email         string
	EmailVerified bool
	Name          string
	Picture       string
}

// AuthURL builds the consent screen URL. state CSRF çerezinde saklanır ve
// callback'te birebir karşılaştırılır.
func (s *Service) AuthURL(state string) (string, error) {
	if !s.google.Enabled() {
		return "", ErrGoogleDisabled
	}
	q := url.Values{
		"client_id":     {s.google.ClientID},
		"redirect_uri":  {s.google.RedirectURL},
		"response_type": {"code"},
		"scope":         {"openid email profile"},
		"state":         {state},
		// Yenileme jetonu istemiyoruz: Google'ı yalnız KİMLİK için
		// kullanıyoruz, adına API çağırmıyoruz. offline_access istemek
		// gereksiz yetki + saklama yükü demek.
		"access_type": {"online"},
		"prompt":      {"select_account"},
	}
	return googleAuthEndpoint + "?" + q.Encode(), nil
}

type googleTokenResponse struct {
	AccessToken string `json:"access_token"`
	IDToken     string `json:"id_token"`
	Error       string `json:"error"`
	ErrorDesc   string `json:"error_description"`
}

// Exchange trades the authorization code for an id_token and returns the
// verified identity.
//
// **İmza doğrulaması neden yok:** id_token doğrudan Google'ın token uç
// noktasından, TLS üzerinden, sunucu-sunucu isteğiyle alınıyor (OpenID
// Connect Core 3.1.3.7, madde 6: doğrudan iletişimde imza doğrulaması
// zorunlu değildir). Yine de iss/aud/exp savunma amaçlı kontrol edilir —
// JWKS önbelleği taşımadan yanlış istemciye ait bir jeton kabul edilmez.
func (s *Service) Exchange(ctx context.Context, code string) (GoogleIdentity, error) {
	var out GoogleIdentity
	if !s.google.Enabled() {
		return out, ErrGoogleDisabled
	}
	if code == "" {
		return out, ErrInvalidToken
	}
	form := url.Values{
		"code":          {code},
		"client_id":     {s.google.ClientID},
		"client_secret": {s.google.ClientSecret},
		"redirect_uri":  {s.google.RedirectURL},
		"grant_type":    {"authorization_code"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.tokenEndpoint(),
		strings.NewReader(form.Encode()))
	if err != nil {
		return out, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	cl := s.google.HTTPClient
	if cl == nil {
		cl = &http.Client{Timeout: 15 * time.Second}
	}
	resp, err := cl.Do(req)
	if err != nil {
		return out, fmt.Errorf("auth/google: token request: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return out, err
	}
	var tr googleTokenResponse
	if err := json.Unmarshal(body, &tr); err != nil {
		return out, fmt.Errorf("auth/google: token response: %w", err)
	}
	if tr.Error != "" {
		return out, fmt.Errorf("auth/google: %s: %s", tr.Error, tr.ErrorDesc)
	}
	if resp.StatusCode != http.StatusOK || tr.IDToken == "" {
		return out, fmt.Errorf("auth/google: token endpoint http %d", resp.StatusCode)
	}
	return ParseIDToken(tr.IDToken, s.google.ClientID, time.Now())
}

// tokenEndpoint: testler GOOGLE_TOKEN_ENDPOINT ile yerel sunucuya yönlendirir.
func (s *Service) tokenEndpoint() string {
	if v := os.Getenv("GOOGLE_TOKEN_ENDPOINT"); v != "" {
		return v
	}
	return googleTokenEndpoint
}

type idTokenClaims struct {
	Iss           string          `json:"iss"`
	Aud           json.RawMessage `json:"aud"`
	Sub           string          `json:"sub"`
	Email         string          `json:"email"`
	EmailVerified any             `json:"email_verified"`
	Name          string          `json:"name"`
	Picture       string          `json:"picture"`
	Exp           int64           `json:"exp"`
}

// ParseIDToken decodes the JWT payload and checks iss/aud/exp/email_verified.
// Saf fonksiyon — testleri google_test.go'da.
func ParseIDToken(idToken, clientID string, now time.Time) (GoogleIdentity, error) {
	var out GoogleIdentity
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return out, ErrInvalidToken
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return out, ErrInvalidToken
	}
	var c idTokenClaims
	if err := json.Unmarshal(payload, &c); err != nil {
		return out, ErrInvalidToken
	}
	if c.Iss != googleIssuer1 && c.Iss != googleIssuer2 {
		return out, fmt.Errorf("auth/google: unexpected issuer %q: %w", c.Iss, ErrInvalidToken)
	}
	if !audienceMatches(c.Aud, clientID) {
		return out, fmt.Errorf("auth/google: audience mismatch: %w", ErrInvalidToken)
	}
	if c.Exp > 0 && now.After(time.Unix(c.Exp, 0).Add(2*time.Minute)) {
		return out, fmt.Errorf("auth/google: id_token expired: %w", ErrInvalidToken)
	}
	if c.Sub == "" || c.Email == "" {
		return out, ErrInvalidToken
	}
	verified := false
	switch v := c.EmailVerified.(type) {
	case bool:
		verified = v
	case string:
		verified = v == "true"
	}
	if !verified {
		// Doğrulanmamış Google e-postası hesap birleştirmede kullanılamaz:
		// başkasının e-postasıyla kayıt olup hesabı ele geçirme yolu açar.
		return out, errors.New("auth/google: email not verified")
	}
	out = GoogleIdentity{
		Sub: c.Sub, Email: NormalizeEmail(c.Email), EmailVerified: true,
		Name: c.Name, Picture: c.Picture,
	}
	return out, nil
}

// audienceMatches: aud hem string hem string dizisi olabilir (JWT spec).
func audienceMatches(raw json.RawMessage, clientID string) bool {
	if len(raw) == 0 || clientID == "" {
		return false
	}
	var one string
	if err := json.Unmarshal(raw, &one); err == nil {
		return one == clientID
	}
	var many []string
	if err := json.Unmarshal(raw, &many); err == nil {
		for _, a := range many {
			if a == clientID {
				return true
			}
		}
	}
	return false
}
