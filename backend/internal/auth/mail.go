// E-posta taşıyıcısı. **BEKLEYEN ENGEL (2026-08-19):** contact@report.gg için
// MX kaydı / e-posta sağlayıcısı henüz kurulmadı [kullanıcıda]. Bu yüzden
// taşıyıcı ENV'den seçilir ve sağlayıcı yokken sistem çalışmaya devam eder:
// SMTP_HOST tanımlıysa gerçek SMTP, değilse LogMailer (bağlantıyı sunucu
// log'una basar — dev'de doğrulama/sıfırlama akışı yine test edilebilir).
// Sağlayıcı gelince tek yapılacak: SMTP_* env'lerini vermek.
package auth

import (
	"context"
	"crypto/tls"
	"fmt"
	"log"
	"net"
	"net/smtp"
	"os"
	"strings"
	"time"
)

// Mailer sends transactional mail (doğrulama + şifre sıfırlama).
type Mailer interface {
	Send(ctx context.Context, to, subject, body string) error
	Name() string
}

// LogMailer: sağlayıcı yokken devreye giren taşıyıcı. E-postayı GÖNDERMEZ,
// gövdeyi log'a yazar — bağlantıyı log'dan alıp akış test edilebilir.
type LogMailer struct{}

func (LogMailer) Name() string { return "log" }

func (LogMailer) Send(_ context.Context, to, subject, body string) error {
	log.Printf("auth/mail (SMTP YOK — log taşıyıcısı): to=%s subject=%q\n%s", to, subject, body)
	return nil
}

// SMTPMailer: standart SMTP (STARTTLS veya doğrudan TLS). Sağlayıcı bağımsız
// — Cloudflare Email Routing tek yönlü olduğundan giden posta için ayrı bir
// SMTP sağlayıcısı (Resend/Postmark/SES/Fastmail...) gerekir.
type SMTPMailer struct {
	Host     string
	Port     string
	Username string
	Password string
	From     string
	FromName string
	// TLSMode: starttls (varsayılan, 587) | tls (465) | none (yalnız dev).
	TLSMode string
}

func (m SMTPMailer) Name() string { return "smtp:" + m.Host }

func (m SMTPMailer) Send(ctx context.Context, to, subject, body string) error {
	addr := net.JoinHostPort(m.Host, m.Port)
	from := m.From
	fromHeader := from
	if m.FromName != "" {
		fromHeader = fmt.Sprintf("%s <%s>", m.FromName, from)
	}
	msg := buildMessage(fromHeader, to, subject, body)

	d := net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	if strings.EqualFold(m.TLSMode, "tls") {
		conn, err = tls.DialWithDialer(&d, "tcp", addr, &tls.Config{ServerName: m.Host})
	} else {
		conn, err = d.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("auth/mail: dial %s: %w", addr, err)
	}
	c, err := smtp.NewClient(conn, m.Host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("auth/mail: smtp client: %w", err)
	}
	defer c.Close()

	if !strings.EqualFold(m.TLSMode, "tls") && !strings.EqualFold(m.TLSMode, "none") {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(&tls.Config{ServerName: m.Host}); err != nil {
				return fmt.Errorf("auth/mail: starttls: %w", err)
			}
		}
	}
	if m.Username != "" {
		if err := c.Auth(smtp.PlainAuth("", m.Username, m.Password, m.Host)); err != nil {
			return fmt.Errorf("auth/mail: auth: %w", err)
		}
	}
	if err := c.Mail(from); err != nil {
		return fmt.Errorf("auth/mail: MAIL FROM: %w", err)
	}
	if err := c.Rcpt(to); err != nil {
		return fmt.Errorf("auth/mail: RCPT TO: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("auth/mail: DATA: %w", err)
	}
	if _, err := w.Write([]byte(msg)); err != nil {
		return fmt.Errorf("auth/mail: write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("auth/mail: close body: %w", err)
	}
	return c.Quit()
}

// buildMessage: minimal RFC 5322 düz metin mesajı. Başlık enjeksiyonuna karşı
// konu/alıcıdaki satır sonları temizlenir.
func buildMessage(from, to, subject, body string) string {
	clean := func(s string) string {
		return strings.NewReplacer("\r", " ", "\n", " ").Replace(s)
	}
	var b strings.Builder
	fmt.Fprintf(&b, "From: %s\r\n", clean(from))
	fmt.Fprintf(&b, "To: %s\r\n", clean(to))
	fmt.Fprintf(&b, "Subject: %s\r\n", clean(subject))
	fmt.Fprintf(&b, "Date: %s\r\n", time.Now().UTC().Format(time.RFC1123Z))
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
	b.WriteString(strings.ReplaceAll(body, "\n", "\r\n"))
	return b.String()
}

// MailerFromEnv: SMTP_HOST varsa SMTPMailer, yoksa LogMailer.
// Env: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_TLS
// (starttls|tls|none), MAIL_FROM (contact@report.gg), MAIL_FROM_NAME.
func MailerFromEnv() Mailer {
	host := os.Getenv("SMTP_HOST")
	if host == "" {
		return LogMailer{}
	}
	port := os.Getenv("SMTP_PORT")
	if port == "" {
		port = "587"
	}
	from := os.Getenv("MAIL_FROM")
	if from == "" {
		from = "contact@report.gg"
	}
	name := os.Getenv("MAIL_FROM_NAME")
	if name == "" {
		name = "report.gg"
	}
	return SMTPMailer{
		Host: host, Port: port,
		Username: os.Getenv("SMTP_USER"), Password: os.Getenv("SMTP_PASS"),
		From: from, FromName: name, TLSMode: os.Getenv("SMTP_TLS"),
	}
}

// --- şablonlar (İngilizce + Türkçe tek gövdede; UI 14 dilli ama posta
// şablonlarını dile bağlamak sözlük altyapısı ister — lansmanda ayrı iş) ---

const (
	subjectVerify = "report.gg — e-posta adresini doğrula / verify your email"
	subjectReset  = "report.gg — şifre sıfırlama / password reset"
)

func verifyBody(link string) string {
	return "Merhaba,\n\nreport.gg hesabını doğrulamak için:\n" + link +
		"\n\nBağlantı 48 saat geçerlidir. Bu kaydı sen yapmadıysan bu e-postayı yok sayabilirsin.\n\n" +
		"---\nHi,\n\nVerify your report.gg account:\n" + link +
		"\n\nThe link is valid for 48 hours. If you didn't sign up, ignore this email.\n"
}

func resetBody(link string) string {
	return "Merhaba,\n\nşifreni sıfırlamak için:\n" + link +
		"\n\nBağlantı 2 saat geçerlidir. Bu isteği sen yapmadıysan hesabında bir şey değişmez.\n\n" +
		"---\nHi,\n\nReset your password:\n" + link +
		"\n\nThe link is valid for 2 hours. If you didn't request it, nothing changes.\n"
}
