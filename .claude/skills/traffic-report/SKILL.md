---
name: traffic-report
description: report.gg trafik ve bot analizi — Cloudflare GraphQL'den gerçek insan trafiğini, bot oranını, cache isabetini ve Core Web Vitals'ı çıkarır. "trafik nasıl", "kaç kişi geldi", "bot mu", "cache durumu" sorularında kullan.
---

# report.gg trafik raporu

Zone: `report.gg` → zoneTag **`4cf7daab5c691501bdc5886427e35416`**
Account: **`dec779e88b475d1c889940d3d7d14569`** · Plan: Free
Araç: `mcp__*__graphql_query` (Cloudflare GraphQL MCP sunucusu)

## ⚠️ Önce bunu bil — yoksa 11 kat yanlış rapor verirsin

**`browserMap`'teki "Chrome/Firefox/Edge" sayıları GERÇEK İNSAN DEĞİLDİR.**
Botların büyük kısmı Chrome kullanıcı-ajanı taklit ediyor; bir kısmı headless
tarayıcı çiftliği olduğu için JavaScript bile çalıştırıyor.

**Gerçek insan sinyali `rumPageloadEventsAdaptiveGroups`** (Cloudflare Web
Analytics RUM). 2026-08-19'da ölçüldü: browserMap 1.872 sayfa/gün diyordu,
RUM 178 diyordu. RUM doğruydu.

RUM'un da eksiği var (reklam engelleyiciler beacon'ı kesiyor), o yüzden gerçek
sayı RUM'un biraz üstünde — ama browserMap'e yakın değil. Raporlarken bunu söyle.

## 1) Günlük trafik + cache

```graphql
query {
  viewer { zones(filter: {zoneTag: "4cf7daab5c691501bdc5886427e35416"}) {
    httpRequests1dGroups(limit: 31, filter: {date_geq: "YYYY-MM-DD", date_leq: "YYYY-MM-DD"}, orderBy: [date_ASC]) {
      dimensions { date }
      sum { requests pageViews cachedRequests cachedBytes bytes threats }
      uniq { uniques }
    } } }
}
```

`uniques` = günlük benzersiz **IP** (bot dahil). Günleri toplama — aynı kişi
her gün yeniden sayılır.

## 2) Kim geliyor — bot kırılımı

Aynı sorguya `sum { browserMap { pageViews uaBrowserFamily } }` ekle.
`Unknown` + `GoogleBot` + `BingBot` = bot; kalan "gerçek tarayıcı" ama yukarıdaki
uyarı geçerli.

## 3) GERÇEK İNSAN — RUM

```graphql
query {
  viewer { accounts(filter: {accountTag: "dec779e88b475d1c889940d3d7d14569"}) {
    rumPageloadEventsAdaptiveGroups(limit: 31, filter: {date_geq: "YYYY-MM-DD", date_leq: "YYYY-MM-DD"}, orderBy: [date_ASC]) {
      dimensions { date } count sum { visits }
    } } }
}
```

Ani sıçrama görürsen bot şüphesi: `dimensions { countryName }` ve
`dimensions { requestPath refererHost }` ile kır. **Bot imzası:** referer boş +
rastgele derin sayfalar (her biri 3-4 istek) + BD/PK/IN/VN/ZA/AR/VE/IQ ağırlıklı
ülke dağılımı. **İnsan imzası:** tek sayfada yoğunlaşma + dolu referer.

## 4) Cache ve en çok istenen yollar (adaptive: **günde 1 gün** sınırı var)

```graphql
query {
  viewer { zones(filter: {zoneTag: "4cf7daab5c691501bdc5886427e35416"}) {
    byCache: httpRequestsAdaptiveGroups(limit: 10, filter: {datetime_geq: "...T00:00:00Z", datetime_leq: "...T23:00:00Z"}, orderBy: [count_DESC]) {
      count dimensions { cacheStatus edgeResponseStatus } }
    byPath: httpRequestsAdaptiveGroups(limit: 15, filter: {datetime_geq: "...T00:00:00Z", datetime_leq: "...T23:00:00Z"}, orderBy: [count_DESC]) {
      count dimensions { clientRequestPath } }
  } }
}
```

`cacheStatus: dynamic` = hiç cache'lenmiyor, doğrudan origin'e. Son ölçümde
isabet **%1-3**'tü — HTML'i Cloudflare varsayılan cache'lemez, Cache Rule şart.

**Scraper imzası:** `/terms`, `/privacy`, `/cookies`, `/about` ana sayfayla
yaklaşık AYNI sayıda istek alıyorsa footer linklerini yürüyen bot vardır.

## Raporlama
Her zaman üçünü ayır: **istek** (bot dahil ham) · **benzersiz IP** (bot dahil) ·
**gerçek insan** (RUM). Bunları karıştıran rapor yanıltıcıdır.
