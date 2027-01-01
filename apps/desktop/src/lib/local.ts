// Per-user, per-machine storage: secret variable values and request history.
// Nothing here is synced to the server.
import type { HistoryEntry } from "./types";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable — non-fatal */
  }
}

export const localSecrets = {
  get(envId: string): Record<string, string> {
    return read(`relay.secrets.${envId}`, {});
  },
  set(envId: string, key: string, value: string) {
    const all = localSecrets.get(envId);
    if (value) all[key] = value;
    else delete all[key];
    write(`relay.secrets.${envId}`, all);
  },
  /** Import must fail visibly if local secret storage is unavailable. */
  setAll(envId: string, values: Record<string, string>) {
    localStorage.setItem(`relay.secrets.${envId}`, JSON.stringify(values));
  },
  remove(envId: string) {
    localStorage.removeItem(`relay.secrets.${envId}`);
  },
};

const HISTORY_KEY = "relay.history";
const HISTORY_MAX = 200;

export const history = {
  list(workspaceId: string): HistoryEntry[] {
    return read<HistoryEntry[]>(HISTORY_KEY, []).filter((h) => h.workspace_id === workspaceId);
  },
  add(entry: Omit<HistoryEntry, "id" | "at">) {
    const all = read<HistoryEntry[]>(HISTORY_KEY, []);
    all.unshift({ ...entry, id: crypto.randomUUID(), at: new Date().toISOString() });
    write(HISTORY_KEY, all.slice(0, HISTORY_MAX));
  },
  clear(workspaceId: string) {
    write(HISTORY_KEY, read<HistoryEntry[]>(HISTORY_KEY, []).filter((h) => h.workspace_id !== workspaceId));
  },
};

export const prefs = {
  get: <T,>(key: string, fallback: T) => read(`relay.pref.${key}`, fallback),
  set: (key: string, value: unknown) => write(`relay.pref.${key}`, value),
};
