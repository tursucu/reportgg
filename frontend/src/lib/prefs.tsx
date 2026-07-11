"use client";

/**
 * Theme (light/dark) + language preferences.
 *
 * Tercihler COOKIE'de yaşar (rl-lang / rl-theme): sunucu bileşeni layout.tsx
 * dili çözer (URL locale öneki > cookie > Accept-Language), sözlüğü sunucuda
 * birleştirir ve initialStrings olarak geçer — client bundle'a 14 dilin
 * sözlüğü girmez. Dil değişimi locale-URL'e tam navigasyondur (op.gg deseni):
 * /tr/champions gibi — proxy cookie'yi yazar, SSR yeni dilde basar.
 */

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { strings, type Lang, type Strings } from "./i18n";
import { DEFAULT_LOCALE, isLocale, localePath, LOCALES } from "./locales";

interface Prefs {
  theme: "light" | "dark";
  lang: Lang;
  L: Strings;
  toggleTheme: () => void;
  /** Locale-URL'e navigasyonla dil değiştirir (tam sayfa yüklemesi). */
  setLang: (code: Lang) => void;
  /** Eski iki-dilli EN↔TR anahtarı (admin konsolu kullanır). */
  toggleLang: () => void;
}

const PrefsContext = createContext<Prefs | null>(null);

const YEAR = 60 * 60 * 24 * 365;
const setCookie = (k: string, v: string) => {
  document.cookie = `${k}=${v}; path=/; max-age=${YEAR}; samesite=lax`;
};

/** Mevcut path'ten locale önekini düşürür (/tr/champions → /champions). */
function stripLocale(pathname: string): string {
  const seg = pathname.split("/")[1];
  if (isLocale(seg)) return pathname.slice(seg.length + 1) || "/";
  return pathname;
}

export function PrefsProvider({
  children,
  initialLang = "en",
  initialTheme = "light",
  initialStrings,
}: {
  children: React.ReactNode;
  initialLang?: Lang;
  initialTheme?: "light" | "dark";
  /** Sunucuda çözülmüş tam sözlük; yoksa EN'e düşer (eski çağrılar). */
  initialStrings?: Strings;
}) {
  const [theme, setTheme] = useState<"light" | "dark">(initialTheme);
  const [lang] = useState<Lang>(initialLang);
  const L = initialStrings ?? strings[initialLang === "tr" ? "tr" : "en"];

  // Geçiş fallback'i: cookie'si olmayan eski kullanıcının localStorage
  // tercihini bir kez uygula ve cookie'ye yaz (sonraki ziyaretler flash'sız).
  useEffect(() => {
    if (!document.cookie.includes("rl-lang=")) {
      const l = localStorage.getItem("rl-lang");
      if (l && isLocale(l) && l !== initialLang) {
        setCookie("rl-lang", l);
        window.location.reload();
        return;
      }
    }
    if (!document.cookie.includes("rl-theme=")) {
      const t = localStorage.getItem("rl-theme");
      if (t === "dark" || t === "light") {
        setTheme(t);
        setCookie("rl-theme", t);
        document.documentElement.setAttribute("data-theme", t);
      }
    }
  }, [initialLang]);

  const toggleTheme = useCallback(() => {
    setTheme((cur) => {
      const next = cur === "light" ? "dark" : "light";
      localStorage.setItem("rl-theme", next);
      setCookie("rl-theme", next);
      document.documentElement.setAttribute("data-theme", next);
      return next;
    });
  }, []);

  const setLang = useCallback((code: Lang) => {
    if (!isLocale(code)) return;
    localStorage.setItem("rl-lang", code);
    setCookie("rl-lang", code);
    const path = stripLocale(window.location.pathname);
    // Default dil öneksiz servis edilir; proxy /xx'i rewrite edip cookie'ler.
    window.location.assign(
      localePath(code === DEFAULT_LOCALE ? DEFAULT_LOCALE : code, path) + window.location.search,
    );
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === "en" ? "tr" : "en");
  }, [lang, setLang]);

  return (
    <PrefsContext.Provider value={{ theme, lang, L, toggleTheme, setLang, toggleLang }}>
      {children}
    </PrefsContext.Provider>
  );
}

export function usePrefs(): Prefs {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePrefs must be used inside PrefsProvider");
  return ctx;
}

export { LOCALES };
