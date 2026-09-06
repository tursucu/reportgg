/**
 * Oyun ekranı — League Client bağlantısı + şampiyon seçimi + aktarım.
 *
 * Veri Rust süpervizöründen `rgg:state` olayıyla akar; bu ekran onu çizer ve
 * "Şimdi aktar" komutunu tetikler. Aktarımın kendisi Rust'ta (lcu/apply.rs).
 */
import { useCallback, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ApplyOutcome, DesktopState, LockfileProbe, Settings } from "../types";
import { QUEUE_NAMES, SPELL_NAMES } from "../types";
import { champName } from "../lib/dd";
import { ROLE_NAMES, dec, num, pct, wr } from "../lib/format";
import { useNav } from "../lib/router";
import {
  Card,
  ChampIcon,
  Empty,
  ItemIcon,
  PerkIcon,
  SectionLabel,
  ShardIcon,
  SpellIcon,
  WinRate,
} from "../components/ui";

function planNoteText(n: unknown): string {
  if (n === "roleUnknown") return "Rol çözülemedi — tüm roller birleşik veri kullanıldı.";
  if (typeof n === "object" && n !== null) {
    if ("matchupUnavailable" in n) return "Matchup'a özel veri yok — en yüksek kazanma oranına düşüldü.";
    if ("lowSample" in n) {
      const g = (n as { lowSample: { games: number } }).lowSample.games;
      return `Düşük örneklem (${g} maç) — sonuç oynak olabilir.`;
    }
  }
  return String(n);
}

export default function Live({
  state,
  settings,
  onToast,
}: {
  state: DesktopState | null;
  settings: Settings | null;
  onToast: (s: string) => void;
}) {
  const { go } = useNav();
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<LockfileProbe | null>(null);

  const applyNow = useCallback(async () => {
    setBusy(true);
    try {
      const out = await invoke<ApplyOutcome>("apply_now");
      const bits: string[] = [];
      if (out.runesPageId) bits.push("rün sayfası");
      if (out.spells) bits.push("büyüler");
      if (out.itemSetTitle) bits.push("eşya seti");
      onToast(
        out.warnings.length
          ? out.warnings.join(" · ")
          : bits.length
            ? `Aktarıldı: ${bits.join(", ")}`
            : "Aktarılacak bir şey bulunamadı.",
      );
    } catch (e) {
      onToast(String(e));
    } finally {
      setBusy(false);
    }
  }, [onToast]);

  const connected = state?.connection === "connected";
  const plan = state?.plan ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="rowline" style={{ justifyContent: "space-between" }}>
        <div>
          <h1 className="page-title">Oyun</h1>
          <div style={{ color: "var(--mut)", fontSize: 13, marginTop: 3 }}>
            League Client açıkken şampiyon seçimi burada canlı izlenir.
          </div>
        </div>
        <span className="pill" style={{ background: connected ? "var(--win-pill)" : "var(--t06)", color: connected ? "var(--win)" : "var(--mut)" }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: connected ? "var(--win)" : "var(--faint2)",
              display: "inline-block",
            }}
          />
          {connected ? `${state?.summoner ?? "Bağlı"} · :${state?.port ?? "?"}` : "İstemci bekleniyor"}
        </span>
      </div>

      {!connected && (
        <Card>
          <Empty
            title="League Client çalışmıyor"
            hint={
              <>
                İstemciyi açtığında bu panel kendiliğinden dolar — uygulama arka planda
                lockfile'ı yoklar. Oyun dosyalarına dokunulmaz; yalnız istemcinin kendi
                yerel API'si kullanılır.
              </>
            }
          />
          <div style={{ display: "flex", justifyContent: "center", marginTop: 4 }}>
            <button className="btn sm" onClick={() => invoke<LockfileProbe>("probe_lockfile").then(setProbe)}>
              Lockfile'ı ara (tanılama)
            </button>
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
        </Card>
      )}

      {connected && !state?.champion && (
        <Card>
          <Empty
            title={`Faz: ${state?.phase || "None"}`}
            hint="Şampiyon seçimi başladığında build planı otomatik hazırlanır."
          />
        </Card>
      )}

      {connected && state?.champion && (
        <>
          <Card>
            <div className="rowline" style={{ gap: 14 }}>
              <ChampIcon id={state.champion} size={54} />
              <div>
                <div className="rowline" style={{ gap: 8 }}>
                  <span className="serif" style={{ fontSize: 19 }}>
                    {champName(state.champion)}
                  </span>
                  <span className={`pill ${state.locked ? "win" : ""}`}>
                    {state.locked ? "kilitli" : "seçiliyor"}
                  </span>
                </div>
                <div style={{ color: "var(--mut)", fontSize: 13 }}>
                  {state.role ? (ROLE_NAMES[state.role] ?? state.role) : "rol bilinmiyor"}
                  {state.opponent ? ` · rakip ${champName(state.opponent)}` : ""}
                  {state.queueId ? ` · ${QUEUE_NAMES[state.queueId] ?? `Kuyruk ${state.queueId}`}` : ""}
                </div>
              </div>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <button className="btn sm" onClick={() => go({ k: "champion", name: state.champion! })}>
                  Şampiyon sayfası
                </button>
                <button
                  className="btn primary sm"
                  disabled={!plan || busy || settings?.mode === "off"}
                  onClick={applyNow}
                >
                  {busy && <span className="spin" />}
                  Şimdi aktar
                </button>
              </div>
            </div>

            {!state.ranked && (
              <div className="alert info" style={{ marginTop: 12 }}>
                v1 yalnız <b>dereceli</b> maçlarda aktarım yapar (queue 420/440). Diğer
                modların build verisi backend'de henüz toplanmıyor.
              </div>
            )}
            {state.error && (
              <div className="alert err" style={{ marginTop: 12 }}>
                {state.error}
              </div>
            )}
            {state.message && !state.error && (
              <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--mut)" }}>{state.message}</div>
            )}
          </Card>

          {plan && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, alignItems: "start" }}>
              <Card>
                <div className="rowline" style={{ justifyContent: "space-between", marginBottom: 10 }}>
                  <SectionLabel style={{ marginBottom: 0 }}>Aktarılacak rün sayfası</SectionLabel>
                  {plan.runes && <WinRate value={wr(plan.runes.wins, plan.runes.games)} games={plan.runes.games} />}
                </div>
                {plan.runes ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                    <div className="rowline" style={{ gap: 10 }}>
                      <PerkIcon id={plan.runes.primaryStyle} size={20} />
                      <div style={{ display: "flex", gap: 6 }}>
                        {plan.runes.primary.map((p, i) => (
                          <PerkIcon key={`${p}-${i}`} id={p} size={i === 0 ? 34 : 25} />
                        ))}
                      </div>
                    </div>
                    <div className="rowline" style={{ gap: 10 }}>
                      <PerkIcon id={plan.runes.subStyle} size={20} />
                      <div style={{ display: "flex", gap: 6 }}>
                        {plan.runes.secondary.map((p, i) => (
                          <PerkIcon key={`${p}-${i}`} id={p} size={25} />
                        ))}
                      </div>
                    </div>
                    <div className="rowline" style={{ gap: 10 }}>
                      <span style={{ width: 20, textAlign: "center", color: "var(--faint)", fontSize: 11 }}>±</span>
                      <div style={{ display: "flex", gap: 6 }}>
                        {plan.runes.shards.map((s, i) => (
                          <ShardIcon key={`${s}-${i}`} id={s} size={19} />
                        ))}
                      </div>
                    </div>
                    {plan.spells && (
                      <>
                        <div className="divider" />
                        <div className="rowline" style={{ gap: 8 }}>
                          <SpellIcon id={plan.spells[0]} size={26} />
                          <SpellIcon id={plan.spells[1]} size={26} />
                          <span style={{ color: "var(--mut)", fontSize: 12.5 }}>
                            {SPELL_NAMES[plan.spells[0]] ?? plan.spells[0]} ·{" "}
                            {SPELL_NAMES[plan.spells[1]] ?? plan.spells[1]}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <span style={{ color: "var(--mut)" }}>Rün planı yok.</span>
                )}
              </Card>

              <Card>
                <SectionLabel>Eşya seti</SectionLabel>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 11.5, color: "var(--mut)", marginBottom: 5 }}>Başlangıç</div>
                    <div className="rowline" style={{ gap: 6 }}>
                      {plan.starterItems.map((id, i) => (
                        <ItemIcon key={`${id}-${i}`} id={id} size={28} />
                      ))}
                      {plan.starterItems.length === 0 && <span style={{ color: "var(--faint3)" }}>—</span>}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: "var(--mut)", marginBottom: 5 }}>Çekirdek</div>
                    <div className="rowline" style={{ gap: 6 }}>
                      {plan.coreItems.map((id, i) => (
                        <ItemIcon key={`${id}-${i}`} id={id} size={28} />
                      ))}
                      {plan.coreItems.length === 0 && <span style={{ color: "var(--faint3)" }}>—</span>}
                    </div>
                  </div>
                  {plan.lateItems.map(([slot, ids]) => (
                    <div key={slot}>
                      <div style={{ fontSize: 11.5, color: "var(--mut)", marginBottom: 5 }}>{slot}. eşya</div>
                      <div className="rowline" style={{ gap: 6 }}>
                        {ids.map((id, i) => (
                          <ItemIcon key={`${id}-${i}`} id={id} size={24} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="divider" style={{ margin: "12px 0" }} />
                <div style={{ fontSize: 11.5, color: "var(--faint)" }}>
                  {plan.champion}
                  {plan.role ? ` · ${ROLE_NAMES[plan.role] ?? plan.role}` : ""} · {plan.tier} · yama{" "}
                  {plan.patch} · yama örneklemi {num(plan.totalMatches)} maç
                </div>
                {plan.notes.length > 0 && (
                  <ul style={{ margin: "8px 0 0", paddingLeft: 17, color: "var(--loss)", fontSize: 12 }}>
                    {plan.notes.map((n, i) => (
                      <li key={i}>{planNoteText(n)}</li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {state.lastApply && (
            <Card>
              <SectionLabel>Son aktarım</SectionLabel>
              <div style={{ fontSize: 13, color: "var(--sub)" }}>
                {state.lastApply.runesPageId ? `Rün sayfası #${state.lastApply.runesPageId} yazıldı. ` : ""}
                {state.lastApply.spells ? "Büyüler ayarlandı. " : ""}
                {state.lastApply.itemSetTitle ? `Eşya seti: ${state.lastApply.itemSetTitle}` : ""}
              </div>
              {state.lastApply.warnings.length > 0 && (
                <ul style={{ margin: "8px 0 0", paddingLeft: 17, color: "var(--loss)", fontSize: 12 }}>
                  {state.lastApply.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}

      {plan && plan.runes && (
        <div style={{ fontSize: 11.5, color: "var(--faint3)" }}>
          Kaynak: {plan.source === "mostPopular" ? "en popüler" : plan.source === "highestWinrate" ? "en yüksek kazanma oranı" : "matchup'a özel"} ·
          seçilen sayfa {pct(wr(plan.runes.wins, plan.runes.games))} kazanma, {dec(plan.runes.games, 0)} maç
        </div>
      )}
    </div>
  );
}
