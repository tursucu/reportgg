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

Frontend: `NEXT_PUBLIC_GRAPHQL_URL=https://api.report.gg/query`.

## Caddy örneği

```caddy
report.gg {
    reverse_proxy localhost:3000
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

## Notlar

- Playground admin portunda da açık; prod'da istenirse `ADMIN_TOKEN` zaten
  veri sızdırmayı engeller, ama playground'u kapatmak için ayrı env eklenebilir.
- Crawler tek instance çalışmalı (cursor'lar Redis'te global). Birden çok
  backend replikası gerekirse crawler'ı `CRAWL_ENABLED=false` ile kapatıp tek
  bir "crawler" instance'ı ayır.
- MongoDB büyümesi: matches + timelines sınırsız büyür; disk alarmı kur.
