/**
 * Giriş kapısı — oturum yoksa uygulamanın TEK ekranı.
 *
 * Google butonu `authConfig.googleEnabled` false olduğu sürece gizlenir
 * (backend'de client env'i yok). E-posta/şifre yolu tam çalışır.
 * Şifre sıfırlama e-postası `mailer` "log" iken gerçekten gönderilmez —
 * kullanıcıyı yanıltmamak için ekranda söyleniyor.
 */
import { useState } from "react";
import { useSession } from "../lib/session";
import * as ops from "../lib/ops";
import { authErrorText } from "../lib/format";

type Mode = "login" | "register" | "forgot";

export default function AuthGate() {
  const { config, info, netError, refresh, setMe } = useSession();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "forgot") {
        await ops.requestPasswordReset(email.trim());
        setNotice(
          config?.mailer && config.mailer !== "log"
            ? "Sıfırlama bağlantısı e-postana gönderildi."
            : "İstek alındı. Not: sunucuda e-posta sağlayıcısı henüz tanımlı değil (mailer=log), bağlantı gerçekten gönderilmedi.",
        );
        setBusy(false);
        return;
      }
      const res =
        mode === "login"
          ? (await ops.login(email.trim(), password)).login
          : (await ops.register(email.trim(), password)).register;
      if (res.error) {
        setError(authErrorText(res.error.code, res.error.message));
      } else if (res.me) {
        setMe(res.me);
      } else {
        setError("Beklenmeyen yanıt: oturum açılmadı.");
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gate">
      <div className="hero">
        <div className="brand" style={{ padding: 0, marginBottom: 6 }}>
          <span className="mark">R</span>
          <span className="name" style={{ fontSize: 22 }}>
            report.gg
          </span>
        </div>
        <h1 className="serif" style={{ fontSize: 34, lineHeight: 1.15, margin: "6px 0 2px", maxWidth: 420 }}>
          Oyunun içinde, oyunun hızında.
        </h1>
        <p style={{ color: "var(--sub)", maxWidth: 400, margin: 0 }}>
          Masaüstü uygulaması <b>tamamen ücretsiz</b>. Şampiyon seçiminde rünlerini,
          büyülerini ve eşya setini League istemcisine tek tıkla (ya da otomatik) yazar;
          web'deki analizin tamamı da burada.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 13, marginTop: 12 }}>
          <div className="feat">
            <span style={{ fontSize: 17 }}>⚡</span>
            <span>
              <span className="b">Otomatik rün aktarımı</span>
              <br />
              <span style={{ color: "var(--mut)" }}>
                Şampiyonunu kilitle, sayfa hazır olsun. Kendi sayfaların izinsiz silinmez.
              </span>
            </span>
          </div>
          <div className="feat">
            <span style={{ fontSize: 17 }}>📊</span>
            <span>
              <span className="b">Şampiyon ve oyuncu analizi</span>
              <br />
              <span style={{ color: "var(--mut)" }}>
                Tier list, build workbench, profil ve maç geçmişi — web ile aynı veri.
              </span>
            </span>
          </div>
          <div className="feat">
            <span style={{ fontSize: 17 }}>🔒</span>
            <span>
              <span className="b">Oyun dosyalarına dokunulmaz</span>
              <br />
              <span style={{ color: "var(--mut)" }}>
                Her yazım League Client'ın kendi yerel API'sinden geçer.
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="form-wrap">
        <form onSubmit={submit}>
          <div style={{ marginBottom: 4 }}>
            <h2 className="serif" style={{ fontSize: 22, margin: "0 0 4px" }}>
              {mode === "login" ? "Giriş yap" : mode === "register" ? "Hesap oluştur" : "Şifreni sıfırla"}
            </h2>
            <p style={{ color: "var(--mut)", margin: 0, fontSize: 13 }}>
              {mode === "forgot"
                ? "E-postanı gir, sıfırlama bağlantısı gönderelim."
                : "Uygulamayı kullanmak için hesap gerekir — ücretsizdir."}
            </p>
          </div>

          {netError && (
            <div className="alert err">
              Sunucuya ulaşılamıyor: {netError}
              <div style={{ fontWeight: 400, marginTop: 4 }}>
                API ucu: <code>{info?.apiUrl}</code>
              </div>
            </div>
          )}
          {error && <div className="alert err">{error}</div>}
          {notice && <div className="alert ok">{notice}</div>}

          <div>
            <label className="field-label" htmlFor="email">
              E-posta
            </label>
            <input
              id="email"
              type="email"
              value={email}
              autoFocus
              required
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sen@ornek.com"
            />
          </div>

          {mode !== "forgot" && (
            <div>
              <label className="field-label" htmlFor="pw">
                Şifre
              </label>
              <input
                id="pw"
                type="password"
                value={password}
                required
                minLength={8}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "en az 8 karakter" : "••••••••"}
              />
            </div>
          )}

          <button className="btn primary" type="submit" disabled={busy} style={{ marginTop: 4 }}>
            {busy && <span className="spin" />}
            {mode === "login" ? "Giriş yap" : mode === "register" ? "Hesabı oluştur" : "Bağlantı gönder"}
          </button>

          {config?.googleEnabled && (
            <button type="button" className="btn" onClick={() => void refresh()}>
              Google ile devam et
            </button>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 2 }}>
            {mode === "login" ? (
              <>
                <a className="link" onClick={() => setMode("register")}>
                  Hesabın yok mu? Kayıt ol
                </a>
                <a className="link" onClick={() => setMode("forgot")}>
                  Şifremi unuttum
                </a>
              </>
            ) : (
              <a className="link" onClick={() => setMode("login")}>
                ← Girişe dön
              </a>
            )}
          </div>

          {netError && (
            <button type="button" className="btn ghost" onClick={() => void refresh()}>
              Bağlantıyı yeniden dene
            </button>
          )}

          <p style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 6, lineHeight: 1.5 }}>
            report.gg, Riot Games tarafından onaylanmış veya desteklenen bir ürün değildir.
            Uygulama hiçbir oyun dosyasını okumaz veya değiştirmez.
          </p>
        </form>
      </div>
    </div>
  );
}
