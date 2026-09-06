/**
 * Oturum bağlamı — uygulamanın kapısı.
 *
 * Kullanım için kayıt/giriş ŞART: `me` null olduğu sürece App giriş kapısını
 * gösterir, hiçbir ekran render edilmez. Oturum Rust'taki kalıcı çerez
 * kavanozunda yaşadığı için yeniden açılışta giriş sorulmaz — açılışta tek bir
 * `me` sorgusu oturumu doğrular.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import * as ops from "./ops";
import type { AuthConfig, Me } from "./ops";
import { appInfo, clearSession } from "./gql";
import type { AppInfo } from "./gql";

type Status = "loading" | "anon" | "authed" | "offline";

interface SessionCtx {
  status: Status;
  me: Me | null;
  config: AuthConfig | null;
  info: AppInfo | null;
  /** Ağ hatası metni (offline durumunda gösterilir). */
  netError: string | null;
  refresh: () => Promise<void>;
  setMe: (me: Me | null) => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [netError, setNetError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await ops.fetchSession();
      setConfig(data.authConfig);
      setMe(data.me);
      setNetError(null);
      setStatus(data.me ? "authed" : "anon");
    } catch (e) {
      // Backend'e ulaşılamıyorsa "giriş yapılmamış" DEMEK yanlış olur:
      // kullanıcıya dürüst bir bağlantı hatası göster.
      setNetError(String(e));
      setStatus("offline");
    }
  }, []);

  useEffect(() => {
    appInfo().then(setInfo).catch(() => {});
    void refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await ops.logout();
    } catch {
      // Ağ hatası çıkışı engellememeli — yerel jeton yine de silinir.
    }
    await clearSession();
    setMe(null);
    setStatus("anon");
  }, []);

  const value = useMemo<SessionCtx>(
    () => ({
      status,
      me,
      config,
      info,
      netError,
      refresh,
      setMe: (next: Me | null) => {
        setMe(next);
        setStatus(next ? "authed" : "anon");
      },
      signOut,
    }),
    [status, me, config, info, netError, refresh, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession yalnız SessionProvider içinde kullanılır");
  return v;
}
