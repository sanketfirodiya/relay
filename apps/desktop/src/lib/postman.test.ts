import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ITEMS, parsePostman, prepareImport } from "./postman";
import { buildHttpRequest } from "./vars";

const collection = (extra: Record<string, unknown> = {}) => ({
  info: { name: "Example API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json", description: { content: "Example description" } },
  item: [],
  ...extra,
});
const parse = (value: unknown) => parsePostman([{ name: "example.json", text: JSON.stringify(value) }]);

describe("Postman import", () => {
  it("preserves nested folders, ordering, and inherited auth with explicit overrides", () => {
    const plan = parse(collection({
      auth: { type: "bearer", bearer: [{ key: "token", value: "{{token}}" }] },
      item: [{ name: "Users", item: [
        { name: "List users", request: { method: "GET", url: "{{host}}/users" } },
        { name: "Public user", request: { url: "https://example.test/public", auth: { type: "noauth" } } },
        { name: "Admin", auth: { type: "basic", basic: [{ key: "username", value: "admin" }, { key: "password", value: "{{password}}" }] }, item: [
          { name: "Create user", request: { method: "POST", url: "{{host}}/users", auth: null } },
        ] },
      ] }],
    }));
    const [folder, inherited, publicRequest, nestedFolder, basic] = plan.collections[0].items;
    expect(plan.collections[0].description).toBe("Example description");
    expect(folder.kind).toBe("folder");
    expect(inherited.parent_id).toBe(folder.id);
    expect(inherited.auth).toEqual({ type: "bearer", token: "{{token}}" });
    expect(publicRequest.auth).toEqual({ type: "none" });
    expect(publicRequest.sort_order).toBe(1);
    expect(basic.parent_id).toBe(nestedFolder.id);
    expect(basic.auth).toEqual({ type: "basic", username: "admin", password: "{{password}}" });
  });

  it("does not duplicate raw query params or send disabled structured params", () => {
    const plan = parse(collection({ item: [{ name: "Query", request: {
      url: { raw: "{{host}}/users/:id?page=1&off=x#details", variable: [{ key: "id", value: "{{userId}}" }], query: [
        { key: "page", value: "2" }, { key: "off", value: "x", disabled: true }, { key: "tag", value: "a b" }, { key: "tag", value: "c" },
      ] },
    } }] }));
    const request = plan.collections[0].items[0];
    expect(request.url).toBe("{{host}}/users/{{userId}}");
    expect(request.params).toHaveLength(4);
    expect(buildHttpRequest(request, { host: "https://example.test", userId: "42" }).url).toBe("https://example.test/users/42?page=2&tag=a%20b&tag=c");
  });

  it("handles string requests and URL objects without a raw field", () => {
    const plan = parse(collection({ item: [
      { name: "String URL", request: "https://example.test/path?q=a%2Bb&tag=x&tag=y" },
      { name: "Parts", request: { url: { protocol: "https", host: ["api", "example", "test"], port: "8443", path: ["v1", "users"], query: [{ key: "active", value: true }] } } },
    ] }));
    expect(plan.collections[0].items[0].params[0].value).toBe("a+b");
    expect(plan.collections[0].items[1].url).toBe("https://api.example.test:8443/v1/users");
    expect(plan.collections[0].items[1].params[0].value).toBe("true");
  });

  it("imports JSON, raw XML, headers and form-urlencoded bodies", () => {
    const plan = parse(collection({ item: [
      { name: "JSON", request: { method: "POST", url: "{{host}}", header: [{ key: "X-Off", value: "no", disabled: true }], body: { mode: "raw", raw: '{"x":1}', options: { raw: { language: "json" } } } } },
      { name: "XML", request: { method: "PUT", url: "{{host}}", header: "X-Trace: abc:123", body: { mode: "raw", raw: "<a/>", options: { raw: { language: "xml" } } } } },
      { name: "Form", request: { method: "POST", url: "{{host}}", body: { mode: "urlencoded", urlencoded: [{ key: "q", value: "a b" }, { key: "off", value: "x", disabled: true }] } } },
    ] }));
    const [json, xml, form] = plan.collections[0].items;
    expect(json.body.mode).toBe("json");
    expect(json.headers[0].enabled).toBe(false);
    expect(xml.headers).toContainEqual({ key: "Content-Type", value: "application/xml", enabled: true });
    expect(xml.headers[0].value).toBe("abc:123");
    expect(buildHttpRequest(form, { host: "https://example.test" }).body).toBe("q=a%20b");
  });

  it("supports v2.0 auth attributes and query API keys", () => {
    const c = collection({ auth: { type: "apikey", apikey: { key: "api_key", value: "{{key}}", in: "query" } }, item: [{ name: "Get", request: "{{host}}/get" }] });
    c.info.schema = "https://schema.getpostman.com/json/collection/v2.0.0/collection.json";
    expect(parse(c).collections[0].items[0].auth).toEqual({ type: "apikey", key: "api_key", value: "{{key}}", in: "query" });
  });

  it("keeps secret values out of every server-bound environment", () => {
    const plan = parse({ name: "Staging", _postman_variable_scope: "environment", values: [
      { key: "host", value: "https://staging.test", enabled: true },
      { key: "token", value: "sensitive-token", type: "secret" },
      { key: "password", value: "sensitive-password", secret: true, enabled: false },
      { key: "count", value: 0 },
    ] });
    const { payload, secrets } = prepareImport(plan);
    expect(JSON.stringify(payload)).not.toContain("sensitive-");
    expect(payload.environments[0].variables[1]).toEqual({ key: "token", value: "", secret: true, enabled: true });
    expect(payload.environments[0].variables[2].enabled).toBe(false);
    expect(secrets[0]).toEqual({ envId: plan.environments[0].id, values: { token: "sensitive-token", password: "sensitive-password" } });
    expect(plan.environments[0].variables[1].value).toBe("sensitive-token");
    expect(payload.environments[0].variables[3].value).toBe("0");
  });

  it("supports marking any variable as local during preview", () => {
    const plan = parse({ name: "Prod", values: [{ key: "apiKey", value: "private" }] });
    plan.environments[0].variables[0].secret = true;
    const { payload, secrets } = prepareImport(plan);
    expect(payload.environments[0].variables[0].value).toBe("");
    expect(secrets[0].values.apiKey).toBe("private");
  });

  it("imports multiple files and collection variables as a named environment", () => {
    const plan = parsePostman([
      { name: "api.json", text: "\uFEFF" + JSON.stringify(collection({ variable: [{ key: "baseUrl", value: "https://example.test" }] })) },
      { name: "env.json", text: JSON.stringify({ name: "Development", values: [] }) },
    ]);
    expect(plan.environments.map((e) => e.name)).toEqual(["Example API variables", "Development"]);
    expect(plan.warnings.join(" ")).toContain("Collection variables");
    const next = parse(collection());
    expect(next.collections[0].id).not.toBe(plan.collections[0].id);
  });

  it("reports scripts, unsupported auth, bodies, and saved responses in the preview", () => {
    const plan = parse(collection({ event: [{ script: { exec: ["throw new Error('never execute')"] } }], auth: { type: "oauth2" }, item: [
      { name: "Multipart", response: [{ name: "Saved response" }], request: { method: "POST", url: "{{host}}", body: { mode: "formdata", formdata: [{ key: "file", type: "file", src: "private.txt" }] } } },
    ] }));
    expect(plan.warnings.join(" ")).toContain("scripts");
    expect(plan.warnings.join(" ")).toContain("oauth2");
    expect(plan.warnings.join(" ")).toContain("formdata");
    expect(plan.warnings.join(" ")).toContain("example responses");
    expect(plan.collections[0].items[0].body.mode).toBe("none");
  });

  it("rejects malformed and unrelated JSON with useful source names", () => {
    expect(() => parsePostman([{ name: "broken.json", text: "{" }])).toThrow("broken.json: Invalid JSON");
    expect(() => parse({ random: [] })).toThrow("Expected a Postman");
    expect(() => parse(collection({ info: { name: "Legacy", schema: "https://example.test/v1.0.0/collection.json" } }))).toThrow("v2.0 or v2.1");
    expect(() => parse({ name: "Env", values: [{ key: "a" }, { key: "a" }] })).toThrow("Duplicate variable");
    expect(() => parse(collection({ item: [{ name: "Invalid", request: { method: "GET\r\nInjected: yes", url: "https://example.test" } }] }))).toThrow("invalid HTTP method");
  });

  it("preserves unfinished Postman requests and warns with their folder paths", () => {
    const plan = parse(collection({ item: [{ name: "Payments", item: [
      { name: "Missing URL", request: { method: "POST", header: [] } },
      { name: "Empty string", request: { url: "   " } },
      { name: "Empty object", request: { url: {} } },
      { name: "Empty raw", request: { url: { raw: "", query: [{ key: "limit", value: "10" }] } } },
      { name: "Complete", request: "https://example.test/payments" },
    ] }] }));
    const requests = plan.collections[0].items.filter((item) => item.kind === "request");
    expect(requests).toHaveLength(5);
    expect(requests.slice(0, 4).map((item) => item.url)).toEqual(["", "", "", ""]);
    expect(requests[0].method).toBe("POST");
    expect(requests[3].params[0].value).toBe("10");
    expect(plan.warnings).toHaveLength(4);
    expect(plan.warnings[0]).toContain("Example API / Payments / Missing URL");
    expect(requests[4].url).toBe("https://example.test/payments");
  });

  it("bounds batch size and folder depth", () => {
    expect(() => parsePostman(Array.from({ length: 21 }, () => ({ name: "a.json", text: "{}" })))).toThrow("20 files");
    expect(() => parse(collection({ item: Array.from({ length: MAX_IMPORT_ITEMS + 1 }, (_, i) => ({ name: `Request ${i}`, request: "https://example.test" })) }))).toThrow("2,000");
    let node: Record<string, unknown> = { name: "Leaf", request: "https://example.test" };
    for (let i = 0; i < 32; i++) node = { name: "Folder", item: [node] };
    expect(() => parse(collection({ item: [node] }))).toThrow("30 levels");
  });
});
