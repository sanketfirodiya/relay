import { invoke } from "@tauri-apps/api/core";
import type { HttpRequest, HttpResponse } from "./types";

const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Send via the native Rust client (no CORS). When running the UI in a plain browser
 * (`pnpm dev` without Tauri), fall back to fetch — handy for UI work, but CORS applies.
 */
export async function sendHttp(req: HttpRequest): Promise<HttpResponse> {
  if (inTauri()) return invoke<HttpResponse>("send_http", { req });

  const started = performance.now();
  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body ?? undefined,
  });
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
