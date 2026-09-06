/**
 * İletişim formu ucu.
 *
 * AdSense reddinin somut kalemlerinden biri "çalışmayan iletişim sayfası"ydı:
 * /contact rotası HİÇ YOKTU (404). Sayfanın kendisi her zaman doğrudan
 * e-posta adresini gösterir — form onun üstüne bir kolaylık katmanıdır, tek
 * kanal değildir. Bu yüzden backend ucu hazır olmasa bile sayfa "çalışır"
 * sayılır; form o durumda dürüstçe e-postaya yönlendirir.
 *
 * BACKEND SÖZLEŞMESİ (rgg-backend'den beklenen):
 *   POST {backend}/contact
 *   gövde : { name, email, subject, message, locale, page }
 *   yanıt : 200 { ok: true, id: "..." }
 *           400 { error: "..." }        (doğrulama)
 *           429 { error: "rate_limit" } (IP başına kota)
 * Uç yoksa/erişilemezse burada 503 + { ok:false, fallback:"email" } döner ve
 * arayüz mailto kutusunu öne çıkarır — sessizce "gönderildi" DEMEYİZ.
 */

const BACKEND =
  process.env.CONTACT_INTERNAL_URL ??
  (process.env.GRAPHQL_INTERNAL_URL ?? "http://localhost:8080/query").replace(/\/query$/, "/contact");

const MAX = { name: 80, email: 160, subject: 140, message: 4000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  const name = str("name");
  const email = str("email");
  const subject = str("subject");
  const message = str("message");
  // Honeypot: gerçek kullanıcı bu alanı görmez, botlar doldurur. Doldurulmuşsa
  // başarı taklidi yapılır (bot yeniden denemesin), hiçbir yere iletilmez.
  if (str("website")) return Response.json({ ok: true });

  if (!email || !EMAIL_RE.test(email) || email.length > MAX.email) {
    return Response.json({ ok: false, error: "invalid_email" }, { status: 400 });
  }
  if (message.length < 20) {
    return Response.json({ ok: false, error: "message_too_short" }, { status: 400 });
  }
  if (
    name.length > MAX.name ||
    subject.length > MAX.subject ||
    message.length > MAX.message
  ) {
    return Response.json({ ok: false, error: "too_long" }, { status: 400 });
  }

  try {
    const res = await fetch(BACKEND, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        subject: subject || "(no subject)",
        message,
        locale: str("locale") || "en",
        page: str("page"),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 429) {
      return Response.json({ ok: false, error: "rate_limit" }, { status: 429 });
    }
    // ⚠️ Uç henüz yoksa Go backend'i tanımadığı yolda GraphQL playground'unu
    // 200 + HTML olarak servis ediyor (ölçüldü) — sadece `res.ok`e bakmak
    // kullanıcıya SAHTE "gönderildi" gösterirdi. Ölçüt içerik türü.
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !(type.includes("json") || res.status === 204)) {
      return Response.json({ ok: false, fallback: "email" }, { status: 503 });
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false, fallback: "email" }, { status: 503 });
  }
}
