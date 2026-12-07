import type { EnvVar, HttpRequest, KV, RequestFields } from "./types";

const VAR_RE = /\{\{\s*([\w.-]+)\s*\}\}/g;

/** Replace {{name}} placeholders. Unknown variables are left intact so they're visible. */
export function interpolate(input: string, vars: Record<string, string>): string {
  return input.replace(VAR_RE, (match, name: string) => (name in vars ? vars[name] : match));
}

/** Names referenced in a string that have no value in `vars`. */
export function unresolved(input: string, vars: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const m of input.matchAll(VAR_RE)) if (!(m[1] in vars)) out.add(m[1]);
  return [...out];
}

/** Merge shared environment variables with this user's locally stored secret values. */
export function resolveVariables(vars: EnvVar[], localSecrets: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of vars) {
    if (!v.enabled || !v.key) continue;
    out[v.key] = v.secret ? localSecrets[v.key] ?? "" : v.value;
  }
  return out;
}

const enabled = (rows: KV[]) => rows.filter((r) => r.enabled && r.key.trim() !== "");

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

/** Turn a saved request + variables into a concrete HTTP request. */
export function buildHttpRequest(req: RequestFields, vars: Record<string, string>): HttpRequest {
  const i = (s: string) => interpolate(s, vars);

  let url = i(req.url.trim());
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;

  const query = enabled(req.params).map(
    (p) => `${encodeURIComponent(i(p.key))}=${encodeURIComponent(i(p.value))}`,
  );
  const headers: [string, string][] = enabled(req.headers).map((h) => [i(h.key), i(h.value)]);
  const hasHeader = (name: string) => headers.some(([k]) => k.toLowerCase() === name.toLowerCase());

  const auth = req.auth;
  if (auth.type === "bearer" && auth.token) headers.push(["Authorization", `Bearer ${i(auth.token)}`]);
  if (auth.type === "basic") headers.push(["Authorization", `Basic ${b64(`${i(auth.username)}:${i(auth.password)}`)}`]);
  if (auth.type === "apikey" && auth.key) {
    if (auth.in === "header") headers.push([i(auth.key), i(auth.value)]);
    else query.push(`${encodeURIComponent(i(auth.key))}=${encodeURIComponent(i(auth.value))}`);
  }

  if (query.length) url += (url.includes("?") ? "&" : "?") + query.join("&");

  let body: string | null = null;
  const method = req.method.toUpperCase();
  if (req.body.mode !== "none" && method !== "GET" && method !== "HEAD") {
    if (req.body.mode === "form-urlencoded") {
      body = enabled(req.body.form ?? [])
        .map((f) => `${encodeURIComponent(i(f.key))}=${encodeURIComponent(i(f.value))}`)
        .join("&");
      if (!hasHeader("content-type")) headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
    } else {
      body = i(req.body.raw);
      if (!hasHeader("content-type"))
        headers.push(["Content-Type", req.body.mode === "json" ? "application/json" : "text/plain"]);
    }
  }

  return { method, url, headers, body };
}
