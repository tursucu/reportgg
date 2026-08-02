import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker imajı için minimal çalışma zamanı (deploy/Dockerfile.frontend)
  output: "standalone",
  // Prod sertleştirme: tarayıcıya source map sızmaz (DevTools'ta yalnız
  // minify edilmiş bundle görünür), X-Powered-By başlığı kalkar, console
  // logları prod bundle'dan sökülür (error korunur — hata ayıklanabilir).
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error"] } : false,
  },
  // Depodaki sabit görseller (rank amblemleri, Classic mod varlıkları) artık
  // CDN'den servis ediliyor; içerikleri yalnız deploy'la değişir, bu yüzden
  // uzun ömür + immutable. Varsayılan Next başlığı 4 saatti — edge her 4 saatte
  // origin'e dönüyordu.
  async headers() {
    const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    return [
      { source: "/ranks/:file*", headers: immutable },
      { source: "/classic/:path*", headers: immutable },
    ];
  },
  // Eski URL şeması → /lol oyun-alanadı (op.gg deseni); indekslenmiş/paylaşılmış
  // linkler kalıcı (308) taşınır. Profillerde "summoners" kelimesi kalktı.
  async redirects() {
    return [
      { source: "/champions/:path*", destination: "/lol/champions/:path*", permanent: true },
      { source: "/tiers", destination: "/lol/tiers", permanent: true },
      { source: "/leaderboard", destination: "/lol/leaderboard", permanent: true },
      { source: "/summoners/:region/:slug", destination: "/lol/:region/:slug", permanent: true },
      { source: "/lol", destination: "/", permanent: false },
    ];
  },
};

export default nextConfig;
