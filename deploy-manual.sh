#!/bin/zsh
# Elle deploy: laptop'ta basılan imajları CX23'e taşır ve tüm bölgeleri açar.
# Kullanım: ./deploy-manual.sh   (önce imajlar build edilmiş olmalı)
set -e

KEY=~/.ssh/reportgg_deploy
HOST=root@49.12.198.104
cd "$(dirname "$0")"

# Build DAİMA script içinde (2026-07-18 dersi: dışarıda build unutulunca
# script eski :latest'i gönderdi, compose haklı olarak dokunmadı).
echo "==> İmajlar build ediliyor..."
docker buildx build --platform linux/amd64 -t ghcr.io/tursucu/reportgg/backend:latest --load backend/
# CDN_URL verilirse varlıklar cdn.report.gg'den servis edilir. BOŞ bırakmak
# güvenli mod: görseller ana alan adının /dd yolundan gider. Caddy'de
# "cdn.report.gg { reverse_proxy localhost:3000 }" bloğu YOKKEN bu değeri
# vermek TÜM görselleri kırar — script deploy öncesi host'u yoklar.
CDN_URL="${CDN_URL:-}"
if [ -n "$CDN_URL" ]; then
  echo "==> CDN modu: $CDN_URL"
else
  echo "==> CDN kapalı: varlıklar /dd yolundan (güvenli mod)"
fi
docker buildx build --platform linux/amd64 \
  --build-arg NEXT_PUBLIC_GA_ID=G-HG3WRNPNF1 \
  --build-arg NEXT_PUBLIC_SITE_URL=https://report.gg \
  --build-arg NEXT_PUBLIC_CDN_URL="$CDN_URL" \
  -t ghcr.io/tursucu/reportgg/frontend:latest --load frontend/

echo "==> İmajlar paketleniyor (~1-2 dk)..."
docker save ghcr.io/tursucu/reportgg/backend:latest | gzip > /tmp/rgg-backend.tar.gz
docker save ghcr.io/tursucu/reportgg/frontend:latest | gzip > /tmp/rgg-frontend.tar.gz
ls -lh /tmp/rgg-*.tar.gz

echo "==> Sunucuya kopyalanıyor..."
scp -i $KEY /tmp/rgg-backend.tar.gz /tmp/rgg-frontend.tar.gz $HOST:/root/

echo "==> Sunucuda yükleniyor + tüm bölgeler açılıyor (Master+ kapsam)..."
ssh -i $KEY $HOST 'bash -s' <<'REMOTE'
set -e
gunzip -c /root/rgg-backend.tar.gz | docker load
gunzip -c /root/rgg-frontend.tar.gz | docker load
cd /opt/reportgg
# CRAWL_PLATFORMS'a DOKUNMA (2026-09-06): 15 platform CX23'ü boğdu (load 30,
# Mongo unhealthy). Sunucudaki .env'de kr,euw1,na1,tr1 ile sınırlı; kapsamı
# genişletmek bilinçli bir karar olmalı, deploy'un yan etkisi değil.
# WORKERS_PER_REGION'a DOKUNMA (2026-09-11): CX33'te 2 worker load 11'e çıkardı
# (4 çekirdek), 1 worker ~3'te stabil. Değer sunucudaki .env'de yaşar; artırmak
# bilinçli bir karar olmalı, deploy'un yan etkisi değil. Yoksa 1 ile başlat.
grep -q '^WORKERS_PER_REGION=' .env || echo 'WORKERS_PER_REGION=1' >> .env
# DNA benchmark backfill CX23'te KAPALI: tek seferlik tarama 1.5M maçı okur,
# 1GB WiredTiger cache'ini süpürür (tl_candidates dersi). Benchmark sayaçları
# fold-time yolundan zaten dolar — yalnız yavaş. AX52'ye taşınınca .env'den
# satırı kaldır, backend restart'ında tarama kendiliğinden koşar.
grep -q '^DNA_BACKFILL=' .env \
  && sed -i 's/^DNA_BACKFILL=.*/DNA_BACKFILL=off/' .env \
  || echo 'DNA_BACKFILL=off' >> .env
docker compose up -d
docker image prune -f >/dev/null
rm -f /root/rgg-backend.tar.gz /root/rgg-frontend.tar.gz
echo "--- durum ---"
docker compose ps --format '{{.Name}} {{.Status}}'
df -h / | tail -1
REMOTE

echo "==> Bitti. Doğrulama: https://report.gg/lol/champions/Locke"
