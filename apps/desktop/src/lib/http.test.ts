import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllCookieJars, clearCookies, deleteCookie, listCookies, sendHttp } from "./http";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const request = { method: "GET", url: "https://example.test", headers: [] as [string, string][], body: null };
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("HTTP transport", () => {
  it("explains browser network failures and the desktop transport", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(sendHttp(request)).rejects.toThrow("CORS");
    await expect(sendHttp(request)).rejects.toThrow("pnpm dev");
  });

  it("uses the native client in Tauri without browser fetch", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    invoke.mockResolvedValue({ status: 200, body: "ok" });
    expect(await sendHttp(request)).toEqual({ status: 200, body: "ok" });
    expect(invoke).toHaveBeenCalledWith("send_http", { req: request });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns HTTP error responses as responses rather than network failures", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"unauthorized"}', { status: 401, headers: { "Content-Type": "application/json" } })));
    const response = await sendHttp(request);
    expect(response.status).toBe(401);
    expect(response.body).toContain("unauthorized");
    expect(fetch).toHaveBeenCalledWith(request.url, expect.objectContaining({ credentials: "omit" }));
  });

  it("forwards cookie scope to native transport and management commands", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    const scope = { user_id: "u", workspace_id: "w", environment_id: "staging" };
    const cookie = { name: "auth", value: "private", domain: "example.test", path: "/", secure: true, http_only: true, host_only: true, expires: null };
    invoke.mockResolvedValue([]);
    await sendHttp({ ...request, cookie_scope: scope });
    expect(invoke).toHaveBeenLastCalledWith("send_http", { req: { ...request, cookie_scope: scope } });
    await listCookies(scope);
    expect(invoke).toHaveBeenLastCalledWith("list_cookies", { scope });
    await deleteCookie(scope, cookie);
    expect(invoke).toHaveBeenLastCalledWith("delete_cookie", { scope, name: "auth", domain: "example.test", path: "/" });
    await clearCookies(scope);
    expect(invoke).toHaveBeenLastCalledWith("clear_cookies", { scope });
    await clearAllCookieJars();
    expect(invoke).toHaveBeenLastCalledWith("clear_cookie_jars");
  });

  it("does not attempt to access native jars in a browser", async () => {
    vi.stubGlobal("window", {});
    await expect(listCookies({ user_id: "u", workspace_id: "w", environment_id: null })).rejects.toThrow("desktop app");
    await clearAllCookieJars();
    expect(invoke).not.toHaveBeenCalled();
  });
});
