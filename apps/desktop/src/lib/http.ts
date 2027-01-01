import { invoke } from "@tauri-apps/api/core";
import type { CookieScope, StoredCookie, HttpRequest, HttpResponse } from "./types";

export const nativeHttpAvailable = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function listCookies(scope: CookieScope): Promise<StoredCookie[]> {
  if (!nativeHttpAvailable()) throw new Error("Cookie jars are available in the Relay desktop app.");
  return invoke("list_cookies", { scope });
}
export async function deleteCookie(scope: CookieScope, cookie: StoredCookie): Promise<void> {
  return invoke("delete_cookie", { scope, domain: cookie.domain, path: cookie.path, name: cookie.name });
}
export async function clearCookies(scope: CookieScope): Promise<void> {
  return invoke("clear_cookies", { scope });
}
export async function clearAllCookieJars(): Promise<void> {
  if (nativeHttpAvailable()) await invoke("clear_cookie_jars");
}

/**
 * Send via the native Rust client (no CORS). When running the UI in a plain browser
 * (`pnpm dev` without Tauri), fall back to fetch — handy for UI work, but CORS applies.
 */
export async function sendHttp(req: HttpRequest): Promise<HttpResponse> {
  if (nativeHttpAvailable()) return invoke<HttpResponse>("send_http", { req });

  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body ?? undefined,
      credentials: "omit",
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("The browser could not reach this API. It may be blocking requests from Relay through CORS, or the server may be unreachable. Use the Relay desktop app (run pnpm dev from the project folder) to send requests through its native HTTP client. For browser use, the API must allow Relay’s exact origin in its CORS settings.");
    }
    throw error;
  }
  const buf = await res.arrayBuffer();
  return {
    status: res.status,
    status_text: res.statusText,
    headers: [...res.headers.entries()],
    body: new TextDecoder().decode(buf),
    is_binary: false,
    size_bytes: buf.byteLength,
    elapsed_ms: Math.round(performance.now() - started),
  };
}
