/**
 * Hesap ekranı: üyelik durumu, e-posta doğrulama, şifre değişimi,
 * **simge doğrulamalı Riot hesabı sahiplenme** ve çıkış.
 *
 * Sahiplenme akışı (backend `startAccountClaim` → `verifyAccountClaim`):
 * kullanıcı oyunda profil simgesini `targetIcon`'a çevirir, sonra doğrular.
 * RSO beklenmiyor — kullanıcı kararı (bkz. reportgg/CLAUDE.md).
 */
import { useState } from "react";
import { useSession } from "../lib/session";
import * as ops from "../lib/ops";
import { authErrorText, timeAgo } from "../lib/format";
import { REGIONS, regionCode } from "../lib/regions";
import { profileIcon } from "../lib/dd";
import { useNav } from "../lib/router";
import { Card, SectionLabel } from "../components/ui";

export default function Account() {
  const { me, setMe, info, signOut } = useSession();
  const { go } = useNav();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);

  // hesap sahiplenme formu
  const [riotId, setRiotId] = useState("");
  const [claimRegion, setClaimRegion] = useState("tr1");

  // şifre değişimi
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");

  if (!me) return null;

  const run = async (tag: string, fn: () => Promise<void>) => {
    setBusy(tag);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ kind: "err", text: String(e) });
    } finally {
      setBusy(null);
    }
  };

  const startClaim = () =>
    run("claim", async () => {
      const i = riotId.lastIndexOf("#");
      if (i <= 0) {
        setMsg({ kind: "err", text: "Riot kimliğini Ad#Tag biçiminde gir." });
        return;
      }
      const res = (await ops.startAccountClaim(riotId.slice(0, i).trim(), riotId.slice(i + 1).trim(), claimRegion))
        .startAccountClaim;
      if (res.error) {
        setMsg({ kind: "err", text: authErrorText(res.error.code, res.error.message) });
        return;
      }
      if (res.me) setMe(res.me);
      setMsg({ kind: "info", text: "Doğrulama başladı — oyunda profil simgeni aşağıdaki simgeye çevir." });
    });

  const verifyClaim = () =>
    run("verify", async () => {
      const res = (await ops.verifyAccountClaim()).verifyAccountClaim;
      if (res.error) {
        setMsg({ kind: "err", text: authErrorText(res.error.code, res.error.message) });
        return;
      }
      if (res.me) setMe(res.me);
      if (res.me?.account) setMsg({ kind: "ok", text: "Hesap bağlandı." });
    });

  const release = () =>
    run("release", async () => {
      const res = (await ops.releaseAccount()).releaseAccount;
      if (res.error) {
        setMsg({ kind: "err", text: authErrorText(res.error.code, res.error.message) });
        return;
      }
      if (res.me) setMe(res.me);
      setMsg({ kind: "ok", text: "Bağlantı kaldırıldı." });
    });

  const changePw = () =>
    run("pw", async () => {
      const res = (await ops.changePassword(oldPw, newPw)).changePassword;
      if (res.error) {
        setMsg({ kind: "err", text: authErrorText(res.error.code, res.error.message) });
        return;
      }
      setOldPw("");
      setNewPw("");
      setMsg({ kind: "ok", text: "Şifre güncellendi." });
    });

  const resend = () =>
    run("resend", async () => {
      await ops.resendVerification();
      setMsg({ kind: "info", text: "Doğrulama e-postası kuyruğa alındı." });
    });

  const claim = me.pendingClaim;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 780 }}>
      <h1 className="page-title">Hesap</h1>

      {msg && <div className={`alert ${msg.kind}`}>{msg.text}</div>}

      <Card>
        <SectionLabel>Üyelik</SectionLabel>
        <div className="rowline" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>{me.email}</div>
            <div className="rowline" style={{ gap: 7, marginTop: 6 }}>
              <span className="pill">{me.plan === "premium" ? "Premium" : "Ücretsiz"}</span>
              <span className={`pill ${me.emailVerified ? "win" : "loss"}`}>
                {me.emailVerified ? "E-posta doğrulandı" : "E-posta doğrulanmadı"}
              </span>
            </div>
          </div>
          {!me.emailVerified && (
            <button className="btn sm" onClick={resend} disabled={busy === "resend"}>
              {busy === "resend" && <span className="spin" />}
              Doğrulamayı yeniden gönder
            </button>
          )}
          <button className="btn sm" onClick={() => void signOut()}>
            Çıkış yap
          </button>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 10 }}>
          Masaüstü uygulaması ücretsizdir. Premium yalnız web'deki derin analizi kapsar.
        </div>
      </Card>

      <Card>
        <SectionLabel>Riot hesabı</SectionLabel>

        {me.account ? (
          <div className="rowline" style={{ gap: 12 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>
                {me.account.gameName}
                <span style={{ color: "var(--faint)", fontWeight: 400 }}>#{me.account.tagLine}</span>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--mut)" }}>
                {regionCode(me.account.region)} · bağlandı {timeAgo(Date.parse(me.account.claimedAt))}
              </div>
            </div>
            <button
              className="btn sm"
              onClick={() =>
                go({
                  k: "player",
                  gameName: me.account!.gameName,
                  tagLine: me.account!.tagLine,
                  region: me.account!.region,
                })
              }
            >
              Profilimi aç
            </button>
            <button className="btn sm" onClick={release} disabled={busy === "release"}>
              {busy === "release" && <span className="spin" />}
              Bağlantıyı kaldır
            </button>
          </div>
        ) : claim ? (
          <div>
            <div className="rowline" style={{ gap: 16, alignItems: "flex-start" }}>
              <div style={{ textAlign: "center" }}>
                <img
                  src={profileIcon(claim.targetIcon)}
                  width={72}
                  height={72}
                  style={{ borderRadius: 14, border: "2px solid var(--accent)" }}
                  alt=""
                />
                <div style={{ fontSize: 11, color: "var(--accent-text)", fontWeight: 700, marginTop: 5 }}>
                  bu simgeye geç
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>
                  {claim.gameName}#{claim.tagLine} · {regionCode(claim.region)}
                </div>
                <ol style={{ margin: "8px 0", paddingLeft: 18, color: "var(--sub)", fontSize: 13, lineHeight: 1.75 }}>
                  <li>League istemcisinde profilini aç.</li>
                  <li>Profil simgeni yukarıdaki simgeyle değiştir.</li>
                  <li>Aşağıdaki düğmeye bas — profil Riot'tan tazelenip kontrol edilir.</li>
                </ol>
                <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
                  Süre: {timeAgo(Date.parse(claim.expiresAt))} (bitiş {new Date(claim.expiresAt).toLocaleString("tr-TR")})
                </div>
                <button className="btn primary sm" style={{ marginTop: 10 }} onClick={verifyClaim} disabled={busy === "verify"}>
                  {busy === "verify" && <span className="spin" />}
                  Doğrula
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <p style={{ color: "var(--mut)", marginTop: 0, fontSize: 13 }}>
              Riot hesabını bağladığında profilin uygulamada bir tık uzağında olur.
              Doğrulama profil simgesiyle yapılır — şifre istenmez, Riot'a giriş yapılmaz.
            </p>
            <div className="rowline" style={{ gap: 8 }}>
              <input
                type="text"
                value={riotId}
                placeholder="Ad#Tag"
                onChange={(e) => setRiotId(e.target.value)}
                style={{ maxWidth: 260 }}
              />
              <select value={claimRegion} onChange={(e) => setClaimRegion(e.target.value)} style={{ width: 190 }}>
                {REGIONS.map((r) => (
                  <option key={r.platform} value={r.platform}>
                    {r.code} — {r.label}
                  </option>
                ))}
              </select>
              <button className="btn primary sm" onClick={startClaim} disabled={busy === "claim"}>
                {busy === "claim" && <span className="spin" />}
                Doğrulamayı başlat
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel>Şifre</SectionLabel>
        <div className="rowline" style={{ gap: 8 }}>
          <input
            type="password"
            value={oldPw}
            placeholder="Mevcut şifre"
            autoComplete="current-password"
            onChange={(e) => setOldPw(e.target.value)}
          />
          <input
            type="password"
            value={newPw}
            placeholder="Yeni şifre (min 8)"
            autoComplete="new-password"
            onChange={(e) => setNewPw(e.target.value)}
          />
          <button
            className="btn sm"
            onClick={changePw}
            disabled={busy === "pw" || oldPw.length < 1 || newPw.length < 8}
            style={{ flex: "none" }}
          >
            {busy === "pw" && <span className="spin" />}
            Değiştir
          </button>
        </div>
      </Card>

      <div style={{ fontSize: 11.5, color: "var(--faint3)" }}>
        report.gg masaüstü v{info?.version} · {info?.platform} · API {info?.apiUrl}
      </div>
    </div>
  );
}
