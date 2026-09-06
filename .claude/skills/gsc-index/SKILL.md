---
name: gsc-index
description: Google Search Console'da report.gg URL'leri için dizine ekleme isteği gönderme. "dizine ekle", "GSC", "indeksle" istendiğinde kullan.
---

# GSC dizin isteği turu

Mülk: `sc-domain:report.gg` · Günlük kota ~10-12 istek.

## URL seçimi — sitemap'ten, uydurmadan
```bash
curl -s https://report.gg/sitemap/champions.xml       | grep -o '<loc>[^<]*</loc>'
curl -s https://report.gg/sitemap/champions-vs.xml    | grep -o '<loc>[^<]*</loc>'
curl -s https://report.gg/sitemap/summoners/kr.xml    | grep -o '<loc>[^<]*</loc>'
```
Öncelik: yüksek hacimli şampiyon build sayfaları → gerçek örneklemli vs
sayfaları → çözülmüş ünlü profiller → liste sayfaları.

**Asla var olmayan URL gönderme.** Sitemap'te olmayan bir sayfa 200 dönse bile
(soft-404 sorunu) gönderilmez.

## Akış (tarayıcı paneli, kullanıcının Google oturumu açık olmalı)
1. `preview_start` → `https://search.google.com/search-console?resource_id=sc-domain%3Areport.gg`
2. Üstteki URL denetim kutusuna (`combobox`) URL'yi `form_input` ile yaz
3. Arama düğmesine tıkla → "URL Google'da yok" ekranı gelir
4. **"DİZİNE EKLENMESİNİ İSTE"** bağlantısına tıkla (sağ üst, ~695,213)
5. "Yayınlanmış URL'nin dizine eklenebilir olup olmadığını test etme" diyalogu
   1-2 dk sürer → "Dizine eklenmesi istendi" yeşil kutusu
6. "Kapat" → sonraki URL

Giriş gerekiyorsa **kullanıcı yapmalı** — kimlik bilgisi giremezsin.

## Bağlam
Dizine eklenme sıralamanın ön koşulu ama garantisi değil. Son durumda 7 sayfa
dizinde / 179 dışarıdaydı; GoogleBot artık günde binlerce sayfa çekiyor, birikim
işleniyor. Sonucu `traffic-report` ile değil, GSC'nin kendi "Sayfa sayısı"
raporundan takip et.
