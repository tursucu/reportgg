/**
 * Uygulama kabuğu.
 *
 * Akış: oturum yüklenir → yoksa **giriş kapısı** (başka hiçbir ekran render
 * edilmez) → varsa kalıcı kenar çubuğu + ekranlar.
 *
 * Mimari not: ekranlar veriyi doğrudan GraphQL'den (Rust geçidi üzerinden)
 * çeker, gömülü webview YOKTUR. Gerekçe raporda; özeti: oturum HttpOnly
 * çerezle taşınıyor, public web host'u henüz yayında değil ve gelişmiş tasarım
 * bu native bileşenlerin üstüne kurulacak.
 */
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import "./styles/theme.css";
import type { DesktopState, Settings } from "./types";
import { loadDdragon, ddPatch } from "./lib/dd";
import { usePrefs } from "./lib/prefs";
import { RouterProvider, useNav } from "./lib/router";
import { SessionProvider, useSession } from "./lib/session";
import SearchBox from "./components/SearchBox";
import { Loading } from "./components/ui";
import AuthGate from "./screens/AuthGate";
import Home from "./screens/Home";
import Champions from "./screens/Champions";
import ChampionDetail from "./screens/ChampionDetail";
import Player from "./screens/Player";
import Leaderboard from "./screens/Leaderboard";
import Live from "./screens/Live";
import Account from "./screens/Account";
import SettingsScreen from "./screens/SettingsScreen";

const STATE_EVENT = "rgg:state";

const NAV: { k: string; label: string; icon: string }[] = [
  { k: "home", label: "Ana sayfa", icon: "◆" },
  { k: "champions", label: "Şampiyonlar", icon: "▲" },
  { k: "leaderboard", label: "Liderlik", icon: "≡" },
  { k: "live", label: "Oyun", icon: "⌘" },
];

function Shell({ ddVersion }: { ddVersion: string }) {
  const { route, go, back, canBack } = useNav();
  const { me, signOut } = useSession();
  const [prefs, setPrefs] = usePrefs();
  const [live, setLive] = useState<DesktopState | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    invoke<DesktopState>("get_state").then(setLive).catch(() => {});
    invoke<Settings>("get_settings").then(setSettings).catch(() => {});
    const un = listen<DesktopState>(STATE_EVENT, (e) => setLive(e.payload));
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const patchSettings = useCallback(
    (next: Partial<Settings>) => {
      if (!settings) return;
      const merged = { ...settings, ...next };
      setSettings(merged);
      invoke<Settings>("save_settings", { settings: merged })
        .then(setSettings)
        .catch((e) => setToast(String(e)));
    },
    [settings],
  );

  const champSelectActive = live?.connection === "connected" && !!live.champion;

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <span className="mark">R</span>
          <span className="name">report.gg</span>
        </div>

        {NAV.map((n) => (
          <button
            key={n.k}
            className={`navlink${route.k === n.k ? " on" : ""}`}
            onClick={() => go({ k: n.k } as never)}
          >
            <span className="ico">{n.icon}</span>
            {n.label}
            {n.k === "live" && champSelectActive && <span className="tail">CANLI</span>}
          </button>
        ))}

        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
          <button
            className={`navlink${route.k === "account" ? " on" : ""}`}
            onClick={() => go({ k: "account" })}
          >
            <span className="ico">●</span>
            <span
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
            >
              {me?.account ? me.account.gameName : (me?.email ?? "Hesap")}
            </span>
          </button>
          <button
            className={`navlink${route.k === "settings" ? " on" : ""}`}
            onClick={() => go({ k: "settings" })}
          >
            <span className="ico">⚙</span>
            Ayarlar
          </button>
          <button className="navlink" onClick={() => void signOut()}>
            <span className="ico">⏻</span>
            Çıkış
          </button>
        </div>
      </aside>

      <div className="main">
        <div className="topbar">
          <button className="btn ghost sm" onClick={back} disabled={!canBack} title="Geri">
            ←
          </button>
          {route.k !== "home" && <SearchBox region={prefs.playerRegion} />}
          {route.k === "home" && <div style={{ flex: 1 }} />}
          <select
            value={prefs.playerRegion}
            onChange={(e) => setPrefs({ playerRegion: e.target.value })}
            style={{ width: 92, flex: "none" }}
            title="Arama bölgesi"
          >
            {["tr1", "euw1", "eun1", "kr", "na1", "br1", "jp1", "la1", "la2", "oc1", "ru", "me1", "sg2", "tw2", "vn2"].map(
              (r) => (
                <option key={r} value={r}>
                  {r.toUpperCase()}
                </option>
              ),
            )}
          </select>
        </div>

        {toast && (
          <div
            className="alert info"
            style={{ margin: "10px 22px 0", cursor: "pointer" }}
            onClick={() => setToast(null)}
          >
            {toast}
          </div>
        )}

        <div className="scroll">
          {route.k === "home" && <Home prefs={prefs} live={live} />}
          {route.k === "champions" && <Champions prefs={prefs} setPrefs={setPrefs} />}
          {route.k === "champion" && (
            <ChampionDetail name={route.name} initialRole={route.role} prefs={prefs} />
          )}
          {route.k === "player" && (
            <Player gameName={route.gameName} tagLine={route.tagLine} region={route.region} />
          )}
          {route.k === "leaderboard" && <Leaderboard prefs={prefs} setPrefs={setPrefs} />}
          {route.k === "live" && <Live state={live} settings={settings} onToast={setToast} />}
          {route.k === "account" && <Account />}
          {route.k === "settings" && (
            <SettingsScreen
              settings={settings}
              patch={patchSettings}
              prefs={prefs}
              setPrefs={setPrefs}
              ddPatchVersion={ddVersion}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function Gatekeeper({ ddVersion }: { ddVersion: string }) {
  const { status } = useSession();

  if (status === "loading") {
    return (
      <div style={{ height: "100%", display: "grid", placeItems: "center" }}>
        <Loading label="report.gg başlatılıyor…" />
      </div>
    );
  }
  // "offline" da giriş kapısına düşer: kapıda dürüst bir bağlantı hatası ve
  // "yeniden dene" var; kullanıcıyı oturumu varmış gibi içeri almayız.
  if (status !== "authed") return <AuthGate />;

  return (
    <RouterProvider>
      <Shell ddVersion={ddVersion} />
    </RouterProvider>
  );
}

export default function App() {
  const [ddVersion, setDdVersion] = useState(ddPatch());
  const [ddReady, setDdReady] = useState(false);

  useEffect(() => {
    // Tema, oturum sorgusundan önce uygulanmalı — açılışta beyaz parlama olmasın.
    try {
      const raw = localStorage.getItem("rgg.prefs.v1");
      const theme = raw ? (JSON.parse(raw).theme as string) : "dark";
      document.documentElement.setAttribute("data-theme", theme === "light" ? "light" : "dark");
    } catch {
      document.documentElement.setAttribute("data-theme", "dark");
    }
    // DDragon sözlükleri: ikon/ad çözümü buna bağlı ama BEKLEMEZ — hata
    // durumunda ekranlar ham id'lerle çalışmaya devam eder.
    loadDdragon()
      .then(setDdVersion)
      .catch(() => {})
      .finally(() => setDdReady(true));
  }, []);

  if (!ddReady) {
    return (
      <div style={{ height: "100%", display: "grid", placeItems: "center" }}>
        <Loading label="Varlıklar hazırlanıyor…" />
      </div>
    );
  }

  return (
    <SessionProvider>
      <Gatekeeper ddVersion={ddVersion} />
    </SessionProvider>
  );
}
