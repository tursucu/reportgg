---
name: deploy
description: report.gg'yi canlıya alma (Hetzner CX33). "deploy et", "canlıya çıkar", "yayınla" istendiğinde kullan.
---

# report.gg deploy (sunucu: CX33, 11 Eyl 2026)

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

## ⚠️ 2026-09-06 dersi: disk dolu çöküşü — deploy ÖNCESİ zorunlu kontrol

```bash
ssh -i ~/.ssh/reportgg_deploy root@49.12.198.104 'df -h / | tail -1; du -sh /var/lib/docker/containers/*/*-json.log | sort -rh | head -3'
```
**%85 üstüyse deploy ETME.** O gün disk %100'dü: Mongo'nun Docker log dosyası
9,3 GB olmuştu (rotasyon yok), deploy'un 84 MB tarball'ı + yeni imaj katmanları
son boşluğu yedi → Mongo WiredTiger log açamayıp `abort` (exit 14) → site düştü.
`set -e` yüzünden script'in sonundaki `rm`/`prune` de koşmadı, tarball'lar
`/root`'ta kaldı. Kurtarma: log dosyasını `truncate -s 0`, `docker builder
prune -f`, `journalctl --vacuum-size=200M`, sonra `docker compose up -d`.

**Mongo soğuk başlangıcında crawler'ı kapat.** Yeniden başlayan Mongo'nun
cache'i boş (21 GB veri / 1 GB cache); crawler + worker'lar 5 dakikada 275k
yazma yağdırınca Mongo %121 CPU, load 30, `unhealthy` → backend sorguları
`context canceled`. Fren: `.env`'de `CRAWL_ENABLED=false`, `WORKERS_PER_REGION=1`,
`WORKERS_INTERACTIVE=1`, sonra `docker compose up -d --no-deps backend`
(Mongo unhealthy iken `--no-deps` şart, yoksa compose backend'i başlatmaz).
Yük düşüp Mongo bir süre healthy kalınca kademeli geri aç. NOT: bu script
`WORKERS_PER_REGION=2` yazar — mitigasyon sonrası deploy'da farkında ol.

**Sistemik açık (henüz yapılmadı):** compose'da log rotasyonu yok. mongodb
(ve diğer) servislere `logging: {driver: json-file, options: {max-size: "50m",
max-file: "3"}}` eklenmeli; container yeniden yaratılır (~30 sn kesinti).

## Deploy sonrası doğrulama (atlanmaz)
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://report.gg/
curl -s https://report.gg/ | grep -c "<h1"
curl -s https://report.gg/sitemap.xml | head -5
ssh root@49.12.198.104 "df -h / && free -h"
```
Ardından `traffic-report` skill'i ile cache isabetinin düzelip düzelmediğine bak.
