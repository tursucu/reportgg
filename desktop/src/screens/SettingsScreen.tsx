/** Ayarlar — aktarım davranışı (Rust'ta diskte), görünüm ve tanılama. */
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ApplyMode, BuildSource, LockfileProbe, Settings } from "../types";
import { TIER_LABELS } from "../lib/format";
import { REGIONS } from "../lib/regions";
import { Card, SectionLabel, Segmented, Toggle } from "../components/ui";
import type { Prefs } from "../lib/prefs";

export default function SettingsScreen({
  settings,
  patch,
  prefs,
  setPrefs,
  ddPatchVersion,
}: {
  settings: Settings | null;
  patch: (p: Partial<Settings>) => void;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  ddPatchVersion: string;
}) {
  const [probe, setProbe] = useState<LockfileProbe | null>(null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 780 }}>
      <h1 className="page-title">Ayarlar</h1>

      <Card>
        <SectionLabel>Aktarım</SectionLabel>
        {settings ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <div style={{ fontSize: 12.5, color: "var(--mut)", marginBottom: 6 }}>
                Şampiyon kilitlendiğinde ne olsun?
              </div>
              <Segmented<ApplyMode>
                value={settings.mode}
                onChange={(mode) => patch({ mode })}
                options={[
                  { value: "auto", label: "Otomatik" },
                  { value: "oneClick", label: "Tek tık" },
                  { value: "off", label: "Kapalı" },
                ]}
              />
            </div>

            <div>
              <div style={{ fontSize: 12.5, color: "var(--mut)", marginBottom: 6 }}>Build kaynağı</div>
              <Segmented<BuildSource>
                value={settings.source}
                onChange={(source) => patch({ source })}
                options={[
                  { value: "mostPopular", label: "En popüler" },
                  { value: "highestWinrate", label: "En yüksek WR" },
                  { value: "matchupSpecific", label: "Matchup'a özel" },
                ]}
              />
            </div>

            <div>
              <div style={{ fontSize: 12.5, color: "var(--mut)", marginBottom: 2 }}>Yazılacaklar</div>
              <Toggle on={settings.applyRunes} onChange={(v) => patch({ applyRunes: v })} label="Rün sayfası" />
              <Toggle on={settings.applySpells} onChange={(v) => patch({ applySpells: v })} label="Sihirdar büyüleri" />
              <Toggle on={settings.applyItemSets} onChange={(v) => patch({ applyItemSets: v })} label="Eşya seti" />
              <Toggle
                on={settings.recycleRunePageWhenFull}
                onChange={(v) => patch({ recycleRunePageWhenFull: v })}
                label="Boş yuva yoksa en sondaki sayfayı geri dönüştür"
              />
              <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 4 }}>
                Kapalıyken kendi rün sayfaların asla silinmez; yuva doluysa aktarım uyarı verir.
              </div>
            </div>

            <div className="rowline" style={{ gap: 10 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, color: "var(--mut)", marginBottom: 6 }}>Kademe</div>
                <select value={settings.tier} onChange={(e) => patch({ tier: e.target.value })}>
                  {Object.entries(TIER_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, color: "var(--mut)", marginBottom: 6 }}>Bölge</div>
                <select value={settings.region} onChange={(e) => patch({ region: e.target.value })}>
                  <option value="GLOBAL">Tüm bölgeler</option>
                  {REGIONS.map((r) => (
                    <option key={r.platform} value={r.platform}>
                      {r.code} — {r.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="alert info">
              v1 kapsamı <b>yalnız dereceli</b> (queue 420/440). ARAM/Arena/URF build verisi
              backend'de henüz toplanmıyor; o kuyruklarda aktarım yapılmaz.
            </div>
          </div>
        ) : (
          <span style={{ color: "var(--mut)" }}>Ayarlar yükleniyor…</span>
        )}
      </Card>

      <Card>
        <SectionLabel>Görünüm</SectionLabel>
        <div className="rowline" style={{ gap: 12 }}>
          <span style={{ flex: 1, fontSize: 13 }}>Tema</span>
          <Segmented<"dark" | "light">
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme })}
            options={[
              { value: "dark", label: "Koyu" },
              { value: "light", label: "Açık" },
            ]}
          />
        </div>
      </Card>

      <Card>
        <SectionLabel>Tanılama</SectionLabel>
        <div className="rowline" style={{ gap: 10 }}>
          <button className="btn sm" onClick={() => invoke<LockfileProbe>("probe_lockfile").then(setProbe)}>
            Lockfile'ı ara
          </button>
          <span style={{ fontSize: 12, color: "var(--faint)" }}>
            API ucu: {settings?.apiUrl} · DDragon {ddPatchVersion}
          </span>
        </div>
        {probe && (
          <div style={{ marginTop: 12, fontSize: 11.5, fontFamily: "ui-monospace, Menlo, monospace" }}>
            {probe.candidates.map((c) => (
              <div key={c} style={{ color: probe.found === c ? "var(--win)" : "var(--faint)" }}>
                {probe.found === c ? "✓ " : "· "}
                {c}
              </div>
            ))}
            <div style={{ marginTop: 6, color: probe.credentials ? "var(--win)" : "var(--loss)" }}>
              {probe.credentials
                ? `Bulundu — port ${probe.credentials.port} (${probe.credentials.protocol})`
                : probe.error}
            </div>
          </div>
        )}
        <div style={{ fontSize: 11.5, color: "var(--faint)", marginTop: 12, lineHeight: 1.6 }}>
          Uygulama hiçbir oyun dosyasını okumaz veya değiştirmez. Eşya setleri dahil her
          yazım League Client'ın yerel HTTP API'sinden geçer.
        </div>
      </Card>
    </div>
  );
}
