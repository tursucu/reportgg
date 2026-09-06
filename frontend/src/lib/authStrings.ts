import type { Lang } from "./i18n";

/**
 * Giriş / kayıt / hesap ekranlarının metinleri.
 *
 * ⚠️ Neden `lib/i18n.ts` DEĞİL: o dosya (ve `lib/locales/**`, `seoStrings.ts`)
 * `rgg-copywriter` rolünün sahipliğinde — başka rol düzenlemez. Bu ekranlar
 * yeni ve tamamen kendi metin kümesini taşıyor, o yüzden burada yaşıyorlar.
 * **Devir notu (rgg-copywriter):** bu sözlük olduğu gibi `i18n.ts`'e taşınıp
 * 12 dile çevrilebilir; taşınınca burası sadece re-export'a düşer.
 *
 * Şimdilik en + tr dolu; diğer 12 dil EN'e düşer (sitenin genel kuralı).
 * Sözlük SUNUCUDA çözülür ve prop olarak geçer — client bundle tek dil taşır.
 */

export interface AuthStrings {
  // ortak
  brandBack: string;
  or: string;
  emailLabel: string;
  passwordLabel: string;
  displayNameLabel: string;
  optional: string;
  showPassword: string;
  hidePassword: string;
  // giriş
  signInTitle: string;
  signInSub: string;
  signInCta: string;
  signInBusy: string;
  googleCta: string;
  forgotLink: string;
  noAccount: string;
  signUpLink: string;
  // kayıt
  signUpTitle: string;
  signUpSub: string;
  signUpCta: string;
  signUpBusy: string;
  haveAccount: string;
  signInLink: string;
  passwordHint: string;
  termsNote: string;
  termsLink: string;
  privacyLink: string;
  // şifre sıfırlama
  forgotTitle: string;
  forgotSub: string;
  forgotCta: string;
  forgotSent: string;
  resetTitle: string;
  resetSub: string;
  resetCta: string;
  resetDone: string;
  newPassword: string;
  // hesap
  accountTitle: string;
  accountEmail: string;
  accountProvider: string;
  providerGoogle: string;
  providerPassword: string;
  accountCreated: string;
  accountPlan: string;
  planFree: string;
  planPremium: string;
  emailUnverified: string;
  resendCta: string;
  resendSent: string;
  signOut: string;
  // riot bağlama
  riotTitle: string;
  riotNone: string;
  riotStartCta: string;
  riotGameName: string;
  riotTagLine: string;
  riotRegion: string;
  riotStep1: string;
  riotStep2: string;
  riotStep3: string;
  riotVerifyCta: string;
  riotVerifyBusy: string;
  riotCancel: string;
  riotLinked: string;
  riotViewProfile: string;
  riotUnlink: string;
  riotOneAccount: string;
  riotExpires: string;
  riotWhyIcon: string;
  // hatalar
  errInvalidCredentials: string;
  errEmailTaken: string;
  errWeakPassword: string;
  errInvalidEmail: string;
  errEmailUnverified: string;
  errInvalidToken: string;
  errSummonerNotFound: string;
  errAlreadyClaimed: string;
  errIconMismatch: string;
  errExpired: string;
  errNoPassword: string;
  errRateLimited: string;
  errUnauthenticated: string;
  errUnknownRegion: string;
  errCooldown: string;
  errUnknown: string;
  errUnavailable: string;
}

const en: AuthStrings = {
  brandBack: "Back to report.gg",
  or: "or",
  emailLabel: "Email",
  passwordLabel: "Password",
  displayNameLabel: "Display name",
  optional: "optional",
  showPassword: "Show password",
  hidePassword: "Hide password",

  signInTitle: "Sign in",
  signInSub: "Sign in to claim your Riot account and keep your analysis in one place.",
  signInCta: "Sign in",
  signInBusy: "Signing in…",
  googleCta: "Continue with Google",
  forgotLink: "Forgot your password?",
  noAccount: "No account yet?",
  signUpLink: "Create one",

  signUpTitle: "Create account",
  signUpSub: "One account, one Riot ID. Free — reading report.gg never requires an account.",
  signUpCta: "Create account",
  signUpBusy: "Creating…",
  haveAccount: "Already have an account?",
  signInLink: "Sign in",
  passwordHint: "At least 10 characters.",
  termsNote: "By creating an account you accept our",
  termsLink: "Terms of Service",
  privacyLink: "Privacy Policy",

  forgotTitle: "Reset password",
  forgotSub: "Enter your email address and we will send a reset link if an account exists.",
  forgotCta: "Send reset link",
  forgotSent: "If that address has an account, a reset link is on its way. Check your inbox.",
  resetTitle: "Choose a new password",
  resetSub: "This link works once and expires shortly after it was sent.",
  resetCta: "Save password",
  resetDone: "Your password has been changed. You can sign in now.",
  newPassword: "New password",

  accountTitle: "Account",
  accountEmail: "Email",
  accountProvider: "Sign-in method",
  providerGoogle: "Google",
  providerPassword: "Email and password",
  accountCreated: "Member since",
  accountPlan: "Plan",
  planFree: "Free",
  planPremium: "Premium",
  emailUnverified: "Your email address is not verified yet.",
  resendCta: "Resend verification email",
  resendSent: "Verification email sent. Check your inbox.",
  signOut: "Sign out",

  riotTitle: "Riot account",
  riotNone: "No Riot account linked yet. Claim yours to unlock personal analysis.",
  riotStartCta: "Claim my account",
  riotGameName: "Riot ID",
  riotTagLine: "Tag",
  riotRegion: "Region",
  riotStep1: "1 — Open the League client and go to your profile.",
  riotStep2: "2 — Change your profile icon to the one shown below.",
  riotStep3: "3 — Come back and press Verify. You can change the icon back afterwards.",
  riotVerifyCta: "Verify",
  riotVerifyBusy: "Checking…",
  riotCancel: "Cancel",
  riotLinked: "Verified",
  riotViewProfile: "Open profile",
  riotUnlink: "Unlink",
  riotOneAccount: "One Riot account per report.gg account.",
  riotExpires: "Expires",
  riotWhyIcon:
    "We verify ownership through the profile icon because it is the only thing on a public profile that only the account owner can change.",

  errInvalidCredentials: "Email or password is wrong.",
  errEmailTaken: "That email address already has an account.",
  errWeakPassword: "Please choose a longer password (at least 10 characters).",
  errInvalidEmail: "That does not look like a valid email address.",
  errEmailUnverified: "Please confirm your email address first — check your inbox.",
  errInvalidToken: "This reset link is no longer valid. Please request a new one.",
  errSummonerNotFound: "We could not find that Riot ID in that region.",
  errAlreadyClaimed: "That Riot account is already linked to another report.gg account.",
  errIconMismatch: "The profile icon does not match yet. Change it in the client, wait a moment and try again.",
  errExpired: "This verification expired. Start it again.",
  errNoPassword: "This account signs in with Google. Use the Google button above.",
  errRateLimited: "Too many attempts. Please wait a minute and try again.",
  errUnauthenticated: "Your session has expired. Please sign in again.",
  errUnknownRegion: "That region is not one we track.",
  errCooldown: "Please wait a moment before trying again.",
  errUnknown: "Something went wrong. Please try again.",
  errUnavailable: "The account service is unreachable right now. Please try again in a moment.",
};

const tr: AuthStrings = {
  brandBack: "report.gg'ye dön",
  or: "veya",
  emailLabel: "E-posta",
  passwordLabel: "Şifre",
  displayNameLabel: "Görünen ad",
  optional: "isteğe bağlı",
  showPassword: "Şifreyi göster",
  hidePassword: "Şifreyi gizle",

  signInTitle: "Giriş yap",
  signInSub: "Riot hesabını sahiplenmek ve analizlerini tek yerde toplamak için giriş yap.",
  signInCta: "Giriş yap",
  signInBusy: "Giriş yapılıyor…",
  googleCta: "Google ile devam et",
  forgotLink: "Şifreni mi unuttun?",
  noAccount: "Hesabın yok mu?",
  signUpLink: "Hesap oluştur",

  signUpTitle: "Hesap oluştur",
  signUpSub: "Tek hesap, tek Riot ID. Ücretsiz — report.gg'yi okumak için hesap gerekmez.",
  signUpCta: "Hesap oluştur",
  signUpBusy: "Oluşturuluyor…",
  haveAccount: "Zaten hesabın var mı?",
  signInLink: "Giriş yap",
  passwordHint: "En az 10 karakter.",
  termsNote: "Hesap oluşturarak şunları kabul etmiş olursun:",
  termsLink: "Kullanım Şartları",
  privacyLink: "Gizlilik Politikası",

  forgotTitle: "Şifre sıfırlama",
  forgotSub: "E-posta adresini yaz; hesap varsa sıfırlama bağlantısı gönderilir.",
  forgotCta: "Sıfırlama bağlantısı gönder",
  forgotSent: "Bu adrese ait bir hesap varsa sıfırlama bağlantısı yolda. Gelen kutunu kontrol et.",
  resetTitle: "Yeni şifre belirle",
  resetSub: "Bu bağlantı bir kez çalışır ve kısa süre sonra geçersiz olur.",
  resetCta: "Şifreyi kaydet",
  resetDone: "Şifren değiştirildi. Artık giriş yapabilirsin.",
  newPassword: "Yeni şifre",

  accountTitle: "Hesap",
  accountEmail: "E-posta",
  accountProvider: "Giriş yöntemi",
  providerGoogle: "Google",
  providerPassword: "E-posta ve şifre",
  accountCreated: "Üyelik başlangıcı",
  accountPlan: "Plan",
  planFree: "Ücretsiz",
  planPremium: "Premium",
  emailUnverified: "E-posta adresin henüz doğrulanmadı.",
  resendCta: "Doğrulama e-postasını yeniden gönder",
  resendSent: "Doğrulama e-postası gönderildi. Gelen kutunu kontrol et.",
  signOut: "Çıkış yap",

  riotTitle: "Riot hesabı",
  riotNone: "Henüz bağlı Riot hesabın yok. Sahiplen ve kişisel analizleri aç.",
  riotStartCta: "Hesabımı sahiplen",
  riotGameName: "Riot ID",
  riotTagLine: "Etiket",
  riotRegion: "Bölge",
  riotStep1: "1 — League istemcisini aç ve profiline git.",
  riotStep2: "2 — Profil simgeni aşağıdaki simgeyle değiştir.",
  riotStep3: "3 — Buraya dönüp Doğrula'ya bas. Sonra simgeni geri alabilirsin.",
  riotVerifyCta: "Doğrula",
  riotVerifyBusy: "Kontrol ediliyor…",
  riotCancel: "Vazgeç",
  riotLinked: "Doğrulandı",
  riotViewProfile: "Profili aç",
  riotUnlink: "Bağlantıyı kaldır",
  riotOneAccount: "report.gg hesabı başına tek Riot hesabı.",
  riotExpires: "Son geçerlilik",
  riotWhyIcon:
    "Sahipliği profil simgesiyle doğruluyoruz: herkese açık profilde yalnızca hesabın sahibinin değiştirebildiği tek şey o.",

  errInvalidCredentials: "E-posta ya da şifre hatalı.",
  errEmailTaken: "Bu e-posta adresiyle zaten bir hesap var.",
  errWeakPassword: "Daha uzun bir şifre seç (en az 10 karakter).",
  errInvalidEmail: "Bu geçerli bir e-posta adresine benzemiyor.",
  errEmailUnverified: "Önce e-posta adresini doğrula — gelen kutunu kontrol et.",
  errInvalidToken: "Bu sıfırlama bağlantısı artık geçerli değil. Yenisini iste.",
  errSummonerNotFound: "Bu Riot ID'yi o bölgede bulamadık.",
  errAlreadyClaimed: "Bu Riot hesabı başka bir report.gg hesabına bağlı.",
  errIconMismatch: "Profil simgesi henüz eşleşmiyor. İstemciden değiştir, biraz bekle ve tekrar dene.",
  errExpired: "Bu doğrulama süresi doldu. Baştan başlat.",
  errNoPassword: "Bu hesap Google ile giriş yapıyor. Yukarıdaki Google butonunu kullan.",
  errRateLimited: "Çok fazla deneme. Bir dakika bekleyip tekrar dene.",
  errUnauthenticated: "Oturumun sona ermiş. Lütfen tekrar giriş yap.",
  errUnknownRegion: "Bu bölgeyi takip etmiyoruz.",
  errCooldown: "Tekrar denemek için biraz bekle.",
  errUnknown: "Bir şeyler ters gitti. Tekrar dener misin?",
  errUnavailable: "Hesap servisine şu an ulaşılamıyor. Birazdan tekrar dener misin?",
};

export function authStrings(lang: Lang): AuthStrings {
  return lang === "tr" ? tr : en;
}

/**
 * Backend hata kodu → kullanıcıya gösterilecek cümle.
 *
 * ⚠️ Kodlar GraphQL `AuthError.code` alanından gelir ve UPPER_SNAKE'tir
 * (backend sözleşmesi 2026-08-19). Bu dosyanın ilk hali lowercase REST
 * kodlarını eşliyordu ve HİÇBİRİ tutmuyordu — her hata "bir şeyler ters
 * gitti"ye düşüyordu. Bilinmeyen kod yine errUnknown'a düşer (kasıtlı:
 * backend yeni kod eklerse ekran patlamaz).
 */
export function authErrorText(S: AuthStrings, code: string | null): string {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return S.errInvalidCredentials;
    case "EMAIL_TAKEN":
      return S.errEmailTaken;
    case "WEAK_PASSWORD":
      return S.errWeakPassword;
    case "INVALID_EMAIL":
      return S.errInvalidEmail;
    case "NO_PASSWORD":
      return S.errNoPassword;
    case "RATE_LIMITED":
      return S.errRateLimited;
    case "INVALID_TOKEN":
      return S.errInvalidToken;
    case "UNAUTHENTICATED":
      return S.errUnauthenticated;
    case "ALREADY_CLAIMED":
    case "ACCOUNT_TAKEN":
      return S.errAlreadyClaimed;
    case "ICON_MISMATCH":
      return S.errIconMismatch;
    case "NO_CLAIM":
      return S.errExpired;
    case "PLAYER_NOT_FOUND":
      return S.errSummonerNotFound;
    case "UNKNOWN_REGION":
      return S.errUnknownRegion;
    case "COOLDOWN":
      return S.errCooldown;
    default:
      return S.errUnknown;
  }
}

/* ───────────────────────────────────────────────────────────────────────────
 * Header (Nav) oturum girişi — 14 DİLİN HEPSİ DOLU.
 *
 * Neden ayrı ve neden tam: bu beş kelime sitenin HER sayfasında görünüyor;
 * EN'e düşmesi Korece/Japonca bir sayfada tek İngilizce öğe bırakırdı.
 * Sözlük sunucuda çözülür (layout) ve prop olarak Nav'a geçer — client
 * bundle tek dil taşır, `usePrefs` sözlüğü şişmez.
 * ────────────────────────────────────────────────────────────────────────── */

export interface NavAuthStrings {
  signIn: string;
  signUp: string;
  account: string;
  signOut: string;
  myProfile: string;
  menu: string;
}

const NAV_AUTH: Record<string, NavAuthStrings> = {
  en: { signIn: "Sign in", signUp: "Sign up", account: "Account", signOut: "Sign out", myProfile: "My profile", menu: "Account menu" },
  tr: { signIn: "Giriş yap", signUp: "Kayıt ol", account: "Hesabım", signOut: "Çıkış yap", myProfile: "Profilim", menu: "Hesap menüsü" },
  ko: { signIn: "로그인", signUp: "회원가입", account: "내 계정", signOut: "로그아웃", myProfile: "내 프로필", menu: "계정 메뉴" },
  ja: { signIn: "ログイン", signUp: "新規登録", account: "アカウント", signOut: "ログアウト", myProfile: "マイプロフィール", menu: "アカウントメニュー" },
  de: { signIn: "Anmelden", signUp: "Registrieren", account: "Konto", signOut: "Abmelden", myProfile: "Mein Profil", menu: "Kontomenü" },
  fr: { signIn: "Se connecter", signUp: "S'inscrire", account: "Compte", signOut: "Se déconnecter", myProfile: "Mon profil", menu: "Menu du compte" },
  es: { signIn: "Iniciar sesión", signUp: "Registrarse", account: "Cuenta", signOut: "Cerrar sesión", myProfile: "Mi perfil", menu: "Menú de cuenta" },
  it: { signIn: "Accedi", signUp: "Registrati", account: "Account", signOut: "Esci", myProfile: "Il mio profilo", menu: "Menu account" },
  pt: { signIn: "Entrar", signUp: "Criar conta", account: "Conta", signOut: "Sair", myProfile: "Meu perfil", menu: "Menu da conta" },
  ru: { signIn: "Войти", signUp: "Регистрация", account: "Аккаунт", signOut: "Выйти", myProfile: "Мой профиль", menu: "Меню аккаунта" },
  pl: { signIn: "Zaloguj się", signUp: "Zarejestruj się", account: "Konto", signOut: "Wyloguj się", myProfile: "Mój profil", menu: "Menu konta" },
  "zh-tw": { signIn: "登入", signUp: "註冊", account: "帳號", signOut: "登出", myProfile: "我的個人檔案", menu: "帳號選單" },
  vi: { signIn: "Đăng nhập", signUp: "Đăng ký", account: "Tài khoản", signOut: "Đăng xuất", myProfile: "Hồ sơ của tôi", menu: "Menu tài khoản" },
  th: { signIn: "เข้าสู่ระบบ", signUp: "สมัครสมาชิก", account: "บัญชี", signOut: "ออกจากระบบ", myProfile: "โปรไฟล์ของฉัน", menu: "เมนูบัญชี" },
};

export function navAuthStrings(lang: Lang): NavAuthStrings {
  return NAV_AUTH[lang] ?? NAV_AUTH.en;
}
