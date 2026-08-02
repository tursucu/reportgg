"use client";

// Çerez onayı — tek kaynak.
//
// Neden gerekli: GA4 + AdSense yüklüyoruz ve EU/TR ziyaretçilerimiz var.
// Bu iki hizmet onay olmadan izleme çerezi yazamaz (ePrivacy/GDPR + KVKK).
// Google tarafında bunun protokolü **Consent Mode v2**: script'ler yüklenir
// ama dört sinyal (ad_storage, ad_user_data, ad_personalization,
// analytics_storage) varsayılan olarak "denied" başlar; kullanıcı kabul
// edince "granted"a çevrilir. Reddedilse bile AdSense kişiselleştirilmemiş
// reklam gösterebildiği için gelir tamamen kesilmez.
//
// Kendi ölçüm beacon'ımız (rl-sid + /api/events) da analitik onayına bağlı:
// birinci-taraf da olsa zorunlu olmayan bir depolama, aynı kurala tabi.
//
// Depolama: localStorage `rl-consent` = {"v":1,"analytics":bool,"ads":bool,"ts":epoch}.
// Karar YOKSA banner çıkar. useSyncExternalStore ile okunur — sunucu anlık
// görüntüsü boş olduğundan banner SSR'da hiç çizilmez (hidrasyon uyuşmazlığı
// ve ilk boyamada zıplama olmaz), karar istemcide hidrasyondan sonra gelir.

export interface Consent {
  analytics: boolean;
  ads: boolean;
}

export const CONSENT_KEY = "rl-consent";
const VERSION = 1;

interface Stored extends Consent {
  v: number;
  ts: number;
}

const listeners = new Set<() => void>();
// Footer'daki "çerez ayarları" bağlantısı kararı SİLMEDEN paneli yeniden
// açabilsin diye bir bayrak (anlık görüntünün parçası → değişince abone
// bileşenler yeniden render olur).
//
// ⚠️ Bu ÖNCE artan bir sayaçtı ve save() sıfırlamıyordu: footer'dan paneli bir
// kez açan kullanıcıda banner kabul edilse bile bir daha kapanmıyordu
// (kullanıcı bildirimi "kabul etsen de açık kalıyor"). Karar verildiğinde
// bayrak da düşer.
let manualOpen = false;

function readRaw(): string {
  try {
    return localStorage.getItem(CONSENT_KEY) ?? "";
  } catch {
    return "";
  }
}

function notify() {
  listeners.forEach((cb) => cb());
}

/** Snapshot string'i: "<ham json>|<panel elle açıldı mı>" — değere göre kararlı. */
export const consentStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    window.addEventListener("storage", cb);
    return () => {
      listeners.delete(cb);
      window.removeEventListener("storage", cb);
    };
  },
  getSnapshot: () => `${readRaw()}|${manualOpen ? "open" : "0"}`,
  // Sunucuda karar bilinemez: banner çizilmez, hidrasyondan sonra gelir.
  getServerSnapshot: () => "|server",
  save(c: Consent) {
    const rec: Stored = { v: VERSION, ...c, ts: Date.now() };
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(rec));
    } catch {
      /* özel mod: karar yalnız bu oturumda geçerli olur */
    }
    // Karar verildi: elle açma bayrağı da düşer, aksi halde panel açık kalır.
    manualOpen = false;
    applyToGoogle(c);
    notify();
  },
  reopen() {
    manualOpen = true;
    notify();
  },
};

/** Snapshot'ı çözer: karar + panelin açık olması gerekip gerekmediği. */
export function parseConsent(snapshot: string): {
  decision: Consent | null;
  reopened: boolean;
  serverPass: boolean;
} {
  const [raw, tail] = snapshot.split("|");
  if (tail === "server") return { decision: null, reopened: false, serverPass: true };
  const reopened = tail === "open";
  let decision: Consent | null = null;
  try {
    const p = JSON.parse(raw) as Partial<Stored>;
    // Sürüm atlarsa (yeni bir çerez kategorisi eklenirse) onay yeniden sorulur.
    if (p && p.v === VERSION) {
      decision = { analytics: !!p.analytics, ads: !!p.ads };
    }
  } catch {
    /* bozuk kayıt = karar yok */
  }
  return { decision, reopened, serverPass: false };
}

type Signal = "granted" | "denied";

/** Consent Mode v2 güncellemesi — gtag yüklendiyse anında geçerli olur. */
export function applyToGoogle(c: Consent) {
  const g = (window as unknown as { gtag?: (...a: unknown[]) => void }).gtag;
  const ad: Signal = c.ads ? "granted" : "denied";
  const an: Signal = c.analytics ? "granted" : "denied";
  g?.("consent", "update", {
    ad_storage: ad,
    ad_user_data: ad,
    ad_personalization: ad,
    analytics_storage: an,
  });
}

/**
 * Sayfa açılışında çalışan satır-içi script (layout). gtag/AdSense
 * yüklenmeden ÖNCE varsayılanları "denied" yapar ve saklanmış karar varsa
 * hemen uygular; aksi halde ilk saniyede onaysız çerez yazılabilirdi.
 */
export const consentBootScript = `
(function(){
  window.dataLayer=window.dataLayer||[];
  function gtag(){dataLayer.push(arguments);}
  window.gtag=window.gtag||gtag;
  gtag('consent','default',{
    ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',
    analytics_storage:'denied',functionality_storage:'granted',
    security_storage:'granted',wait_for_update:500
  });
  try{
    var s=JSON.parse(localStorage.getItem(${JSON.stringify(CONSENT_KEY)})||'null');
    if(s&&s.v===${VERSION}){
      var a=s.ads?'granted':'denied';
      gtag('consent','update',{
        ad_storage:a,ad_user_data:a,ad_personalization:a,
        analytics_storage:s.analytics?'granted':'denied'
      });
    }
  }catch(e){}
})();`;
