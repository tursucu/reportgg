// Data Dragon varlık aynası: /dd/<yol> → ddragon.leagueoflegends.com/cdn/<yol>
//
// Neden: şampiyon/eşya/rün ikonları doğrudan Riot'un CDN'inden çekiliyordu.
// Her ziyaretçi için üçüncü taraf DNS + TLS el sıkışması, Riot CDN'inin
// gecikmesine bağımlılık ve önbellek başlıkları üzerinde sıfır kontrol
// demekti. Kendi alan adımızdan servis edince Cloudflare (ücretsiz plan;
// cache-hit trafiği ölçülmez) edge'de dağıtıyor: ikinci istekten sonra
// origin'e hiç uğranmıyor.
//
// AÇIK RÖLE DEĞİL: yalnızca beklenen yollar geçer (yama klasörü + img/data,
// png/jpg/json). Aksi halde herkes bizim alan adımız üzerinden rastgele
// DDragon kaynağı çekebilirdi.

const UPSTREAM = "https://ddragon.leagueoflegends.com/cdn";

// "16.15.1/img/champion/Ahri.png" | "img/perk-images/Styles/....png"
// | "16.15.1/data/tr_TR/item.json"
const ALLOWED = /^(\d+\.\d+\.\d+\/)?(img|data)\/[A-Za-z0-9_\-./]+\.(png|jpg|jpeg|json)$/;

// Yama klasörlü yollar DEĞİŞMEZ (immutable): aynı yama = aynı dosya.
// Yamasız yollar (splash, perk-images) nadiren değişir — 7 gün.
const IMMUTABLE = "public, max-age=31536000, immutable";
const WEEKLY = "public, max-age=604800";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const rel = path.join("/");
  if (rel.includes("..") || !ALLOWED.test(rel)) {
    return new Response("Not found", { status: 404 });
  }

  const upstream = await fetch(`${UPSTREAM}/${rel}`, {
    // Next fetch önbelleği: aynı varlık origin'de bir kez indirilir.
    cache: "force-cache",
  });
  if (!upstream.ok || !upstream.body) {
    // Riot tarafı hata verdiyse bunu UZUN önbelleğe almayalım.
    return new Response("Upstream error", {
      status: upstream.status === 404 ? 404 : 502,
      headers: { "Cache-Control": "public, max-age=60" },
    });
  }

  const versioned = /^\d+\.\d+\.\d+\//.test(rel);
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": versioned ? IMMUTABLE : WEEKLY,
      // Cloudflare'in kendi kuralları için işaret; ayrıca hata ayıklamada
      // varlığın aynadan geldiğini görmeyi kolaylaştırır.
      "X-Asset-Mirror": "ddragon",
    },
  });
}
