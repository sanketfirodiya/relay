import { describe, expect, it } from "vitest";
import { buildHttpRequest, interpolate, resolveVariables, unresolved } from "./vars";
import type { RequestFields } from "./types";

const base: RequestFields = {
  name: "t",
  method: "POST",
  url: "{{host}}/users",
  params: [
    { key: "page", value: "{{page}}", enabled: true },
    { key: "off", value: "x", enabled: false },
  ],
  headers: [{ key: "X-Team", value: "core", enabled: true }],
  body: { mode: "json", raw: '{"name":"{{name}}"}' },
  auth: { type: "bearer", token: "{{token}}" },
};

describe("vars", () => {
  it("interpolates and leaves unknowns", () => {
    expect(interpolate("{{a}}-{{ b }}-{{c}}", { a: "1", b: "2" })).toBe("1-2-{{c}}");
    expect(unresolved("{{a}} {{c}} {{c}}", { a: "1" })).toEqual(["c"]);
  });

  it("uses local values for secret variables", () => {
    const vars = resolveVariables(
      [
        { key: "host", value: "https://api.dev", secret: false, enabled: true },
        { key: "token", value: "", secret: true, enabled: true },
        { key: "off", value: "x", secret: false, enabled: false },
      ],
      { token: "sk_123" },
    );
    expect(vars).toEqual({ host: "https://api.dev", token: "sk_123" });
  });

  it("builds a full request", () => {
    const r = buildHttpRequest(base, { host: "https://api.dev", page: "2", name: "Ana", token: "t0k" });
    expect(r.url).toBe("https://api.dev/users?page=2");
    expect(r.body).toBe('{"name":"Ana"}');
    expect(r.headers).toContainEqual(["Authorization", "Bearer t0k"]);
    expect(r.headers).toContainEqual(["Content-Type", "application/json"]);
    expect(r.headers).toContainEqual(["X-Team", "core"]);
  });

  it("adds scheme, query api keys, form bodies, and skips GET bodies", () => {
    const r = buildHttpRequest(
      {
        ...base,
        url: "localhost:3000/x?a=1",
        auth: { type: "apikey", key: "api_key", value: "k", in: "query" },
        body: { mode: "form-urlencoded", raw: "", form: [{ key: "q", value: "a b", enabled: true }] },
      },
      { page: "1" },
    );
    expect(r.url).toBe("http://localhost:3000/x?a=1&page=1&api_key=k");
    expect(r.body).toBe("q=a%20b");
    expect(buildHttpRequest({ ...base, method: "GET" }, {}).body).toBeNull();
  });

  it("encodes basic auth with unicode", () => {
    const r = buildHttpRequest({ ...base, auth: { type: "basic", username: "é", password: "p" } }, {});
    expect(r.headers).toContainEqual(["Authorization", "Basic w6k6cA=="]);
  });
});
