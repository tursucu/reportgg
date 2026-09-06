// Arayüzün ağ kapısı. Hiçbir ekran doğrudan `fetch` KULLANMAZ:
// istek Rust'a (`gql` komutu) verilir, oradan çerezli reqwest istemcisiyle
// gider. Gerekçe: oturum HttpOnly çerezle taşınıyor ve webview çapraz kaynak
// sayılır — SameSite=Lax çerezi XHR'a takmaz. Ayrıntı: src-tauri/src/api/jar.rs
import { invoke } from "@tauri-apps/api/core";

export class GqlError extends Error {}

/** Tek GraphQL çağrısı. Tipli hatalar (AuthError/PlayerError) `data` içinde
 *  döner; buradan atılan hata yalnız taşıma/şema hatasıdır. */
export async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  try {
    return (await invoke("gql", { query, variables: variables ?? {} })) as T;
  } catch (e) {
    throw new GqlError(String(e));
  }
}

export interface AppInfo {
  version: string;
  apiUrl: string;
  hasSession: boolean;
  platform: string;
}

export const appInfo = () => invoke<AppInfo>("app_info");
export const clearSession = () => invoke<boolean>("clear_session");
