import type { Lang } from "@/lib/i18n";

/**
 * /contact metinleri.
 *
 * ⚠️ Neden `lib/i18n.ts` DEĞİL: o dosya (ve `lib/locales/**`, `seoStrings.ts`)
 * `rgg-copywriter` rolünün sahipliğinde — başka rol düzenlemez. Aynı gerekçeyle
 * `lib/authStrings.ts` de kendi dosyasında yaşıyor; bu onun kardeşi.
 * **Devir notu (rgg-copywriter):** bu sözlük olduğu gibi `i18n.ts`'e taşınıp
 * 12 dile çevrilebilir; head şablonları da `seoStrings.ts`'e (contact_t/
 * contact_d) geçebilir. Taşınınca burası re-export'a düşer.
 *
 * QA bulgusu (2026-08-20): `/tr/contact` İngilizce başlık dönüyordu — sayfa
 * i18n'e hiç bağlı değildi (yasal sayfa deseninden, sabit İngilizce yazılmıştı).
 * Şimdi head + gövde istek dilinde. Sitenin genel kuralı geçerli: en+tr dolu,
 * kalan 12 dil EN'e düşer (toplu çeviri turunda tamamlanır).
 */

export interface ContactStrings {
  /** head */
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  /** sayfa */
  h1: string;
  intro1: string;
  intro2: string;
  formHeading: string;
  formSub: string;
  topicsHeading: string;
  topics: { heading: string; body: string }[];
  beforeHeading: string;
  /** Gövde cümlesi links ile biter: {about} ve {dna} ayrı basılır. */
  beforeBody1: string;
  beforeAnd: string;
  aboutLink: string;
  dnaLink: string;
  privacyLink: string;
  cookiesLink: string;
  /** form */
  fName: string;
  fOptional: string;
  fEmail: string;
  fSubject: string;
  fMessage: string;
  fPlaceholder: string;
  fSend: string;
  fSending: string;
  fPrivacyNote: string;
  fSentTitle: string;
  fSentBody: string;
  fErrInvalidEmail: string;
  fErrShort: string;
  fErrRate: string;
  fErrUnknown: string;
  fFallback: string;
  subjects: string[];
}

const en: ContactStrings = {
  title: "Contact report.gg — Support, Data Corrections and Press",
  description:
    "Reach the report.gg team: support and bug reports, data corrections, privacy requests, copyright notices, advertising and press. Email contact@report.gg or use the form.",
  ogTitle: "Contact report.gg",
  ogDescription:
    "Support, data corrections, privacy requests, copyright notices, advertising and press contacts for report.gg.",

  h1: "Contact",
  intro1:
    "report.gg is an independent League of Legends analytics site. There is a person behind every reply — write in English or Turkish. The fastest route is email:",
  intro2: "We answer within three business days.",

  formHeading: "Send a message",
  formSub:
    "The form goes to the same inbox as the address above. Include the page URL if your message is about a specific champion, matchup or profile.",

  topicsHeading: "What to write about",
  topics: [
    {
      heading: "Support and bug reports",
      body: "Something rendered wrong, a page failed to load, or a filter behaved strangely? Tell us the exact URL and what you expected to see. Screenshots help. We fix reproducible display bugs quickly because the same bug usually affects every champion or every profile on that route.",
    },
    {
      heading: "Data corrections",
      body: "All game data comes from the official Riot Games API and is aggregated per patch, region and rank. If a number looks wrong — a win rate, a match that is missing from a profile, a rank that did not update — send us the URL and the Riot ID. We can trace an individual match through our pipeline and tell you exactly which step produced the number.",
    },
    {
      heading: "Privacy and data requests",
      body: "Player data on report.gg is public match data served by Riot's API under a production key. If you want to know what we store about an account, or want a profile removed from our search index, write to us with the Riot ID and we will answer.",
    },
    {
      heading: "Copyright and takedown notices",
      body: "League of Legends and all related assets are trademarks of Riot Games, Inc. report.gg is not endorsed by Riot Games. If you believe material on this site infringes your rights, email us with the URL, a description of the work and your contact details, and we will review it.",
    },
    {
      heading: "Advertising, partnerships and press",
      body: "We work with creators and publishers who want data-backed League of Legends content. If you are writing about the site, or want statistics for an article or a video, tell us what you need — we can usually provide the aggregate numbers behind any published page.",
    },
  ],

  beforeHeading: "Before you write",
  beforeBody1:
    "A profile that looks out of date usually just needs the refresh button on that page — we pull new matches on demand rather than polling every account. Champion statistics are rebuilt per patch, so a brand new champion or a brand new patch will show a small sample until enough ranked games have been processed; pages without a meaningful sample are deliberately not published. How the numbers are produced is documented on",
  beforeAnd: "and",
  aboutLink: "About",
  dnaLink: "Playstyle DNA",
  privacyLink: "Privacy Policy",
  cookiesLink: "Cookie Policy",

  fName: "Name",
  fOptional: "(optional)",
  fEmail: "Email",
  fSubject: "Subject",
  fMessage: "Message",
  fPlaceholder: "If this is about a specific page, please include the URL.",
  fSend: "Send message",
  fSending: "Sending…",
  fPrivacyNote:
    "We use your address only to reply. No newsletter, no third parties.",
  fSentTitle: "Message received.",
  fSentBody:
    "We read every message and reply from contact@report.gg, usually within three business days.",
  fErrInvalidEmail: "Please enter a valid email address so we can reply.",
  fErrShort: "Please describe your request in at least a couple of sentences.",
  fErrRate: "Too many messages from this address. Please try again later.",
  fErrUnknown: "Something went wrong. Please email us directly.",
  fFallback:
    "Our form service is not reachable right now. Please email us directly — it reaches the same inbox.",
  subjects: [
    "General question",
    "Data correction",
    "Bug report",
    "Privacy / data request",
    "Copyright / DMCA",
    "Advertising & partnerships",
    "Press",
  ],
};

const tr: ContactStrings = {
  title: "report.gg İletişim — Destek, Veri Düzeltme ve Basın",
  description:
    "report.gg ekibine ulaş: destek ve hata bildirimi, veri düzeltmeleri, gizlilik talepleri, telif bildirimleri, reklam ve basın. contact@report.gg adresine yaz ya da formu kullan.",
  ogTitle: "report.gg İletişim",
  ogDescription:
    "report.gg için destek, veri düzeltme, gizlilik talepleri, telif bildirimleri, reklam ve basın iletişimi.",

  h1: "İletişim",
  intro1:
    "report.gg bağımsız bir League of Legends analiz sitesidir. Her yanıtın arkasında bir insan var — Türkçe ya da İngilizce yazabilirsin. En hızlı yol e-posta:",
  intro2: "Üç iş günü içinde yanıtlıyoruz.",

  formHeading: "Mesaj gönder",
  formSub:
    "Form yukarıdaki adresle aynı gelen kutusuna düşer. Mesajın belirli bir şampiyon, eşleşme ya da profille ilgiliyse sayfanın adresini de ekle.",

  topicsHeading: "Ne hakkında yazabilirsin",
  topics: [
    {
      heading: "Destek ve hata bildirimi",
      body: "Bir şey yanlış çizildi, sayfa yüklenmedi ya da bir filtre tuhaf davrandı mı? Tam adresi ve ne görmeyi beklediğini yaz; ekran görüntüsü işimizi hızlandırır. Tekrarlanabilir görüntü hatalarını hızla düzeltiyoruz, çünkü aynı hata genelde o rotadaki her şampiyonu ya da her profili etkiliyor.",
    },
    {
      heading: "Veri düzeltmeleri",
      body: "Tüm oyun verisi resmî Riot Games API'sinden geliyor ve yama, bölge ve lig bazında toplanıyor. Bir sayı yanlış görünüyorsa — kazanma oranı, profilde eksik bir maç, güncellenmeyen bir lig — sayfanın adresini ve Riot ID'yi gönder. Tek bir maçı boru hattımız boyunca izleyip o sayıyı hangi adımın ürettiğini söyleyebiliriz.",
    },
    {
      heading: "Gizlilik ve veri talepleri",
      body: "report.gg'deki oyuncu verisi, Riot'un API'si üzerinden üretim anahtarıyla sunulan herkese açık maç verisidir. Bir hesap hakkında ne sakladığımızı öğrenmek ya da bir profilin arama dizinimizden çıkarılmasını istemek için Riot ID ile bize yaz; yanıtlıyoruz.",
    },
    {
      heading: "Telif ve kaldırma bildirimleri",
      body: "League of Legends ve ilgili tüm varlıklar Riot Games, Inc. şirketinin ticari markalarıdır. report.gg, Riot Games tarafından desteklenmemektedir. Bu sitedeki bir içeriğin haklarını ihlal ettiğini düşünüyorsan adresi, eserin tanımını ve iletişim bilgilerini yaz; inceleyeceğiz.",
    },
    {
      heading: "Reklam, iş birliği ve basın",
      body: "Veriye dayalı League of Legends içeriği üreten yayıncı ve içerik üreticileriyle çalışıyoruz. Site hakkında yazıyorsan ya da bir yazı/video için istatistik istiyorsan neye ihtiyacın olduğunu söyle — yayınlanmış herhangi bir sayfanın arkasındaki toplu sayıları genellikle paylaşabiliriz.",
    },
  ],

  beforeHeading: "Yazmadan önce",
  beforeBody1:
    "Güncel görünmeyen bir profilin genelde o sayfadaki yenile düğmesine ihtiyacı vardır — yeni maçları her hesabı sürekli yoklayarak değil, talep üzerine indiriyoruz. Şampiyon istatistikleri her yamada yeniden kurulur; yeni bir şampiyon ya da yeni bir yama, yeterli dereceli maç işlenene kadar küçük örneklem gösterir. Anlamlı örneklemi olmayan sayfaları bilerek yayınlamıyoruz. Sayıların nasıl üretildiği şu sayfalarda anlatılıyor:",
  beforeAnd: "ve",
  aboutLink: "Hakkında",
  dnaLink: "Oyun Tarzı DNA'sı",
  privacyLink: "Gizlilik Politikası",
  cookiesLink: "Çerez Politikası",

  fName: "Ad",
  fOptional: "(isteğe bağlı)",
  fEmail: "E-posta",
  fSubject: "Konu",
  fMessage: "Mesaj",
  fPlaceholder: "Belirli bir sayfayla ilgiliyse lütfen adresini ekle.",
  fSend: "Mesajı gönder",
  fSending: "Gönderiliyor…",
  fPrivacyNote:
    "Adresini yalnızca yanıt vermek için kullanıyoruz. Bülten yok, üçüncü taraf yok.",
  fSentTitle: "Mesajın bize ulaştı.",
  fSentBody:
    "Her mesajı okuyoruz ve contact@report.gg adresinden, genellikle üç iş günü içinde yanıtlıyoruz.",
  fErrInvalidEmail: "Yanıt verebilmemiz için geçerli bir e-posta adresi gir.",
  fErrShort: "Talebini en az birkaç cümleyle anlatır mısın?",
  fErrRate: "Bu adresten çok fazla mesaj geldi. Lütfen daha sonra tekrar dene.",
  fErrUnknown: "Bir şeyler ters gitti. Lütfen doğrudan e-posta gönder.",
  fFallback:
    "Form servisimize şu an ulaşılamıyor. Lütfen doğrudan e-posta gönder — aynı gelen kutusuna düşüyor.",
  subjects: [
    "Genel soru",
    "Veri düzeltme",
    "Hata bildirimi",
    "Gizlilik / veri talebi",
    "Telif / DMCA",
    "Reklam ve iş birliği",
    "Basın",
  ],
};

export function contactStrings(lang: Lang): ContactStrings {
  return lang === "tr" ? tr : en;
}
