# report.gg

op.gg tarzı League of Legends istatistik platformu. Tasarım: **Riftline** (Claude Design ile hazırlandı, `../design_handoff_riftline/`).

## Mimari

```
Next.js (frontend) ──GraphQL──▶ Go backend ──▶ Redis cache ──▶ MongoDB ──▶ Riot API
                                                (rate limiter: 20/1s + 100/2dk)
```

- **Veri akışı:** istek → Redis cache → MongoDB → (yoksa) rate-limit'li Riot API → MongoDB'ye yaz + cache'le.
- **Veri kaybı önleme:** maç indirme işleri Redis'te kalıcı kuyrukta (`BLMOVE` + processing listesi); çökme/rate-limit durumunda işler kaybolmaz, açılışta geri kuyruğa alınır.

## Geliştirme

```bash
# 1. Redis + MongoDB
docker compose up -d

# 2. Backend  (backend/.env dosyasına RIOT_API_KEY yazın — bkz. .env.example)
cd backend && go run ./cmd/server
# → http://localhost:8080  (GraphQL playground), POST /query

# 3. Frontend
cd frontend && npm run dev
# → http://localhost:3000
```

## Dizin yapısı

```
backend/
  cmd/server/          giriş noktası (HTTP + worker + graceful shutdown)
  graph/               gqlgen GraphQL şeması + resolver'lar
  internal/config/     env + .env yükleme
  internal/riot/       Riot API client + sliding-window rate limiter
  internal/service/    cache → mongo → riot orkestrasyonu, kuyruk worker'ı
  internal/storage/    Redis (cache + kalıcı kuyruk), MongoDB (players, matches)
frontend/              Next.js (App Router, TS) — Riftline tasarımı
```

## GraphQL API (faz 1)

- `summoner(gameName, tagLine, region)` — profil + ranked girişleri
- `matches(puuid, region, count)` — kayıtlı maç geçmişi
- `liveGame(puuid, region)` — Spectator-V5 (canlı oyun)
- `updateSummoner(...)` mutation — Riot'tan zorla yenile + maç backfill kuyruğu

Şema değişince: `cd backend && go run github.com/99designs/gqlgen generate`
