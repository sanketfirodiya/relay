import { beforeEach, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { useStore } from "./store";

const { sendHttp, clearAllCookieJars, addHistory } = vi.hoisted(() => ({ sendHttp: vi.fn(), clearAllCookieJars: vi.fn(), addHistory: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("./http", () => ({ sendHttp, clearAllCookieJars }));
vi.mock("./local", () => ({ history: { add: addHistory }, localSecrets: { get: () => ({}) }, prefs: { get: (_key: string, fallback: unknown) => fallback } }));

beforeEach(() => {
  vi.clearAllMocks();
  sendHttp.mockResolvedValue({ status: 200, body: "ok", elapsed_ms: 1 });
  clearAllCookieJars.mockResolvedValue(undefined);
  useStore.setState({ ...useStore.getInitialState(),
    session: { user: { id: "user-1" } } as Session,
    workspaceId: "workspace-1", envId: "staging",
    drafts: { req: { baseVersion: 1, dirty: false, fields: { name: "Test", method: "GET", url: "https://example.test", params: [], headers: [], body: { mode: "none", raw: "" }, auth: { type: "none" } } } },
  }, true);
});

it("captures the selected user, workspace and environment for each send", async () => {
  await useStore.getState().send("req");
  expect(sendHttp).toHaveBeenLastCalledWith(expect.objectContaining({ cookie_scope: { user_id: "user-1", workspace_id: "workspace-1", environment_id: "staging" } }));
  useStore.setState({ workspaceId: "workspace-2", envId: null });
  await useStore.getState().send("req");
  expect(sendHttp).toHaveBeenLastCalledWith(expect.objectContaining({ cookie_scope: { user_id: "user-1", workspace_id: "workspace-2", environment_id: null } }));
});

it("clears native jars on sign-out", async () => {
  await useStore.getState().setSession(null);
  expect(clearAllCookieJars).toHaveBeenCalledOnce();
  expect(useStore.getState().workspaceId).toBeNull();
});
