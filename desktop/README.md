# report.gg masaüstü

op.gg / Mobalytics masaüstü istemcileri desenli **ücretsiz** uygulama:
web'deki arama/şampiyon/oyuncu ekranları + League Client'a **rün sayfası,
sihirdar büyüsü ve eşya seti aktarımı**. Tauri v2 (Rust çekirdek + React
arayüz), Windows öncelikli.

**Kullanım için hesap ZORUNLU.** Oturum yoksa uygulama giriş kapısını gösterir,
başka hiçbir ekran render edilmez. Oturum kalıcıdır (aşağıya bakınız).

**Aktarım kapsamı v1: yalnız dereceli maçlar (queue 420/440).** Diğer
kuyruklarda aktarım yapılmaz; ARAM/Arena/URF build verisi backend'de henüz
toplanmıyor (`rgg-backend`: queue 450/1700/1900 ingest+agregasyonu ön koşuldur).

## Sert sınır — oyun dosyalarına dokunulmaz

Uygulama **hiçbir oyun dosyasını okumaz veya yazmaz.** Eşya setleri dahil her
yazım League Client'ın yerel HTTP API'sinden (LCU) geçer:

| İş | Uç |
|---|---|
| Kimlik | `lockfile` → `Basic base64("riot:<token>")` |
| Olaylar | `wss://127.0.0.1:<port>/` → `OnJsonApiEvent_lol-champ-select_v1_session` |
| Rün sayfası | `GET/POST/DELETE /lol-perks/v1/pages`, `PUT /lol-perks/v1/currentpage` |
| Spell | `PATCH /lol-champ-select/v1/session/my-selection` |
| Eşya seti | `PUT /lol-item-sets/v1/item-sets/{summonerId}/sets` |

`tests/lcu_write.rs::every_write_goes_through_lcu_endpoints_only` bu sınırı
testle bekçiliyor: giden her isteğin yolu `/lol-` ile başlamak zorunda.

Kullanıcının kendi rün sayfaları **izinsiz silinmez**. Yuva doluysa uygulama
hata döner; "geri dönüştür" ayarı açıkça işaretlenmedikçe silme yapılmaz.

## Mimari kararı: ağ Rust'ta, ekranlar native

Ekranlar veriyi **doğrudan GraphQL'den** çeker; gömülü site/webview YOKTUR.
Tüm ağ trafiği Rust katmanından geçer (`gql` Tauri komutu):

```
React ekranları ── invoke("gql", {query, variables}) ──▶ Rust ApiClient
   (src/lib/ops.ts: sorgu gövdeleri)                      (çerez kavanozu + reqwest)
                                                              │
                                                              ▼
                                                     report.gg GraphQL
```

Neden webview'den `fetch` değil:

1. **Oturum HttpOnly çerezle taşınıyor** (`rgg_session`, SameSite=Lax). Webview
   kaynağı (`tauri://localhost`) backend'e göre çapraz-kaynaktır: Lax çerez
   XHR'a takılmaz ve CORS allowlist'ine ayrı origin eklemek gerekirdi.
2. **Kalıcılık.** Webview çerez deposunun ömrü platforma bağlı (WebView2 /
   WKWebView). Kavanoz Rust'ta, `session.json` içinde (unix'te 0600) — yeniden
   açılışta giriş sorulmaz.
3. **Dar CSP.** Webview hiç ağ görmediği için `connect-src` yalnız `ipc:` +
   DDragon; XSS yüzeyinden veri sızdırma yolu yok.
4. **Süpervizör aynı istemciyi paylaşır** — champ select build'i UI açık
   olmasa da çekilir.

Şema bilgisi arayüzde kalır (`src/lib/ops.ts`, web'deki `gqlOps.server.ts`
kuralının karşılığı); Rust katmanı yalnız taşıyıcıdır ve şemayı bilmez —
**yeni ekran eklemek Rust'a dokunmayı gerektirmez.**

## Mimari — dosyalar

```
src-tauri/src/
  lcu/lockfile.rs   lockfile keşfi (platform soyut) + ayrıştırma + süreç yedeği
  lcu/client.rs     REST istemcisi (yalnız loopback, self-signed sertifika)
  lcu/models.rs     champ select / gameflow / perk / item-set modelleri
  lcu/events.rs     WebSocket abonelik + çerçeve çözümleme
  lcu/apply.rs      rün + spell + eşya seti yazımı
  api/mod.rs        GraphQL taşıyıcı (genel `query` + championDetail sözleşmesi)
  api/jar.rs        kalıcı çerez kavanozu (oturum)
  build_plan.rs     championDetail → somut plan (kaynak seçimi; saf, testli)
  settings.rs       otomatik | tek-tık | kapalı · en popüler | en yüksek WR
  supervisor.rs     bağlantı döngüsü + otomatik aktarım tetikleyicisi

src/
  App.tsx           kabuk: giriş kapısı → kenar çubuğu + ekranlar
  lib/ops.ts        TÜM GraphQL sorgu gövdeleri (tek yer)
  lib/gql.ts        invoke sarmalayıcı · lib/session.tsx oturum bağlamı
  lib/dd.ts         DDragon varlıkları + şampiyon/rün/eşya sözlükleri
  lib/router.tsx    tipli mini yönlendirici (geri yığınlı)
  lib/format.ts     Türkçe etiketler, tier renkleri, biçimleme
  screens/          AuthGate · Home · Champions · ChampionDetail · Player ·
                    Leaderboard · Live (LCU) · Account · SettingsScreen
  styles/theme.css  Riftline jetonları (web globals.css ile birebir)
  types.ts          Rust ↔ TS sözleşmesi (state/settings/plan)
```

Tasarım dili web ile aynı: Riftline paleti (terracotta `#bc5a3c`, sıcak krem/
koyu kahve yüzeyler), Lora display + Karla metin (yazı tipleri `public/fonts/`
içinde yerel), 16px yumuşak kartlar. Varsayılan tema koyu; ayarlardan açığa
geçilir — ikisi de web'in jeton değerleri.

## Geliştirme

```bash
npm install
npm run tauri:dev          # uygulama
npm run build              # tsc + vite (ön yüz)
cd src-tauri && cargo test # 59 test (+2 ignored: gerçek backend / gerçek istemci)
npm run tauri:build        # sürüm paketi
```

Backend'in yerelde ayakta olması gerekir (`http://127.0.0.1:8080/query`).
Farklı bir uç için: `REPORTGG_API_URL=...`.

Gerçek servislere karşı işaretli testler:

```bash
# backend :8080 ayaktayken
cargo test --test session -- --ignored
# League Client açıkken (SALT OKUNUR — hiçbir yazma yapmaz)
cargo test --test live_lcu -- --ignored --nocapture
```

### League istemcisi olmadan deneme

`cargo run --example fake_lcu` sahte bir istemci ayağa kaldırır: tek portta
REST + WebSocket sunar ve gerçek biçimde bir lockfile yazar.

```bash
cd src-tauri && cargo run --example fake_lcu     # 1. terminal
REPORTGG_LCU_LOCKFILE="<yazdırılan yol>" npm run tauri:dev   # 2. terminal
```

`REPORTGG_LCU_LOCKFILE` üretimde de geçerlidir — standart dışı kurulumlarda
lockfile yolunu elle göstermek için kullanılır.

## Gerçek istemciyle doğrulananlar (2026-08-20, macOS · League 16.16 · EUW)

`tests/live_lcu.rs` ile, **salt okunur**:

- ✅ Lockfile keşfi: `/Applications/League of Legends.app/Contents/LoL/lockfile`
- ✅ Basic auth + **https** REST (kendi imzalı sertifika kabul ediliyor)
- ✅ **wss el sıkışması** gerçek istemciyle (sahte istemci düz `ws` kullanıyordu)
- ✅ `champion-summary` takma ad sözlüğü (103 → Ahri)
- ✅ Rün yuvası semantiği: `ownedPageCount` **kapasitedir**, var olan sayfa
  sayısı değil (3 sayfa varken `ownedPageCount: 6`, `canAddCustomPage: true`).
  `apply_runes` artık önce istemcinin `canAddCustomPage` cevabına uyar,
  alan yoksa kapasite karşılaştırmasına düşer.

## HÂLÂ DOĞRULANMAMIŞ

1. **Windows lockfile yolu** (`%LOCALAPPDATA%\Riot Games\League of Legends\lockfile`)
   ve süreç komut satırı yedeği — Windows makine ister.
2. **Gerçek champ select'te YAZMA**: `POST /lol-perks/v1/pages` gövdesinin
   kabulü, sayfanın gerçekten aktif olması, `PATCH .../my-selection` ile spell
   değişiminin ban/pick fazında kabulü, eşya setinin oyun içi mağazada
   görünmesi. Bunlar kullanıcının canlı hesabına yazar — **açık onay ister**,
   ajan kendiliğinden yapmadı.
3. Solo/duo champ select'te `theirTeam[].assignedPosition` gerçekten boş mu —
   matchup çözümü buna bağlı (boşsa kod sessizce genel kaynağa düşer).

## Bekleyen bağımlılıklar

- **Public GraphQL host'u** — `api.report.gg` (veya eşdeğeri) yayında değil;
  üretim derlemesi şu an veri çekemez (`settings.rs::default_api_url`).
  Frontend `/api/gql` proxy'siyle sunucu tarafında konuşuyor; masaüstünün
  doğrudan konuşabileceği bir uç gerekiyor. `rgg-backend` + kullanıcı işi.
- **Auto-update imza anahtarı** — `tauri.conf.json > plugins.updater.pubkey`
  boş. `npm run tauri signer generate` ile üretilip özel anahtar CI sırrına,
  açık anahtar config'e konmalı; güncelleme uçları da yayınlanmalı.
- **İkonlar** hâlâ Tauri şablonundan; report.gg marka ikonu gerekiyor.
- **Google girişi** kapalı: backend `authConfig.googleEnabled=false` döndüğü
  sürece buton gizlenir. Client env'i tanımlanınca kendiliğinden görünür.
- **Şifre sıfırlama e-postası** `mailer=log` iken gerçekten gönderilmiyor;
  giriş kapısı bunu kullanıcıya açıkça yazıyor.
