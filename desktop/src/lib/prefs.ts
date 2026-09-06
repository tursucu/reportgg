/** Gezinme tercihleri (kuyruk/kademe/bölge/tema) — webview localStorage'ında.
 *  Aktarım ayarlarıyla KARIŞTIRILMAZ: onlar Rust tarafında, diskte JSON. */
import { useCallback, useEffect, useState } from "react";

export interface Prefs {
  queue: number;
  tier: string;
  region: string;
  /** Profil aramalarında varsayılan bölge (platform id). */
  playerRegion: string;
  theme: "dark" | "light";
}

const KEY = "rgg.prefs.v1";

const DEFAULTS: Prefs = {
  queue: 420,
  tier: "EMERALD+",
  region: "GLOBAL",
  playerRegion: "tr1",
  theme: "dark",
};

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

export function usePrefs(): [Prefs, (p: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", prefs.theme);
  }, [prefs.theme]);

  const patch = useCallback((p: Partial<Prefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...p };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // kota/gizli mod — tercihler oturumluk kalır, uygulama çalışmaya devam eder
      }
      return next;
    });
  }, []);

  return [prefs, patch];
}
