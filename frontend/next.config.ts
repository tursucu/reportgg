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
