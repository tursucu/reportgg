# Deployment: report.gg + kontrol.report.gg

İki domain, tek sunucu (veya ayrık — fark yalnızca proxy hedefleri):

```
report.gg          → Next.js frontend (:3000)
api.report.gg      → Go public API (:8080)  — /query, /events, playground
kontrol.report.gg  → admin panel:
                       /        → Next.js admin route'ları (frontend'deki /admin)
                       /query   → Go admin API (:8081, SADECE loopback'e bind)
```

Admin sunucusu **her zaman loopback'e bind kalır** (`ADMIN_BIND=localhost`).
Dış dünya kontrol.report.gg'ye reverse proxy üzerinden ulaşır; proxy aynı
makinede olduğu için :8081'e loopback'ten geçer. Böylece admin API'si yanlış
firewall/config'de bile internete doğrudan açılamaz. `X-Admin-Token` zorunlu
katman bunun üstünde durur.

## Ortam değişkenleri (backend/.env)

| Değişken        | Dev default             | Prod örneği                     |
|-----------------|-------------------------|---------------------------------|
| RIOT_API_KEY    | —                       | prod key (dosyada değil, env'de)|
| PUBLIC_ORIGIN   | http://localhost:3000   | https://report.gg               |
| ADMIN_ORIGIN    | http://localhost:3000   | https://kontrol.report.gg       |
| ADMIN_BIND      | localhost               | localhost (değiştirme)          |
| ADMIN_TOKEN     | reportgg-dev-admin      | uzun rastgele değer             |
| CRAWL_ENABLED   | true                    | true                            |
| CRAWL_PLATFORMS | (hepsi)                 | (hepsi) veya "tr1,euw1,kr"      |
| CRAWL_MIN_TIER  | PLATINUM                | PLATINUM                        |

Frontend: `NEXT_PUBLIC_GRAPHQL_URL=https://api.report.gg/query` ·
`NEXT_PUBLIC_GA_ID=G-XXXXXXXXXX` (GA4 ölçüm kimliği; boşsa GA hiç yüklenmez,
/admin hiçbir zaman ölçülmez. NEXT_PUBLIC_* build anında gömülür — imaj
build'inde verilmeli, runtime'da değil).

## Caddy örneği

```caddy
report.gg {
    reverse_proxy localhost:3000
}

# Cloudflare'de www kaydı varsa Caddy'de de blok ŞART — yoksa origin'de
# sertifika bulunamaz, www kullanan herkes 525 alır (2026-07-11 canlı olayı).
www.report.gg {
    redir https://report.gg{uri} permanent
}

api.report.gg {
    reverse_proxy localhost:8080
}

kontrol.report.gg {
    @api path /query /healthz
    reverse_proxy @api localhost:8081
    reverse_proxy localhost:3000   # admin UI = frontend'deki /admin route'ları
}
```

kontrol.report.gg'nin UI kısmı frontend'deki `/admin` sayfalarına gider;
Next.js middleware'i `Host: kontrol.report.gg` isteklerini `/admin`'e rewrite
eder (admin UI handoff'u bağlanırken eklenecek). Admin UI, GraphQL isteklerini
`https://kontrol.report.gg/query` adresine `X-Admin-Token` başlığıyla atar.

## CI/CD (GitHub Actions)

Hat: push → CI (`.github/workflows/ci.yml`: go vet+test+build, next build) →
main'de CI yeşilse `deploy.yml`: backend+frontend imajları GHCR'a basılır
(`ghcr.io/tursucu/reportgg/{backend,frontend}`) → sunucuya SSH ile
`docker compose pull && up -d` + sağlık kontrolü.

**Deploy kapalı doğar** — açmak için (sunucu hazır olunca):

1. Sunucuda bir kez:
   ```bash
   # docker + compose kur (Ubuntu): https://docs.docker.com/engine/install/
   mkdir -p /opt/reportgg && cd /opt/reportgg
   # deploy/docker-compose.prod.yml → docker-compose.yml olarak kopyala
   # .env doldur (RIOT_API_KEY, ADMIN_TOKEN, NEXT_PUBLIC_SITE_URL, PUBLIC_ORIGIN, ADMIN_ORIGIN)
   # GHCR private imaj çekimi için: GitHub PAT (read:packages) ile
   docker login ghcr.io -u tursucu
   docker compose up -d
   ```
2. Deploy için ayrı bir ed25519 anahtar çifti üret; public'i sunucunun
   `authorized_keys`'ine ekle.
3. GitHub repo ayarları:
   - Secrets: `DEPLOY_SSH_KEY` (private key), `DEPLOY_HOST` (örn. `root@1.2.3.4`)
   - Variables: `DEPLOY_ENABLED=true`
4. Rollback: `docker compose pull`u atlayıp
   `docker compose up -d backend=ghcr.io/...:ÖNCEKI_SHA` ya da compose
   dosyasında tag'i sabitle; her imaj commit SHA'sıyla da etiketli.

Prod compose zstd'li Mongo kullanır (`--wiredTigerCollectionBlockCompressor
zstd`) — dev'dekinden farklı; mevcut veriyi taşırken dump/restore gerekir.

## Notlar

- Playground admin portunda da açık; prod'da istenirse `ADMIN_TOKEN` zaten
  veri sızdırmayı engeller, ama playground'u kapatmak için ayrı env eklenebilir.
- Crawler tek instance çalışmalı (cursor'lar Redis'te global). Birden çok
  backend replikası gerekirse crawler'ı `CRAWL_ENABLED=false` ile kapatıp tek
  bir "crawler" instance'ı ayır.
- MongoDB büyümesi: matches + timelines sınırsız büyür; disk alarmı kur.
