import type { Metadata } from "next";
import ProfileNotFoundView from "@/components/profile/ProfileNotFoundView";

/**
 * Profil rotasının KENDİ 404'ü.
 *
 * Bulunamayan oyuncu artık gerçek HTTP 404 dönüyor (page.tsx'te notFound()),
 * ama genel 404 sayfasına düşmek "bunu mu demek istedin" kurtarmasını
 * kaybettirirdi: buraya düşen isteklerin çoğu YANLIŞ TAG'dir ve doğru hesap
 * zaten veritabanımızdadır (Assaj#EUWs → Assaj#EUW).
 *
 * ⚠️ Senkron kalmalı (bkz. components/NotFoundView.tsx): notFound()
 * fırlatıldığında bu dosya bir error-boundary fallback'i olarak çizilir,
 * async sunucu bileşeni orada boş render edilir. Aranan ad bu yüzden
 * istemcide usePathname()'den çözülür.
 */

export const metadata: Metadata = {
  title: "404 · report.gg",
  robots: { index: false, follow: true },
};

export default function ProfileNotFound() {
  return <ProfileNotFoundView />;
}
