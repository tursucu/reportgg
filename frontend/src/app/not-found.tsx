import type { Metadata } from "next";
import NotFoundView from "@/components/NotFoundView";

// 404: sadece "bulunamadı" demek ölü uç. Buraya düşen isteklerin çoğu yanlış
// yazılmış bir şampiyon/sihirdar adı ya da eski bir bağlantı — kullanıcıyı
// kapıda bırakmak yerine ARAMAYI sayfanın merkezine koyuyoruz (anlık öneriler
// hem şampiyonları hem kendi oyuncu veritabanımızı tarar).
//
// ⚠️ Bu dosya SENKRON kalmalı: notFound() fırlatan sayfalarda Next bunu bir
// error-boundary fallback'i olarak çizer ve async sunucu bileşeni orada boş
// render edilir (ölçüldü — bkz. components/NotFoundView.tsx başlığı).
// Dil/çeviri PrefsProvider üzerinden istemci tarafında çözülür.

export const metadata: Metadata = {
  title: "404 · report.gg",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return <NotFoundView />;
}
