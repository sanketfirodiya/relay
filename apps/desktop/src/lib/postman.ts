import type { AuthConfig, EnvVar, KV, RequestBody, RequestFields } from "./types";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ITEMS = 2000;

export interface ImportItem extends RequestFields {
  id: string;
  parent_id: string | null;
  kind: "folder" | "request";
  sort_order: number;
}
export interface ImportCollection {
  id: string;
  name: string;
  description: string;
  items: ImportItem[];
}
export interface ImportEnvironment {
  id: string;
  name: string;
  variables: EnvVar[];
}
export interface ImportPlan {
  collections: ImportCollection[];
  environments: ImportEnvironment[];
  warnings: string[];
}
type Obj = Record<string, unknown>;

function object(value: unknown, label: string): Obj {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Obj;
}
function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}
function text(value: unknown, label: string, fallback = ""): string {
  if (value == null) return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error(`${label} must be text, a number, or a boolean.`);
}
function name(value: unknown, label: string): string {
  const result = text(value, label).trim();
  if (!result) throw new Error(`${label} is required.`);
  return result;
}
function description(value: unknown): string {
  return typeof value === "string" ? value : value && typeof value === "object" ? text((value as Obj).content, "Description") : "";
}
function rows(value: unknown, label: string): KV[] {
  return list(value ?? [], label).map((entry, i) => {
    const row = object(entry, `${label} row ${i + 1}`);
    return { key: text(row.key, label), value: text(row.value, label), enabled: row.disabled !== true && row.enabled !== false };
  });
}
function variables(value: unknown): EnvVar[] {
  const seen = new Set<string>();
  const result = list(value ?? [], "Variables").map((entry) => {
    const row = object(entry, "Variable");
    const key = name(row.key ?? row.id, "Variable name");
    if (seen.has(key)) throw new Error(`Duplicate variable name: ${key}.`);
    seen.add(key);
    return { key, value: text(row.value, "Variable value"), enabled: row.enabled !== false && row.disabled !== true, secret: row.type === "secret" || row.secret === true };
  });
  if (result.length > MAX_IMPORT_ITEMS) throw new Error("An environment can contain at most 2,000 variables.");
  return result;
}

/** Parse exported Postman JSON locally. No imported content is executed or uploaded here. */
export function parsePostman(sources: { name: string; text: string }[]): ImportPlan {
  if (!sources.length) throw new Error("Choose a JSON file or paste JSON first.");
  if (sources.length > 20) throw new Error("Import at most 20 files at a time.");
  if (sources.reduce((n, source) => n + new TextEncoder().encode(source.text).length, 0) > MAX_IMPORT_BYTES)
    throw new Error("The combined JSON must be 5 MB or smaller.");
  const plan: ImportPlan = { collections: [], environments: [], warnings: [] };
  const warnings = new Set<string>();
  const warn = (message: string) => warnings.add(message);
  let itemCount = 0;

  function auth(value: unknown, inherited: AuthConfig): AuthConfig {
    if (value == null) return inherited;
    const a = object(value, "Authorization");
    const type = text(a.type, "Authorization type");
    if (type === "noauth") return { type: "none" };
    const attrs = a[type];
    const get = (key: string) => {
      if (Array.isArray(attrs)) return text(attrs.map((v) => object(v, "Authorization attribute")).find((v) => v.key === key)?.value, "Authorization value");
      return attrs && typeof attrs === "object" ? text((attrs as Obj)[key], "Authorization value") : "";
    };
    if (type === "bearer") return { type, token: get("token") };
    if (type === "basic") return { type, username: get("username"), password: get("password") };
    if (type === "apikey") return { type, key: get("key"), value: get("value"), in: get("in") === "query" ? "query" : "header" };
    warn(`Authorization type “${type || "unknown"}” is not supported and will need to be configured after import.`);
    return { type: "none" };
  }

  function requestUrl(value: unknown): { url: string; params: KV[] } {
    const u = value == null ? {} : typeof value === "string" ? { raw: value } : object(value, "Request URL");
    let raw = text(u.raw, "Request URL");
    if (!raw) {
      const parts = (v: unknown, separator: string) => Array.isArray(v) ? v.map((p) => typeof p === "object" && p ? text((p as Obj).value, "URL part") : text(p, "URL part")).join(separator) : text(v, "URL part");
      const host = parts(u.host, ".");
      raw = `${u.protocol ? `${text(u.protocol, "Protocol")}://` : ""}${host}${u.port ? `:${text(u.port, "Port")}` : ""}${u.path ? `/${parts(u.path, "/").replace(/^\//, "")}` : ""}`;
    }
    if (!raw.trim()) return { url: "", params: rows(u.query, "Query parameters") };
    const hash = raw.indexOf("#");
    if (hash >= 0) raw = raw.slice(0, hash);
    const question = raw.indexOf("?");
    const query = question >= 0 ? raw.slice(question + 1) : "";
    let url = question >= 0 ? raw.slice(0, question) : raw;
    const params = u.query != null ? rows(u.query, "Query parameters") : Array.from(new URLSearchParams(query), ([key, value]) => ({ key, value, enabled: true }));
    const pathVars = new Map(rows(u.variable, "URL variables").filter((v) => v.enabled).map((v) => [v.key, v.value]));
    url = url.replace(/\/:([\w-]+)/g, (_, key: string) => `/${pathVars.get(key) || `{{${key}}}`}`);
    if (params.some((p) => p.enabled && !p.key)) warn("Query parameters with empty names are retained but are not sent by Relay.");
    return { url, params };
  }

  function body(value: unknown, headers: KV[]): RequestBody {
    if (value == null) return { mode: "none", raw: "" };
    const b = object(value, "Request body");
    if (b.disabled === true) return { mode: "none", raw: "" };
    if (b.mode === "raw") {
      const options = b.options && typeof b.options === "object" ? b.options as Obj : {};
      const rawOptions = options.raw && typeof options.raw === "object" ? options.raw as Obj : {};
      const language = rawOptions.language;
      const hasContentType = headers.some((h) => h.enabled && h.key.toLowerCase() === "content-type");
      if (!hasContentType && typeof language === "string" && language !== "json") {
        const contentTypes: Record<string, string> = { xml: "application/xml", html: "text/html", javascript: "application/javascript", text: "text/plain" };
        if (contentTypes[language]) headers.push({ key: "Content-Type", value: contentTypes[language], enabled: true });
      }
      const json = language === "json" || headers.some((h) => h.enabled && h.key.toLowerCase() === "content-type" && /json/i.test(h.value));
      return { mode: json ? "json" : "text", raw: text(b.raw, "Raw body") };
    }
    if (b.mode === "urlencoded") return { mode: "form-urlencoded", raw: "", form: rows(b.urlencoded, "Form fields") };
    if (b.mode != null) warn(`Request body type “${text(b.mode, "Body mode")}” is not supported; those bodies will be omitted.`);
    return { mode: "none", raw: "" };
  }

  function walk(entries: unknown[], collection: ImportCollection, parent: string | null, inherited: AuthConfig, depth: number, path: string[] = []) {
    if (depth > 30) throw new Error("Folders can be nested at most 30 levels deep.");
    entries.forEach((entry, sort_order) => {
      if (++itemCount > MAX_IMPORT_ITEMS) throw new Error("Import at most 2,000 folders and requests at a time.");
      const node = object(entry, "Collection item");
      const itemName = name(node.name, "Folder or request name");
      if (node.event != null) warn("Pre-request scripts and tests are not imported or executed.");
      if (node.variable != null) warn("Folder and request variables are not imported. Move their values into an environment.");
      const id = crypto.randomUUID();
      if (node.item != null) {
        if (node.request != null) throw new Error(`“${itemName}” cannot be both a folder and a request.`);
        collection.items.push({ id, parent_id: parent, kind: "folder", name: itemName, sort_order, method: "GET", url: "", params: [], headers: [], body: { mode: "none", raw: "" }, auth: { type: "none" } });
        walk(list(node.item, "Folder items"), collection, id, auth(node.auth, inherited), depth + 1, [...path, itemName]);
        return;
      }
      const r = typeof node.request === "string" ? { url: node.request } : object(node.request, `Request “${itemName}”`);
      const method = text(r.method, "HTTP method", "GET").toUpperCase();
      if (!/^[!#$%&'*+.^_`|~\w-]+$/.test(method)) throw new Error(`“${itemName}” has an invalid HTTP method.`);
      const headers = typeof r.header === "string" ? r.header.split(/\r?\n/).filter(Boolean).map((line) => {
        const colon = line.indexOf(":");
        if (colon < 1) throw new Error(`“${itemName}” has an invalid header.`);
        return { key: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim(), enabled: true };
      }) : rows(r.header, "Headers");
      const requestBody = body(r.body, headers);
      const parsedUrl = requestUrl(r.url);
      if (!parsedUrl.url.trim()) warn(`“${[collection.name, ...path, itemName].join(" / ")}” has no URL. It will be imported as an unfinished request; add a URL before sending.`);
      if (node.response != null && list(node.response, "Saved responses").length) warn("Saved example responses are not imported.");
      if (r.protocolProfileBehavior != null || node.protocolProfileBehavior != null) warn("Postman protocol settings are not imported.");
      collection.items.push({ id, parent_id: parent, kind: "request", name: itemName, sort_order, method, ...parsedUrl, headers, body: requestBody, auth: auth(r.auth, inherited) });
    });
  }

  for (const source of sources) {
    try {
      let parsed: unknown;
      try { parsed = JSON.parse(source.text.replace(/^\uFEFF/, "")); } catch { throw new Error("Invalid JSON. Check for missing commas, quotes, or brackets."); }
      const root = object(parsed, "JSON document");
      if (root.info != null && root.item != null) {
        const info = object(root.info, "Collection info");
        if (typeof info.schema !== "string" || !/\/v2\.[01]\.\d+\//.test(info.schema))
          throw new Error("Export the collection in Postman Collection v2.0 or v2.1 format.");
        const collection: ImportCollection = { id: crypto.randomUUID(), name: name(info.name, "Collection name"), description: description(info.description), items: [] };
        if (root.event != null) warn("Pre-request scripts and tests are not imported or executed.");
        walk(list(root.item, "Collection items"), collection, null, auth(root.auth, { type: "none" }), 0);
        plan.collections.push(collection);
        if (root.variable != null) {
          const vars = variables(root.variable);
          if (vars.length) {
            plan.environments.push({ id: crypto.randomUUID(), name: `${collection.name} variables`, variables: vars });
            warn("Collection variables become a separate environment. Select that environment to use their values, or copy them into another environment.");
          }
        }
      } else if (root.values != null && root.name != null && (root._postman_variable_scope == null || root._postman_variable_scope === "environment")) {
        plan.environments.push({ id: crypto.randomUUID(), name: name(root.name, "Environment name"), variables: variables(root.values) });
      } else throw new Error("Expected a Postman collection (v2.0/v2.1) or environment export.");
    } catch (error) {
      throw new Error(`${source.name}: ${error instanceof Error ? error.message : "Could not read this file."}`);
    }
  }
  plan.warnings = [...warnings];
  return plan;
}

/** Only the sanitized payload is passed to Supabase. Secret values stay local. */
export function prepareImport(plan: ImportPlan) {
  const secrets = plan.environments.map((env) => ({
    envId: env.id,
    values: Object.fromEntries(env.variables.filter((v) => v.secret).map((v) => [v.key, v.value])),
  })).filter((entry) => Object.keys(entry.values).length > 0);
  const payload = {
    collections: plan.collections,
    environments: plan.environments.map((env) => ({ ...env, variables: env.variables.map((v) => ({ ...v, value: v.secret ? "" : v.value })) })),
  };
  return { payload, secrets };
}
