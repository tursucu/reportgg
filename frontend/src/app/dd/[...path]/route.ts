// Varlık CDN'i: cdn.report.gg/<yama>/img/champion/Aatrox.png
//                (aynı işleyici ana alan adında /dd/<yol> olarak da çalışır)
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
//
// Hatalar S3/CloudFront tarzı XML gövdesiyle döner — bir nesne deposunun
// yaptığı iş bu; HTML hata sayfası bir CDN yolunda yanlış sinyal (arama
// motoru "ince sayfa" sanır, istemci tarafı da JSON/HTML ayıklamaya çalışır).

const UPSTREAM = "https://ddragon.leagueoflegends.com/cdn";

// İkinci kaynak: Community Dragon (DDragon'da olmayan varlıklar — rank
// mini-crest'leri). Ayrı bir ad alanı altında aynalanır ki tek CDN host'u
// bütün oyun görsellerini karşılasın; aksi halde her skorbord satırı
// raw.communitydragon.org'a ayrı bir DNS+TLS el sıkışması açıyordu.
const UPSTREAM_CD = "https://raw.communitydragon.org";
const CD_PREFIX = "cdragon/";

// "16.15.1/img/champion/Ahri.png" | "img/perk-images/Styles/....png"
// | "16.15.1/data/tr_TR/item.json"
const ALLOWED = /^(\d+\.\d+\.\d+\/)?(img|data)\/[A-Za-z0-9_\-./]+\.(png|jpg|jpeg|json)$/;
// "cdragon/latest/plugins/.../ranked-mini-crests/gold.svg"
const ALLOWED_CD = /^cdragon\/[A-Za-z0-9_\-./]+\.(png|jpg|jpeg|svg|webp)$/;

// Yama klasörlü yollar DEĞİŞMEZ (immutable): aynı yama = aynı dosya.
// Yamasız yollar (splash, perk-images) nadiren değişir — 7 gün.
const IMMUTABLE = "public, max-age=31536000, immutable";
const WEEKLY = "public, max-age=604800";

/** S3 uyumlu hata gövdesi (nesne depoları bu şekli döner). */
function xmlError(
  status: number,
  code: string,
  message: string,
  key: string,
): Response {
  const esc = (v: string) =>
    v.replace(/[<>&'"]/g, (c) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!,
    );
  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Error>\n` +
    `  <Code>${esc(code)}</Code>\n` +
    `  <Message>${esc(message)}</Message>\n` +
    `  <Key>${esc(key)}</Key>\n` +
    `  <Resource>cdn.report.gg</Resource>\n` +
    `</Error>\n`;
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Hata yanıtları edge'de uzun süre yaşamamalı: yanlış yazılmış bir yol
      // düzeltilince kullanıcı bir yıl boyunca hatayı görmesin.
      "Cache-Control": "public, max-age=60",
      "X-Robots-Tag": "noindex",
    },
  });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const rel = (path ?? []).join("/");

  if (!rel) {
    return xmlError(404, "NoSuchKey", "The specified key does not exist.", "/");
  }
  const isCd = rel.startsWith(CD_PREFIX);
  if (rel.includes("..") || !(isCd ? ALLOWED_CD.test(rel) : ALLOWED.test(rel))) {
    return xmlError(
      403,
      "AccessDenied",
      "The requested key is outside the mirrored namespace.",
      rel,
    );
  }

  const target = isCd
    ? `${UPSTREAM_CD}/${rel.slice(CD_PREFIX.length)}`
    : `${UPSTREAM}/${rel}`;
  const upstream = await fetch(target, {
    // Next fetch önbelleği: aynı varlık origin'de bir kez indirilir.
    cache: "force-cache",
  });
  if (!upstream.ok || !upstream.body) {
    // DDragon eksik dosyada CloudFront üzerinden 403 döner (404 değil) —
    // ikisini de "yok" olarak çeviriyoruz, 502 gerçek arıza için kalsın.
    if (upstream.status === 404 || upstream.status === 403) {
      return xmlError(404, "NoSuchKey", "The specified key does not exist.", rel);
    }
    return xmlError(502, "UpstreamError", "The origin store is unavailable.", rel);
  }

  const versioned = /^\d+\.\d+\.\d+\//.test(rel);
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": versioned ? IMMUTABLE : WEEKLY,
      // Varlığın aynadan geldiğini hata ayıklamada görmeyi kolaylaştırır.
      "X-Asset-Mirror": "ddragon",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
