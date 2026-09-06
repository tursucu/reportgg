---
name: deploy
description: report.gg'yi canlıya alma (Hetzner CX23). "deploy et", "canlıya çıkar", "yayınla" istendiğinde kullan.
---

# report.gg deploy

## ⚠️ Kullanıcı kararı: otomatik deploy YOK
Her değişiklik canlıya çıkmaz. Deploy **yalnız kullanıcı açıkça istediğinde**
yapılır. Bu kuralı kendi inisiyatifinle çiğneme.

## Akış
Tek komut, repo kökünde:

```bash
cd reportgg && ./deploy-manual.sh
```

Script build'i **kendi içinde** yapar (2026-07-18 dersi: dışarıda build unutulunca
eski `:latest` gönderildi, compose haklı olarak dokunmadı, "deploy ettim" sanıldı).
Elle `docker buildx` çalıştırıp script'i build'siz koşturma.

Sunucu: `root@49.12.198.104`, anahtar `~/.ssh/reportgg_deploy`.
Stack: `/opt/reportgg/docker-compose.yml` + `.env` (güçlü ADMIN_TOKEN orada).
Dış kapı host'taki Caddy.

## CDN modu
`CDN_URL` verilirse varlıklar `cdn.report.gg`'den servis edilir. Caddy'de
`cdn.report.gg { reverse_proxy localhost:3000 }` bloğu YOKKEN bu değeri vermek
**tüm görselleri kırar** — script deploy öncesi host'u yoklar, uyarıyı dikkate al.

## ⚠️ Sunucudaki config repodan FARKLI olabilir
Yük olaylarında kullanıcı sunucudaki `.env`/`compose`'u elle değiştirdi
(`WORKERS_PER_REGION`, `wiredTigerCacheSizeGB`). Deploy öncesi kontrol et,
"repoda öyle yazıyor" diye varsayma.

## Deploy sonrası doğrulama (atlanmaz)
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://report.gg/
curl -s https://report.gg/ | grep -c "<h1"
curl -s https://report.gg/sitemap.xml | head -5
ssh root@49.12.198.104 "df -h / && free -h"
```
Ardından `traffic-report` skill'i ile cache isabetinin düzelip düzelmediğine bak.
