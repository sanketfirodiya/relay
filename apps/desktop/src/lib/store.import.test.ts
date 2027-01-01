import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePostman, type ImportPlan } from "./postman";
import { localSecrets } from "./local";
import { useStore } from "./store";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { rpc } }));

const memory = new Map<string, string>();
const storage = {
  getItem: vi.fn((key: string) => memory.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => { memory.set(key, value); }),
  removeItem: vi.fn((key: string) => { memory.delete(key); }),
};
const environment = (): ImportPlan => parsePostman([{ name: "environment.json", text: JSON.stringify({
  name: "Imported env", values: [{ key: "token", value: "private-token", type: "secret" }],
}) }]);

beforeEach(() => {
  vi.stubGlobal("localStorage", storage);
  memory.clear();
  vi.clearAllMocks();
  rpc.mockReset();
  useStore.setState({ ...useStore.getInitialState(), workspaceId: "workspace-1", role: "editor" }, true);
});

describe("import persistence", () => {
  it("stages secrets locally and sends only sanitized values to the RPC", async () => {
    const plan = environment();
    const env = plan.environments[0];
    rpc.mockImplementation(async (_name, args) => {
      expect(localSecrets.get(env.id).token).toBe("private-token");
      expect(JSON.stringify(args)).not.toContain("private-token");
      return { data: { collections: [], items: [], environments: args.payload.environments }, error: null };
    });
    await useStore.getState().importPostman(plan, true);
    expect(rpc).toHaveBeenCalledWith("import_postman", expect.objectContaining({ target_workspace: "workspace-1" }));
    expect(useStore.getState().envId).toBe(env.id);
    expect(useStore.getState().environments[0].variables[0].value).toBe("");
    expect(localSecrets.get(env.id).token).toBe("private-token");
  });

  it("does not import when local secret storage fails", async () => {
    storage.setItem.mockImplementationOnce(() => { throw new Error("quota"); });
    await expect(useStore.getState().importPostman(environment(), false)).rejects.toThrow("Could not save secret values");
    expect(rpc).not.toHaveBeenCalled();
    expect(memory.size).toBe(0);
  });

  it("cleans up staged secrets on a database failure", async () => {
    const plan = environment();
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Permission denied" } });
    await expect(useStore.getState().importPostman(plan, false)).rejects.toThrow("Permission denied");
    expect(localSecrets.get(plan.environments[0].id)).toEqual({});
    expect(useStore.getState().environments).toEqual([]);
  });

  it("rejects viewers before any writes", async () => {
    useStore.setState({ role: "viewer" });
    await expect(useStore.getState().importPostman(environment(), false)).rejects.toThrow("Only workspace editors");
    expect(rpc).not.toHaveBeenCalled();
    expect(memory.size).toBe(0);
  });

  it("keeps local secrets when a network failure leaves the server result uncertain", async () => {
    const plan = environment();
    rpc.mockResolvedValue({ data: null, error: { code: "", message: "TypeError: Failed to fetch" } });
    await expect(useStore.getState().importPostman(plan, false)).rejects.toThrow("Reload Relay before trying again");
    expect(localSecrets.get(plan.environments[0].id).token).toBe("private-token");
  });

  it("preserves existing unsaved request drafts", async () => {
    const plan = parsePostman([{ name: "api.json", text: JSON.stringify({
      info: { name: "API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
      item: [{ name: "Get", request: "https://example.test" }],
    }) }]);
    const drafts = { existing: { fields: plan.collections[0].items[0], baseVersion: 1, dirty: true } };
    useStore.setState({ drafts });
    rpc.mockResolvedValue({ data: { collections: plan.collections.map(({ items: _items, ...c }) => c), items: plan.collections[0].items, environments: [] }, error: null });
    await useStore.getState().importPostman(plan, false);
    expect(useStore.getState().drafts).toBe(drafts);
    expect(useStore.getState().items[plan.collections[0].items[0].id].name).toBe("Get");
  });
});
