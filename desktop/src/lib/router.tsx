/**
 * Küçük, tipli yönlendirici.
 *
 * Neden react-router değil: masaüstünde URL çubuğu yok, derin bağlantı yok,
 * SSR yok. İhtiyaç duyulan tek şey "ekran + geri yığını" — bağımlılık eklemek
 * yerine 60 satır. Rota nesneleri ayrık birleşim (discriminated union) olduğu
 * için yanlış parametreyle ekran açmak derleme hatası verir.
 */
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

export type Route =
  | { k: "home" }
  | { k: "champions" }
  | { k: "champion"; name: string; role?: string | null }
  | { k: "player"; gameName: string; tagLine: string; region: string }
  | { k: "leaderboard" }
  | { k: "live" }
  | { k: "account" }
  | { k: "settings" };

export type TabKey = Route["k"];

interface Nav {
  route: Route;
  go: (r: Route) => void;
  back: () => void;
  canBack: boolean;
}

const Ctx = createContext<Nav | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([{ k: "home" }]);

  const go = useCallback((r: Route) => {
    setStack((s) => {
      const top = s[s.length - 1];
      // Aynı ekrana tekrar gitmek yığını şişirmesin.
      if (JSON.stringify(top) === JSON.stringify(r)) return s;
      return [...s, r].slice(-30);
    });
  }, []);

  const back = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  const value = useMemo<Nav>(
    () => ({ route: stack[stack.length - 1], go, back, canBack: stack.length > 1 }),
    [stack, go, back],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNav(): Nav {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNav yalnız RouterProvider içinde kullanılır");
  return v;
}
