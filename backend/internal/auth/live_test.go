// Canlı Mongo üzerinde uçtan uca üyelik doğrulaması. Varsayılan
// `go test ./...` koşusunda ATLANIR (Mongo gerektirir). Çalıştırmak:
//
//	AUTH_VERIFY=1 go test ./internal/auth -run TestLive -v
//
// GEÇİCİ veritabanı kullanır (reportgg_authtest_<zaman>) ve sonunda düşürür —
// gerçek `reportgg` verisine dokunmaz.
package auth

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// capturingMailer: gönderilen bağlantıyı testte yakalar (e-posta sağlayıcısı
// olmadan doğrulama/sıfırlama akışları uçtan uca koşulabilsin).
type capturingMailer struct {
	mu   sync.Mutex
	last map[string]string // to → body
}

func (m *capturingMailer) Name() string { return "capture" }

func (m *capturingMailer) Send(_ context.Context, to, _, body string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.last == nil {
		m.last = map[string]string{}
	}
	m.last[to] = body
	return nil
}

func (m *capturingMailer) tokenFor(t *testing.T, to, path string) string {
	t.Helper()
	m.mu.Lock()
	defer m.mu.Unlock()
	body := m.last[to]
	i := strings.Index(body, path+"?token=")
	if i < 0 {
		t.Fatalf("%s bağlantısı gönderilmemiş (gövde: %q)", path, body)
	}
	rest := body[i+len(path)+len("?token="):]
	if j := strings.IndexAny(rest, "\n\r "); j >= 0 {
		rest = rest[:j]
	}
	return rest
}

func liveService(t *testing.T) (*Service, *capturingMailer, func()) {
	t.Helper()
	if os.Getenv("AUTH_VERIFY") == "" {
		t.Skip("AUTH_VERIFY boş — canlı Mongo üyelik testi atlandı")
	}
	uri := os.Getenv("MONGO_URI")
	if uri == "" {
		uri = "mongodb://localhost:27017"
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
	name := fmt.Sprintf("reportgg_authtest_%d", time.Now().UnixNano())
	db := cl.Database(name)
	mailer := &capturingMailer{}
	svc, err := New(context.Background(), db, Options{
		Mailer: mailer, SiteURL: "https://report.gg",
	})
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	return svc, mailer, func() {
		_ = db.Drop(context.Background())
		_ = cl.Disconnect(context.Background())
	}
}

func TestLiveRegisterLoginSession(t *testing.T) {
	s, mailer, done := liveService(t)
	defer done()
	ctx := context.Background()

	u, tok, err := s.Register(ctx, "  Player@Report.GG ", "cok-gizli-sifre", "1.2.3.4", "go-test")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if u.Email != "player@report.gg" {
		t.Fatalf("e-posta normalize edilmedi: %q", u.Email)
	}
	if u.EmailVerified {
		t.Fatal("yeni kayıt doğrulanmış geldi")
	}
	if u.PassHash == "cok-gizli-sifre" {
		t.Fatal("şifre düz metin saklanmış")
	}

	got, err := s.SessionUser(ctx, tok)
	if err != nil || got.ID != u.ID {
		t.Fatalf("oturum çözülemedi: %v", err)
	}
	if _, err := s.SessionUser(ctx, tok+"x"); err == nil {
		t.Fatal("bozuk token oturum açtı")
	}

	// Aynı e-posta ikinci kez alınamaz (tekil indeks).
	if _, _, err := s.Register(ctx, "player@report.gg", "baska-sifre-123", "1.2.3.4", ""); err != ErrEmailTaken {
		t.Fatalf("kopya kayıt hatası = %v, beklenen ErrEmailTaken", err)
	}

	// Yanlış şifre reddedilir, doğrusu oturum açar.
	if _, _, err := s.Login(ctx, "player@report.gg", "yanlis-sifre", "1.2.3.4", ""); err != ErrInvalidLogin {
		t.Fatalf("yanlış şifre hatası = %v", err)
	}
	if _, _, err := s.Login(ctx, "player@report.gg", "cok-gizli-sifre", "1.2.3.4", ""); err != nil {
		t.Fatalf("doğru şifre reddedildi: %v", err)
	}
	// Kayıtsız e-posta da AYNI hatayı vermeli (hesap sayımı sızıntısı yok).
	if _, _, err := s.Login(ctx, "yok@report.gg", "her-neyse-123", "1.2.3.4", ""); err != ErrInvalidLogin {
		t.Fatalf("bilinmeyen e-posta hatası = %v", err)
	}

	// E-posta doğrulama bağlantısı kayıt sırasında gitmiş olmalı.
	vt := mailer.tokenFor(t, "player@report.gg", "/accounts/verify")
	vu, err := s.VerifyEmail(ctx, vt)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if !vu.EmailVerified {
		t.Fatal("doğrulama sonrası emailVerified false")
	}
	// Token TEK kullanımlık.
	if _, err := s.VerifyEmail(ctx, vt); err != ErrInvalidToken {
		t.Fatalf("token ikinci kez kullanıldı: %v", err)
	}

	// Çıkış oturumu düşürür.
	if err := s.Logout(ctx, tok); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionUser(ctx, tok); err == nil {
		t.Fatal("çıkıştan sonra oturum hâlâ geçerli")
	}
}

func TestLivePasswordReset(t *testing.T) {
	s, mailer, done := liveService(t)
	defer done()
	ctx := context.Background()

	_, oldTok, err := s.Register(ctx, "reset@report.gg", "eski-sifre-123", "1.2.3.4", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.RequestPasswordReset(ctx, "reset@report.gg", "1.2.3.4"); err != nil {
		t.Fatal(err)
	}
	rt := mailer.tokenFor(t, "reset@report.gg", "/accounts/reset")
	if _, err := s.ResetPassword(ctx, rt, "yeni-sifre-456"); err != nil {
		t.Fatalf("reset: %v", err)
	}
	// Sıfırlama TÜM oturumları düşürür (çalınan çerez ölür).
	if _, err := s.SessionUser(ctx, oldTok); err == nil {
		t.Fatal("sıfırlamadan sonra eski oturum yaşıyor")
	}
	if _, _, err := s.Login(ctx, "reset@report.gg", "eski-sifre-123", "1.2.3.4", ""); err != ErrInvalidLogin {
		t.Fatal("eski şifre hâlâ çalışıyor")
	}
	if _, _, err := s.Login(ctx, "reset@report.gg", "yeni-sifre-456", "1.2.3.4", ""); err != nil {
		t.Fatalf("yeni şifre çalışmadı: %v", err)
	}
	// Kayıtsız e-postada sessiz başarı (sızıntı yok).
	if err := s.RequestPasswordReset(ctx, "hicyok@report.gg", "9.9.9.9"); err != nil {
		t.Fatalf("bilinmeyen e-posta hata verdi: %v", err)
	}
}

func TestLiveRateLimit(t *testing.T) {
	s, _, done := liveService(t)
	defer done()
	ctx := context.Background()
	if _, _, err := s.Register(ctx, "brute@report.gg", "dogru-sifre-123", "5.5.5.5", ""); err != nil {
		t.Fatal(err)
	}
	var limited bool
	for i := 0; i < attemptMax+3; i++ {
		_, _, err := s.Login(ctx, "brute@report.gg", "yanlis", "5.5.5.5", "")
		if err == ErrRateLimited {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatalf("%d denemeden sonra fren devreye girmedi", attemptMax+3)
	}
}

func TestLiveGoogleLoginAndMerge(t *testing.T) {
	s, _, done := liveService(t)
	defer done()
	ctx := context.Background()

	gi := GoogleIdentity{Sub: "sub-1", Email: "gplayer@gmail.com", EmailVerified: true, Name: "G Player"}
	u1, tok1, err := s.LoginWithGoogle(ctx, gi, "1.1.1.1", "")
	if err != nil {
		t.Fatalf("google ilk giriş: %v", err)
	}
	if !u1.EmailVerified || u1.GoogleID != "sub-1" {
		t.Fatalf("google kullanıcısı yanlış kuruldu: %+v", u1)
	}
	if _, err := s.SessionUser(ctx, tok1); err != nil {
		t.Fatalf("google oturumu çözülemedi: %v", err)
	}
	// Aynı sub ikinci girişte YENİ kullanıcı yaratmaz.
	u2, _, err := s.LoginWithGoogle(ctx, gi, "1.1.1.1", "")
	if err != nil || u2.ID != u1.ID {
		t.Fatalf("ikinci google girişi yeni hesap açtı: %v", err)
	}

	// Aynı e-postayla yerel hesap varsa Google ona BAĞLANIR (hesap ikizlenmez).
	local, _, err := s.Register(ctx, "merge@report.gg", "yerel-sifre-123", "2.2.2.2", "")
	if err != nil {
		t.Fatal(err)
	}
	merged, _, err := s.LoginWithGoogle(ctx,
		GoogleIdentity{Sub: "sub-2", Email: "merge@report.gg", EmailVerified: true},
		"2.2.2.2", "")
	if err != nil {
		t.Fatalf("birleştirme: %v", err)
	}
	if merged.ID != local.ID {
		t.Fatalf("aynı e-posta için ikinci hesap açıldı (%s vs %s)", merged.ID, local.ID)
	}
	if merged.GoogleID != "sub-2" || !merged.EmailVerified {
		t.Fatalf("birleştirme eksik: %+v", merged)
	}
	// Şifre hâlâ çalışır (iki yöntem birlikte yaşar).
	if _, _, err := s.Login(ctx, "merge@report.gg", "yerel-sifre-123", "2.2.2.2", ""); err != nil {
		t.Fatalf("birleşmeden sonra şifreli giriş bozuldu: %v", err)
	}
}

func TestLiveIconClaimFlow(t *testing.T) {
	s, _, done := liveService(t)
	defer done()
	ctx := context.Background()

	u, _, err := s.Register(ctx, "claim@report.gg", "sifre-1234567", "3.3.3.3", "")
	if err != nil {
		t.Fatal(err)
	}
	target := ClaimTarget{PUUID: "puuid-A", GameName: "Locke", TagLine: "TR1", Region: "tr1"}

	if _, err := s.PendingClaim(ctx, u.ID); err != ErrNoClaim {
		t.Fatalf("başlamadan bekleyen meydan okuma var: %v", err)
	}
	c, err := s.StartClaim(ctx, u.ID, target, 5)
	if err != nil {
		t.Fatalf("start claim: %v", err)
	}
	if c.TargetIcon == 5 {
		t.Fatal("hedef simge mevcut simgeyle aynı — kullanıcı hiçbir şey yapmadan doğrulardı")
	}

	// Yanlış simge → bağlanmaz.
	if _, err := s.CompleteClaim(ctx, u.ID, 5); err != ErrClaimMismatch {
		t.Fatalf("yanlış simge kabul edildi: %v", err)
	}
	if bound, _ := s.UserByID(ctx, u.ID); bound.PUUID != "" {
		t.Fatal("başarısız doğrulama hesabı bağladı")
	}

	// Doğru simge → bağlanır.
	bound, err := s.CompleteClaim(ctx, u.ID, c.TargetIcon)
	if err != nil {
		t.Fatalf("complete claim: %v", err)
	}
	if bound.PUUID != "puuid-A" || bound.GameName != "Locke" || bound.Region != "tr1" {
		t.Fatalf("hesap yanlış bağlandı: %+v", bound)
	}
	if _, err := s.PendingClaim(ctx, u.ID); err != ErrNoClaim {
		t.Fatal("tamamlanan meydan okuma silinmedi")
	}

	// Kullanıcı başına 1 hesap: ikinci sahiplenme başlatılamaz.
	if _, err := s.StartClaim(ctx, u.ID, ClaimTarget{PUUID: "puuid-B", Region: "tr1"}, 3); err != ErrClaimExists {
		t.Fatalf("ikinci hesap sahiplenmesi engellenmedi: %v", err)
	}

	// Aynı hesabı başka kullanıcı sahiplenemez.
	u2, _, err := s.Register(ctx, "other@report.gg", "sifre-7654321", "4.4.4.4", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.StartClaim(ctx, u2.ID, target, 7); err != ErrAccountTaken {
		t.Fatalf("başkasının hesabı sahiplenilebildi: %v", err)
	}

	// Bırakınca yeniden sahiplenilebilir.
	if _, err := s.ReleaseClaim(ctx, u.ID); err != nil {
		t.Fatalf("release: %v", err)
	}
	if _, err := s.UserByPUUID(ctx, "puuid-A"); err != ErrNotFound {
		t.Fatalf("bırakılan hesap hâlâ bağlı: %v", err)
	}
	c2, err := s.StartClaim(ctx, u2.ID, target, 7)
	if err != nil {
		t.Fatalf("bırakılan hesap yeniden sahiplenilemedi: %v", err)
	}
	if _, err := s.CompleteClaim(ctx, u2.ID, c2.TargetIcon); err != nil {
		t.Fatalf("ikinci kullanıcı doğrulaması: %v", err)
	}
	owner, err := s.UserByPUUID(ctx, "puuid-A")
	if err != nil || owner.ID != u2.ID {
		t.Fatalf("sahip yanlış: %v", err)
	}
}

func TestLiveClaimExpiry(t *testing.T) {
	s, _, done := liveService(t)
	defer done()
	ctx := context.Background()
	u, _, err := s.Register(ctx, "expire@report.gg", "sifre-1234567", "6.6.6.6", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.StartClaim(ctx, u.ID, ClaimTarget{PUUID: "puuid-X", Region: "tr1"}, 1); err != nil {
		t.Fatal(err)
	}
	// Saati ileri sar: TTL indeksi 60sn'de bir koşar, okuma yolu beklemez.
	s.now = func() time.Time { return time.Now().Add(ClaimTTL + time.Minute) }
	if _, err := s.PendingClaim(ctx, u.ID); err != ErrNoClaim {
		t.Fatalf("süresi geçmiş meydan okuma canlı görünüyor: %v", err)
	}
	if _, err := s.CompleteClaim(ctx, u.ID, 2); err != ErrNoClaim {
		t.Fatalf("süresi geçmiş meydan okuma doğrulandı: %v", err)
	}
}
