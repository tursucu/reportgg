"use client";

/**
 * Theme (light/dark) + language (en/tr) preferences.
 *
 * Tercihler COOKIE'de yaşar (rl-lang / rl-theme): sunucu bileşeni layout.tsx
 * cookie'yi okuyup ilk render'ı DOĞRU dil/temayla basar — "İngilizce gelip
 * Türkçe'ye dönme" flash'ı olmaz. localStorage eski kullanıcılar için geçiş
 * fallback'i olarak okunur ve cookie'ye taşınır.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { strings, type Lang, type Strings } from "./i18n";

interface Prefs {
  theme: "light" | "dark";
  lang: Lang;
  L: Strings;
  toggleTheme: () => void;
  toggleLang: () => void;
}

const PrefsContext = createContext<Prefs | null>(null);

const YEAR = 60 * 60 * 24 * 365;
const setCookie = (k: string, v: string) => {
  document.cookie = `${k}=${v}; path=/; max-age=${YEAR}; samesite=lax`;
};

export function PrefsProvider({
  children,
  initialLang = "en",
  initialTheme = "light",
}: {
  children: React.ReactNode;
  initialLang?: Lang;
  initialTheme?: "light" | "dark";
}) {
  const [theme, setTheme] = useState<"light" | "dark">(initialTheme);
  const [lang, setLang] = useState<Lang>(initialLang);

  // Geçiş fallback'i: cookie'si olmayan eski kullanıcının localStorage
  // tercihini bir kez uygula ve cookie'ye yaz (sonraki ziyaretler flash'sız).
  useEffect(() => {
    if (!document.cookie.includes("rl-lang=")) {
      const l = localStorage.getItem("rl-lang");
      if (l === "tr" || l === "en") {
        setLang(l);
        setCookie("rl-lang", l);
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
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((cur) => {
      const next = cur === "light" ? "dark" : "light";
      localStorage.setItem("rl-theme", next);
      setCookie("rl-theme", next);
      document.documentElement.setAttribute("data-theme", next);
      return next;
    });
  }, []);

  const toggleLang = useCallback(() => {
    setLang((cur) => {
      const next: Lang = cur === "en" ? "tr" : "en";
      localStorage.setItem("rl-lang", next);
      setCookie("rl-lang", next);
      document.documentElement.setAttribute("lang", next);
      return next;
    });
  }, []);

  return (
    <PrefsContext.Provider
      value={{ theme, lang, L: strings[lang], toggleTheme, toggleLang }}
    >
      {children}
    </PrefsContext.Provider>
  );
}

export function usePrefs(): Prefs {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePrefs must be used inside PrefsProvider");
  return ctx;
}
