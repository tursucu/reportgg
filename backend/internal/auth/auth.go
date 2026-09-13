// Package auth — report.gg üyelik sistemi: e-posta/şifre + Google OAuth.
//
// **RSO BEKLENMİYOR** (2026-08-19 ürün kararı): kimlik burada doğar, oyuncu
// hesabı ayrıca "simge doğrulaması" ile sahiplenilir (claim.go). Riot Sign-On
// entegrasyonu iptal — bu paket tek kimlik kaynağıdır.
//
// Tasarım kararları:
//   - **Oturumlar Mongo'da** (Redis'te değil): dev'de Redis FLUSHALL rutin,
//     kuyruk/cache'le aynı ömrü paylaşan bir oturum deposu istemiyoruz. TTL
//     indeksiyle otomatik temizlenir, tek _id okuması sub-ms.
//   - **Token'ların yalnız SHA-256 özeti saklanır** (oturum, e-posta doğrulama,
//     şifre sıfırlama): veritabanı sızsa bile ham token elde edilemez.
//   - Şifre: bcrypt cost 12 (72 baytlık bcrypt sınırı için şifre 128 karakterle
//     sınırlı; daha uzunu reddedilir — sessizce KESİLMEZ).
//   - Hesap sayımı: kullanıcı başına EN FAZLA 1 Riot hesabı (users.puuid
//     üzerinde tekil sparse indeks — iki kullanıcı aynı hesabı sahiplenemez).
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"golang.org/x/crypto/bcrypt"
)

// Tipli hatalar — GraphQL katmanı bunları kod stringine çevirir, kullanıcıya
// asla "hangi e-posta kayıtlı" bilgisi sızdırmaz (bkz. Login).
var (
	ErrEmailTaken     = errors.New("auth: email already registered")
	ErrInvalidLogin   = errors.New("auth: invalid credentials")
	ErrWeakPassword   = errors.New("auth: password too weak")
	ErrInvalidEmail   = errors.New("auth: invalid email")
	ErrNotFound       = errors.New("auth: not found")
	ErrRateLimited    = errors.New("auth: too many attempts")
	ErrInvalidToken   = errors.New("auth: invalid or expired token")
	ErrNoPassword     = errors.New("auth: account has no password (use Google)")
	ErrGoogleDisabled = errors.New("auth: google oauth not configured")
)

const (
	// SessionTTL: oturum ömrü. Her kullanımda kayan yenileme yapılır
	// (SessionUser), yani aktif kullanıcı hiç düşmez.
	SessionTTL = 30 * 24 * time.Hour
	// tokenTTL: e-posta doğrulama / şifre sıfırlama bağlantısı ömrü.
	verifyTTL = 48 * time.Hour
	resetTTL  = 2 * time.Hour

	minPasswordLen = 8
	maxPasswordLen = 128
	bcryptCost     = 12

	// Kaba kuvvet freni: aynı e-posta veya IP için pencere başına deneme.
	attemptWindow = 15 * time.Minute
	attemptMax    = 10
)

// User — üyelik kaydı. Riot hesabı sahiplenmesi aynı belgede (PUUID) yaşar:
// kullanıcı başına 1 hesap kuralı tekil indeksle veritabanı seviyesinde.
type User struct {
	ID            string `bson:"_id"`
	Email         string `bson:"email"`
	EmailVerified bool   `bson:"emailVerified"`
	PassHash      string `bson:"passHash,omitempty"`
	GoogleID      string `bson:"googleId,omitempty"`
	Name          string `bson:"name,omitempty"`
	Picture       string `bson:"picture,omitempty"`
	Plan          string `bson:"plan"` // free | premium (Paddle sonrası dolar)
	// Sahiplenilen Riot hesabı (claim.go doldurur).
	PUUID     string    `bson:"puuid,omitempty"`
	Region    string    `bson:"region,omitempty"`
	GameName  string    `bson:"gameName,omitempty"`
	TagLine   string    `bson:"tagLine,omitempty"`
	ClaimedAt time.Time `bson:"claimedAt,omitempty"`

	// HasPassword: BSON'a YAZILMAZ. Admin okuma yolu (admin.go) şifre özetini
	// çağırana hiç vermeden "şifresi var mı" bilgisini taşımak için doldurur.
	HasPassword bool `bson:"-"`

	CreatedAt   time.Time `bson:"createdAt"`
	UpdatedAt   time.Time `bson:"updatedAt"`
	LastLoginAt time.Time `bson:"lastLoginAt,omitempty"`
}

// Session — oturum kaydı. _id ham token DEĞİL, token'ın SHA-256 özeti.
type Session struct {
	Hash      string    `bson:"_id"`
	UserID    string    `bson:"userId"`
	CreatedAt time.Time `bson:"createdAt"`
	SeenAt    time.Time `bson:"seenAt"`
	ExpiresAt time.Time `bson:"expiresAt"`
	IP        string    `bson:"ip,omitempty"`
	UA        string    `bson:"ua,omitempty"`
}

type authToken struct {
	Hash      string    `bson:"_id"`
	UserID    string    `bson:"userId"`
	Kind      string    `bson:"kind"` // verify | reset
	ExpiresAt time.Time `bson:"expiresAt"`
	CreatedAt time.Time `bson:"createdAt"`
}

// Service — üyelik işlemleri. Mongo koleksiyonları: users, auth_sessions,
// auth_tokens, auth_attempts, account_claims (claim.go).
type Service struct {
	users    *mongo.Collection
	sessions *mongo.Collection
	tokens   *mongo.Collection
	attempts *mongo.Collection
	claims   *mongo.Collection

	mail    Mailer
	google  GoogleConfig
	cookies CookieConfig
	// SiteURL: e-posta bağlantılarının tabanı (örn. https://report.gg).
	siteURL string
	now     func() time.Time
}

// Options — New'e verilen yapılandırma (hepsi env'den okunur; bkz. LoadOptions).
type Options struct {
	Mailer  Mailer
	Google  GoogleConfig
	SiteURL string
}

// New wires the collections and ensures indexes. Idempotent: her açılışta
// çağrılabilir.
func New(ctx context.Context, db *mongo.Database, opt Options) (*Service, error) {
	s := &Service{
		users:    db.Collection("users"),
		sessions: db.Collection("auth_sessions"),
		tokens:   db.Collection("auth_tokens"),
		attempts: db.Collection("auth_attempts"),
		claims:   db.Collection("account_claims"),
		mail:     opt.Mailer,
		google:   opt.Google,
		siteURL:  strings.TrimRight(opt.SiteURL, "/"),
		now:      time.Now,
	}
	if s.mail == nil {
		s.mail = LogMailer{}
	}
	if s.siteURL == "" {
		s.siteURL = "http://localhost:3000"
	}
	if err := s.ensureIndexes(ctx); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Service) ensureIndexes(ctx context.Context) error {
	uniq := func(keys bson.D, partial bson.M) mongo.IndexModel {
		o := options.Index().SetUnique(true)
		if partial != nil {
			o = o.SetPartialFilterExpression(partial)
		}
		return mongo.IndexModel{Keys: keys, Options: o}
	}
	if _, err := s.users.Indexes().CreateMany(ctx, []mongo.IndexModel{
		uniq(bson.D{{Key: "email", Value: 1}}, nil),
		// Sparse-benzeri kısmi tekillik: alan YOKSA indekse girmez, böylece
		// hesabı olmayan binlerce kullanıcı "null çakışması" yaşamaz.
		uniq(bson.D{{Key: "googleId", Value: 1}}, bson.M{"googleId": bson.M{"$type": "string"}}),
		uniq(bson.D{{Key: "puuid", Value: 1}}, bson.M{"puuid": bson.M{"$type": "string"}}),
	}); err != nil {
		return fmt.Errorf("auth: users indexes: %w", err)
	}
	ttl := func(field string) mongo.IndexModel {
		return mongo.IndexModel{
			Keys:    bson.D{{Key: field, Value: 1}},
			Options: options.Index().SetExpireAfterSeconds(0),
		}
	}
	if _, err := s.sessions.Indexes().CreateMany(ctx, []mongo.IndexModel{
		ttl("expiresAt"),
		{Keys: bson.D{{Key: "userId", Value: 1}}},
	}); err != nil {
		return fmt.Errorf("auth: session indexes: %w", err)
	}
	if _, err := s.tokens.Indexes().CreateMany(ctx, []mongo.IndexModel{
		ttl("expiresAt"),
		{Keys: bson.D{{Key: "userId", Value: 1}, {Key: "kind", Value: 1}}},
	}); err != nil {
		return fmt.Errorf("auth: token indexes: %w", err)
	}
	if _, err := s.attempts.Indexes().CreateMany(ctx, []mongo.IndexModel{ttl("expiresAt")}); err != nil {
		return fmt.Errorf("auth: attempt indexes: %w", err)
	}
	if _, err := s.claims.Indexes().CreateMany(ctx, []mongo.IndexModel{
		ttl("expiresAt"),
		{Keys: bson.D{{Key: "puuid", Value: 1}}},
	}); err != nil {
		return fmt.Errorf("auth: claim indexes: %w", err)
	}
	return nil
}

// GoogleEnabled reports whether the OAuth client is configured. Frontend
// giriş ekranı butonu buna bakar — client id gelene dek buton gizlenir.
func (s *Service) GoogleEnabled() bool { return s.google.Enabled() }

// MailerName: hangi e-posta taşıyıcısının aktif olduğu (admin/teşhis).
func (s *Service) MailerName() string { return s.mail.Name() }

// --- yardımcılar (saf fonksiyonlar; testleri auth_test.go'da) ---

// NormalizeEmail: karşılaştırma ve tekillik için tek normalizasyon.
// Yalnız kırpma + küçük harf — nokta/artı kuralları sağlayıcıya özgüdür ve
// uygulamak kullanıcıyı şaşırtır (foo+bar@ ayrı hesaptır).
func NormalizeEmail(e string) string { return strings.ToLower(strings.TrimSpace(e)) }

// ValidEmail: RFC 5322 ayrıştırması + tek @ ve nokta içeren alan adı şartı.
func ValidEmail(e string) bool {
	e = NormalizeEmail(e)
	if e == "" || len(e) > 254 || strings.ContainsAny(e, " \t\r\n") {
		return false
	}
	addr, err := mail.ParseAddress(e)
	if err != nil || addr.Address != e {
		return false
	}
	at := strings.LastIndex(e, "@")
	return at > 0 && strings.Contains(e[at+1:], ".")
}

// ValidPassword: uzunluk tabanlı politika (kompozisyon kuralı YOK — NIST
// 800-63B: zorunlu karakter sınıfları güvenliği artırmıyor, parola
// yöneticisini zorlaştırıyor). bcrypt 72 bayttan sonrasını yok saydığı için
// üst sınır ZORUNLU: sessiz kesme, "uzun şifre" yanılsaması yaratır.
func ValidPassword(p string) bool {
	return len(p) >= minPasswordLen && len(p) <= maxPasswordLen
}

// HashPassword / CheckPassword — bcrypt sarmalayıcıları.
func HashPassword(p string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(p), bcryptCost)
	return string(b), err
}

func CheckPassword(hash, p string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(p)) == nil
}

// newToken: 32 baytlık kriptografik token (URL-güvenli) + saklanacak özeti.
func newToken() (raw, hash string) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic("auth: crypto/rand failed: " + err.Error()) // sistem bozuk; devam etmek tehlikeli
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, HashToken(raw)
}

// HashToken: token → saklanan özet. Tek yön; DB sızıntısı oturum vermez.
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func newID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic("auth: crypto/rand failed: " + err.Error())
	}
	return hex.EncodeToString(b)
}

// --- kayıt / giriş ---

// Register creates an email+password user and an active session. E-posta
// doğrulama bağlantısı arka planda DEĞİL, aynı çağrıda gönderilir (hata
// kaydı düşer ama kayıt başarısız sayılmaz — posta sağlayıcısı yoksa da
// üyelik çalışsın).
func (s *Service) Register(ctx context.Context, email, password, ip, ua string) (*User, string, error) {
	email = NormalizeEmail(email)
	if !ValidEmail(email) {
		return nil, "", ErrInvalidEmail
	}
	if !ValidPassword(password) {
		return nil, "", ErrWeakPassword
	}
	if err := s.rateLimit(ctx, "reg:"+ip); err != nil {
		return nil, "", err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return nil, "", err
	}
	now := s.now().UTC()
	u := &User{
		ID: newID(), Email: email, PassHash: hash, Plan: "free",
		CreatedAt: now, UpdatedAt: now, LastLoginAt: now,
	}
	if _, err := s.users.InsertOne(ctx, u); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return nil, "", ErrEmailTaken
		}
		return nil, "", err
	}
	// Doğrulama e-postası: başarısızlığı kaydın önüne geçmez.
	_ = s.SendVerification(ctx, u)

	tok, err := s.newSession(ctx, u.ID, ip, ua)
	if err != nil {
		return nil, "", err
	}
	return u, tok, nil
}

// Login verifies credentials and opens a session. Hem "kayıtlı değil" hem
// "şifre yanlış" AYNI hatayı döner (hesap sayımı sızıntısı yok).
func (s *Service) Login(ctx context.Context, email, password, ip, ua string) (*User, string, error) {
	email = NormalizeEmail(email)
	if err := s.rateLimit(ctx, "login:"+email); err != nil {
		return nil, "", err
	}
	if err := s.rateLimit(ctx, "loginip:"+ip); err != nil {
		return nil, "", err
	}
	var u User
	err := s.users.FindOne(ctx, bson.M{"email": email}).Decode(&u)
	if errors.Is(err, mongo.ErrNoDocuments) {
		// Zamanlama sızıntısını azalt: kullanıcı yokken de bir bcrypt turu.
		_, _ = HashPassword("timing-equalizer")
		return nil, "", ErrInvalidLogin
	}
	if err != nil {
		return nil, "", err
	}
	if u.PassHash == "" {
		return nil, "", ErrNoPassword
	}
	if !CheckPassword(u.PassHash, password) {
		return nil, "", ErrInvalidLogin
	}
	now := s.now().UTC()
	_, _ = s.users.UpdateByID(ctx, u.ID, bson.M{"$set": bson.M{"lastLoginAt": now, "updatedAt": now}})
	u.LastLoginAt = now
	tok, err := s.newSession(ctx, u.ID, ip, ua)
	if err != nil {
		return nil, "", err
	}
	return &u, tok, nil
}

// LoginWithGoogle: Google kimliğiyle oturum açar/hesap açar. Eşleme sırası
// googleId → e-posta (aynı e-postayla şifreli kayıt varsa hesaplar BİRLEŞİR;
// Google e-postayı doğrulamış olduğu için bu güvenli — email_verified
// kontrolü GoogleIdentity üretilirken yapılır).
func (s *Service) LoginWithGoogle(ctx context.Context, gi GoogleIdentity, ip, ua string) (*User, string, error) {
	if gi.Sub == "" {
		return nil, "", ErrInvalidToken
	}
	email := NormalizeEmail(gi.Email)
	now := s.now().UTC()

	var u User
	err := s.users.FindOne(ctx, bson.M{"googleId": gi.Sub}).Decode(&u)
	switch {
	case err == nil:
		set := bson.M{"lastLoginAt": now, "updatedAt": now}
		if gi.Name != "" && u.Name == "" {
			set["name"] = gi.Name
		}
		if gi.Picture != "" {
			set["picture"] = gi.Picture
		}
		_, _ = s.users.UpdateByID(ctx, u.ID, bson.M{"$set": set})
	case errors.Is(err, mongo.ErrNoDocuments) && email != "":
		// Aynı e-postalı yerel hesap varsa Google'ı ona bağla.
		res := s.users.FindOneAndUpdate(ctx,
			bson.M{"email": email},
			bson.M{"$set": bson.M{
				"googleId": gi.Sub, "emailVerified": true,
				"lastLoginAt": now, "updatedAt": now,
			}},
			options.FindOneAndUpdate().SetReturnDocument(options.After))
		if derr := res.Decode(&u); derr == nil {
			break
		} else if !errors.Is(derr, mongo.ErrNoDocuments) {
			return nil, "", derr
		}
		u = User{
			ID: newID(), Email: email, EmailVerified: true, GoogleID: gi.Sub,
			Name: gi.Name, Picture: gi.Picture, Plan: "free",
			CreatedAt: now, UpdatedAt: now, LastLoginAt: now,
		}
		if _, ierr := s.users.InsertOne(ctx, u); ierr != nil {
			if mongo.IsDuplicateKeyError(ierr) {
				// Yarış: aradaki milisaniyede oluşmuş; yeniden oku.
				if derr := s.users.FindOne(ctx, bson.M{"email": email}).Decode(&u); derr != nil {
					return nil, "", derr
				}
				break
			}
			return nil, "", ierr
		}
	case errors.Is(err, mongo.ErrNoDocuments):
		return nil, "", ErrInvalidToken // e-postasız Google kimliği kabul edilmez
	default:
		return nil, "", err
	}

	tok, err := s.newSession(ctx, u.ID, ip, ua)
	if err != nil {
		return nil, "", err
	}
	return &u, tok, nil
}

// --- oturum ---

func (s *Service) newSession(ctx context.Context, userID, ip, ua string) (string, error) {
	raw, hash := newToken()
	now := s.now().UTC()
	_, err := s.sessions.InsertOne(ctx, Session{
		Hash: hash, UserID: userID, CreatedAt: now, SeenAt: now,
		ExpiresAt: now.Add(SessionTTL), IP: ip, UA: truncate(ua, 200),
	})
	if err != nil {
		return "", err
	}
	return raw, nil
}

// SessionUser resolves a raw session token to its user, sliding the expiry.
// Bulunamayan/expired token = ErrNotFound (çağıran anonim muamelesi yapar).
func (s *Service) SessionUser(ctx context.Context, rawToken string) (*User, error) {
	if rawToken == "" {
		return nil, ErrNotFound
	}
	now := s.now().UTC()
	var sess Session
	err := s.sessions.FindOne(ctx, bson.M{"_id": HashToken(rawToken)}).Decode(&sess)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if now.After(sess.ExpiresAt) {
		// TTL temizleyicisi 60sn'de bir koşar; süresi geçmişi kabul etme.
		_, _ = s.sessions.DeleteOne(ctx, bson.M{"_id": sess.Hash})
		return nil, ErrNotFound
	}
	var u User
	if err := s.users.FindOne(ctx, bson.M{"_id": sess.UserID}).Decode(&u); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	// Kayan yenileme — yalnız günde bir yaz (her istekte yazmak gereksiz IO).
	if now.Sub(sess.SeenAt) > 24*time.Hour {
		_, _ = s.sessions.UpdateByID(ctx, sess.Hash, bson.M{"$set": bson.M{
			"seenAt": now, "expiresAt": now.Add(SessionTTL),
		}})
	}
	return &u, nil
}

// Logout deletes one session (the current device).
func (s *Service) Logout(ctx context.Context, rawToken string) error {
	if rawToken == "" {
		return nil
	}
	_, err := s.sessions.DeleteOne(ctx, bson.M{"_id": HashToken(rawToken)})
	return err
}

// LogoutAll drops every session of a user (şifre değişimi/sıfırlaması sonrası).
func (s *Service) LogoutAll(ctx context.Context, userID string) error {
	_, err := s.sessions.DeleteMany(ctx, bson.M{"userId": userID})
	return err
}

// UserByID: ctx'ten gelen kullanıcıyı tazelemek için.
func (s *Service) UserByID(ctx context.Context, id string) (*User, error) {
	var u User
	err := s.users.FindOne(ctx, bson.M{"_id": id}).Decode(&u)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	return &u, err
}

// --- e-posta doğrulama ve şifre sıfırlama ---

// SendVerification issues a fresh verification link. Aynı kullanıcının eski
// doğrulama token'ları geçersizleşir (tek aktif bağlantı).
func (s *Service) SendVerification(ctx context.Context, u *User) error {
	if u.EmailVerified {
		return nil
	}
	raw, err := s.issueToken(ctx, u.ID, "verify", verifyTTL)
	if err != nil {
		return err
	}
	link := fmt.Sprintf("%s/accounts/verify?token=%s", s.siteURL, raw)
	return s.mail.Send(ctx, u.Email, subjectVerify, verifyBody(link))
}

// VerifyEmail consumes a verification token.
func (s *Service) VerifyEmail(ctx context.Context, rawToken string) (*User, error) {
	userID, err := s.consumeToken(ctx, rawToken, "verify")
	if err != nil {
		return nil, err
	}
	now := s.now().UTC()
	res := s.users.FindOneAndUpdate(ctx, bson.M{"_id": userID},
		bson.M{"$set": bson.M{"emailVerified": true, "updatedAt": now}},
		options.FindOneAndUpdate().SetReturnDocument(options.After))
	var u User
	if err := res.Decode(&u); err != nil {
		return nil, ErrNotFound
	}
	return &u, nil
}

// RequestPasswordReset sends a reset link. Kayıtlı olmayan e-postada da
// SESSIZCE başarı döner (hesap sayımı sızıntısı yok).
func (s *Service) RequestPasswordReset(ctx context.Context, email, ip string) error {
	email = NormalizeEmail(email)
	if err := s.rateLimit(ctx, "reset:"+email); err != nil {
		return err
	}
	if err := s.rateLimit(ctx, "resetip:"+ip); err != nil {
		return err
	}
	var u User
	if err := s.users.FindOne(ctx, bson.M{"email": email}).Decode(&u); err != nil {
		return nil
	}
	raw, err := s.issueToken(ctx, u.ID, "reset", resetTTL)
	if err != nil {
		return err
	}
	link := fmt.Sprintf("%s/accounts/reset?token=%s", s.siteURL, raw)
	return s.mail.Send(ctx, u.Email, subjectReset, resetBody(link))
}

// ResetPassword consumes a reset token, sets the new password and kills every
// existing session (çalınan oturumlar sıfırlamayla düşsün).
func (s *Service) ResetPassword(ctx context.Context, rawToken, password string) (*User, error) {
	if !ValidPassword(password) {
		return nil, ErrWeakPassword
	}
	userID, err := s.consumeToken(ctx, rawToken, "reset")
	if err != nil {
		return nil, err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return nil, err
	}
	now := s.now().UTC()
	res := s.users.FindOneAndUpdate(ctx, bson.M{"_id": userID},
		bson.M{"$set": bson.M{"passHash": hash, "emailVerified": true, "updatedAt": now}},
		options.FindOneAndUpdate().SetReturnDocument(options.After))
	var u User
	if err := res.Decode(&u); err != nil {
		return nil, ErrNotFound
	}
	_ = s.LogoutAll(ctx, userID)
	return &u, nil
}

// ChangePassword: oturum içi şifre değişimi (mevcut şifre doğrulanır).
func (s *Service) ChangePassword(ctx context.Context, userID, oldPass, newPass string) error {
	if !ValidPassword(newPass) {
		return ErrWeakPassword
	}
	u, err := s.UserByID(ctx, userID)
	if err != nil {
		return err
	}
	if u.PassHash == "" {
		return ErrNoPassword
	}
	if !CheckPassword(u.PassHash, oldPass) {
		return ErrInvalidLogin
	}
	hash, err := HashPassword(newPass)
	if err != nil {
		return err
	}
	_, err = s.users.UpdateByID(ctx, userID, bson.M{"$set": bson.M{
		"passHash": hash, "updatedAt": s.now().UTC(),
	}})
	return err
}

func (s *Service) issueToken(ctx context.Context, userID, kind string, ttl time.Duration) (string, error) {
	if _, err := s.tokens.DeleteMany(ctx, bson.M{"userId": userID, "kind": kind}); err != nil {
		return "", err
	}
	raw, hash := newToken()
	now := s.now().UTC()
	_, err := s.tokens.InsertOne(ctx, authToken{
		Hash: hash, UserID: userID, Kind: kind,
		CreatedAt: now, ExpiresAt: now.Add(ttl),
	})
	if err != nil {
		return "", err
	}
	return raw, nil
}

// consumeToken: token'ı TEK KULLANIMLIK harcar (FindOneAndDelete — aynı
// bağlantı iki kez çalışmaz).
func (s *Service) consumeToken(ctx context.Context, rawToken, kind string) (string, error) {
	if rawToken == "" {
		return "", ErrInvalidToken
	}
	var t authToken
	err := s.tokens.FindOneAndDelete(ctx, bson.M{"_id": HashToken(rawToken), "kind": kind}).Decode(&t)
	if err != nil {
		return "", ErrInvalidToken
	}
	if s.now().UTC().After(t.ExpiresAt) {
		return "", ErrInvalidToken
	}
	// Sabit zamanlı kıyas alışkanlığı: özet zaten indeksten geldi, yine de
	// kimlik doğrulama yolunda == kullanmayalım.
	if subtle.ConstantTimeCompare([]byte(t.Hash), []byte(HashToken(rawToken))) != 1 {
		return "", ErrInvalidToken
	}
	return t.UserID, nil
}

// --- kaba kuvvet freni ---

type attemptDoc struct {
	Key       string    `bson:"_id"`
	N         int       `bson:"n"`
	ExpiresAt time.Time `bson:"expiresAt"`
}

// rateLimit: pencere başına sayaç (Mongo upsert; TTL indeksi temizler).
// Sayaç aşılırsa ErrRateLimited. Sayaç ARTIRILIR ve başarıda sıfırlanmaz —
// kasıtlı: başarılı girişler de bütçeden yer, ama 10/15dk normal kullanımı
// hiç etkilemez.
func (s *Service) rateLimit(ctx context.Context, key string) error {
	if key == "" {
		return nil
	}
	now := s.now().UTC()
	res := s.attempts.FindOneAndUpdate(ctx,
		bson.M{"_id": key},
		bson.M{
			"$inc":         bson.M{"n": 1},
			"$setOnInsert": bson.M{"expiresAt": now.Add(attemptWindow)},
		},
		options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After))
	var d attemptDoc
	if err := res.Decode(&d); err != nil {
		return nil // sayaç okunamadıysa girişi engelleme (fail-open, DoS yaratma)
	}
	if d.N > attemptMax {
		return ErrRateLimited
	}
	return nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
