import { create } from "zustand";
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { history, localSecrets, prefs } from "./local";
import { clearAllCookieJars, sendHttp } from "./http";
import { buildHttpRequest, resolveVariables } from "./vars";
import { prepareImport, type ImportPlan } from "./postman";
import {
  REQUEST_FIELDS,
  type Collection,
  type Comment,
  type Environment,
  type HttpResponse,
  type Item,
  type Member,
  type Profile,
  type RequestFields,
  type Role,
  type Workspace,
} from "./types";

export interface Draft {
  fields: RequestFields;
  /** Server version this draft was based on — used for optimistic concurrency on save. */
  baseVersion: number;
  dirty: boolean;
  /** Set when a teammate saved this request while we had unsaved edits. */
  remoteChange?: { version: number; by: string | null };
}

export interface PresenceUser {
  user_id: string;
  email: string;
  item_id: string | null;
}

interface ResponseState {
  loading: boolean;
  res?: HttpResponse;
  error?: string;
}

interface State {
  session: Session | null;
  me: Profile | null;
  workspaces: Workspace[];
  workspaceId: string | null;
  role: Role | null;
  members: Member[];
  collections: Collection[];
  items: Record<string, Item>;
  environments: Environment[];
  envId: string | null;
  openTabs: string[];
  activeItemId: string | null;
  drafts: Record<string, Draft>;
  responses: Record<string, ResponseState>;
  comments: Record<string, Comment[]>;
  presence: PresenceUser[];
  conflict: { itemId: string; server: Item } | null;
  toast: string | null;
  historyTick: number;

  // auth / workspaces
  setSession(session: Session | null): Promise<void>;
  loadWorkspaces(): Promise<void>;
  createWorkspace(name: string): Promise<void>;
  selectWorkspace(id: string): Promise<void>;
  refreshMembers(): Promise<void>;

  // collections & items
  importPostman(plan: ImportPlan, activateEnvironment: boolean): Promise<void>;
  createCollection(name: string): Promise<Collection>;
  renameCollection(id: string, name: string): Promise<void>;
  deleteCollection(id: string): Promise<void>;
  createItem(collectionId: string, kind: Item["kind"], parentId?: string | null): Promise<void>;
  renameItem(id: string, name: string): Promise<void>;
  deleteItem(id: string): Promise<void>;

  // editing
  openItem(id: string): void;
  closeTab(id: string): void;
  editDraft(id: string, patch: Partial<RequestFields>): void;
  saveItem(id: string, opts?: { force?: boolean }): Promise<void>;
  discardDraft(id: string): void;
  resolveConflict(choice: "mine" | "theirs"): Promise<void>;
  restoreRevision(id: string, fields: RequestFields): void;

  // environments
  setEnv(id: string | null): void;
  saveEnvironment(env: Environment): Promise<boolean>;
  createEnvironment(name: string): Promise<void>;
  deleteEnvironment(id: string): Promise<void>;

  // comments
  loadComments(itemId: string): Promise<void>;
  addComment(itemId: string, body: string): Promise<void>;
  deleteComment(id: string, itemId: string): Promise<void>;

  // send
  send(itemId: string): Promise<void>;
  flash(msg: string): void;
}

let channel: RealtimeChannel | null = null;

const pickFields = (item: Item): RequestFields =>
  Object.fromEntries(REQUEST_FIELDS.map((k) => [k, structuredClone(item[k])])) as unknown as RequestFields;

const draftFrom = (item: Item): Draft => ({ fields: pickFields(item), baseVersion: item.version, dirty: false });

export const useStore = create<State>((set, get) => {
  const fail = (e: { message: string } | null) => {
    if (e) {
      get().flash(e.message);
      throw new Error(e.message);
    }
  };

  /** Apply a server row for an item, reconciling with any local draft. */
  const applyRemoteItem = (item: Item) => {
    set((s) => {
      const drafts = { ...s.drafts };
      const d = drafts[item.id];
      if (d) {
        if (!d.dirty) drafts[item.id] = draftFrom(item);
        else if (item.version > d.baseVersion && item.updated_by !== s.me?.id)
          drafts[item.id] = { ...d, remoteChange: { version: item.version, by: item.updated_by } };
      }
      return { items: { ...s.items, [item.id]: item }, drafts };
    });
  };

  const removeItemLocal = (id: string) =>
    set((s) => {
      const items = { ...s.items };
      // cascade: remove descendants
      const doomed = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const it of Object.values(items))
          if (it.parent_id && doomed.has(it.parent_id) && !doomed.has(it.id)) {
            doomed.add(it.id);
            grew = true;
          }
      }
      doomed.forEach((d) => delete items[d]);
      const openTabs = s.openTabs.filter((t) => !doomed.has(t));
      return {
        items,
        openTabs,
        activeItemId: s.activeItemId && doomed.has(s.activeItemId) ? openTabs[0] ?? null : s.activeItemId,
      };
    });

  const subscribe = (wsId: string) => {
    if (channel) supabase.removeChannel(channel);
    const filter = `workspace_id=eq.${wsId}`;
    const me = get().me!;
    channel = supabase
      .channel(`ws:${wsId}`, { config: { presence: { key: me.id } } })
      .on("postgres_changes", { event: "*", schema: "public", table: "items", filter }, (p) => {
        if (p.eventType === "DELETE") removeItemLocal((p.old as Item).id);
        else applyRemoteItem(p.new as Item);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "collections", filter }, (p) => {
        set((s) => {
          if (p.eventType === "DELETE") {
            const id = (p.old as Collection).id;
            return { collections: s.collections.filter((c) => c.id !== id) };
          }
          const c = p.new as Collection;
          const rest = s.collections.filter((x) => x.id !== c.id);
          return { collections: [...rest, c].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)) };
        });
        if (p.eventType === "DELETE") {
          const id = (p.old as Collection).id;
          Object.values(get().items)
            .filter((i) => i.collection_id === id)
            .forEach((i) => removeItemLocal(i.id));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "environments", filter }, (p) => {
        set((s) => {
          if (p.eventType === "DELETE") {
            const id = (p.old as Environment).id;
            return {
              environments: s.environments.filter((e) => e.id !== id),
              envId: s.envId === id ? null : s.envId,
            };
          }
          const e = p.new as Environment;
          return { environments: [...s.environments.filter((x) => x.id !== e.id), e] };
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "comments", filter }, (p) => {
        set((s) => {
          if (p.eventType === "DELETE") {
            const old = p.old as Comment;
            const next = { ...s.comments };
            for (const k of Object.keys(next)) next[k] = next[k].filter((c) => c.id !== old.id);
            return { comments: next };
          }
          const c = p.new as Comment;
          if (!s.comments[c.item_id] || s.comments[c.item_id].some((x) => x.id === c.id)) return {};
          return { comments: { ...s.comments, [c.item_id]: [...s.comments[c.item_id], c] } };
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "workspace_members", filter }, () => {
        void get().refreshMembers();
      })
      .on("presence", { event: "sync" }, () => {
        const state = channel!.presenceState<PresenceUser>();
        set({ presence: Object.values(state).map((metas) => metas[0]) });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void channel!.track({ user_id: me.id, email: me.email, item_id: get().activeItemId });
      });
  };

  const trackPresence = () => {
    const me = get().me;
    if (channel && me) void channel.track({ user_id: me.id, email: me.email, item_id: get().activeItemId });
  };

  return {
    session: null,
    me: null,
    workspaces: [],
    workspaceId: null,
    role: null,
    members: [],
    collections: [],
    items: {},
    environments: [],
    envId: null,
    openTabs: [],
    activeItemId: null,
    drafts: {},
    responses: {},
    comments: {},
    presence: [],
    conflict: null,
    toast: null,
    historyTick: 0,

    async setSession(session) {
      set({ session });
      if (!session) {
        try { await clearAllCookieJars(); } catch { get().flash("Could not clear native cookies. Quit Relay to clear them."); }
        if (channel) supabase.removeChannel(channel);
        channel = null;
        set({ me: null, workspaces: [], workspaceId: null, items: {}, collections: [], drafts: {}, openTabs: [] });
        return;
      }
      const { data: me } = await supabase.from("profiles").select("*").eq("id", session.user.id).single();
      set({ me: me ?? { id: session.user.id, email: session.user.email ?? "", display_name: null } });
      const { data: accepted } = await supabase.rpc("accept_pending_invites");
      if (accepted) get().flash(`Joined ${accepted} workspace${accepted > 1 ? "s" : ""} you were invited to`);
      await get().loadWorkspaces();
    },

    async loadWorkspaces() {
      const { data, error } = await supabase.from("workspaces").select("*").order("created_at");
      fail(error);
      const workspaces = (data ?? []) as Workspace[];
      set({ workspaces });
      const last = prefs.get<string | null>("workspace", null);
      const pick = workspaces.find((w) => w.id === last) ?? workspaces[0];
      if (pick) await get().selectWorkspace(pick.id);
    },

    async createWorkspace(name) {
      const { data, error } = await supabase.rpc("create_workspace", { ws_name: name });
      fail(error);
      const ws = data as Workspace;
      set((s) => ({ workspaces: [...s.workspaces, ws] }));
      await get().selectWorkspace(ws.id);
    },

    async selectWorkspace(id) {
      prefs.set("workspace", id);
      set({
        workspaceId: id,
        collections: [],
        items: {},
        environments: [],
        drafts: {},
        openTabs: [],
        activeItemId: null,
        comments: {},
        responses: {},
        presence: [],
      });
      const [cols, items, envs] = await Promise.all([
        supabase.from("collections").select("*").eq("workspace_id", id).order("sort_order").order("name"),
        supabase.from("items").select("*").eq("workspace_id", id),
        supabase.from("environments").select("*").eq("workspace_id", id).order("name"),
        get().refreshMembers(),
      ]);
      fail(cols.error ?? items.error ?? envs.error);
      const environments = (envs.data ?? []) as Environment[];
      const savedEnv = prefs.get<string | null>(`env.${id}`, null);
      set({
        collections: (cols.data ?? []) as Collection[],
        items: Object.fromEntries(((items.data ?? []) as Item[]).map((i) => [i.id, i])),
        environments,
        envId: environments.find((e) => e.id === savedEnv)?.id ?? environments[0]?.id ?? null,
      });
      subscribe(id);
    },

    async refreshMembers() {
      const id = get().workspaceId;
      if (!id) return;
      const { data, error } = await supabase
        .from("workspace_members")
        .select("*, profile:profiles(*)")
        .eq("workspace_id", id)
        .order("joined_at");
      fail(error);
      const members = (data ?? []) as Member[];
      set({ members, role: members.find((m) => m.user_id === get().me?.id)?.role ?? null });
    },

    async importPostman(plan, activateEnvironment) {
      const workspaceId = get().workspaceId;
      if (!workspaceId || !get().role || !["editor", "admin", "owner"].includes(get().role!))
        throw new Error("Only workspace editors can import collections and environments.");
      const { payload, secrets } = prepareImport(plan);
      const staged: string[] = [];
      let retainSecrets = false;
      try {
        for (const entry of secrets) {
          if (Object.keys(localSecrets.get(entry.envId)).length) throw new Error("This import has already been saved. Choose the files again to import another copy.");
          staged.push(entry.envId);
          try { localSecrets.setAll(entry.envId, entry.values); }
          catch { throw new Error("Could not save secret values on this computer. Free local storage and try again; nothing was imported."); }
        }
        const uncertainResult = "Could not confirm the import result. Reload Relay before trying again. Any local secret values have been kept.";
        let response;
        try { response = await supabase.rpc("import_postman", { target_workspace: workspaceId, payload }); }
        catch {
          retainSecrets = true;
          throw new Error(uncertainResult);
        }
        const { data, error } = response;
        if (error) {
          if (!error.code) {
            retainSecrets = true;
            throw new Error(uncertainResult);
          }
          if (error.code === "PGRST202") throw new Error("The import database migration is missing. Apply the latest Supabase migrations and try again.");
          throw new Error(error.message);
        }
        retainSecrets = true;
        const imported = data as { collections: Collection[]; items: Item[]; environments: Environment[] };
        if (get().workspaceId === workspaceId) {
          set((s) => ({
            collections: [...s.collections.filter((c) => !imported.collections.some((x) => x.id === c.id)), ...imported.collections].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
            environments: [...s.environments.filter((e) => !imported.environments.some((x) => x.id === e.id)), ...imported.environments].sort((a, b) => a.name.localeCompare(b.name)),
            items: { ...s.items, ...Object.fromEntries(imported.items.map((item) => [item.id, item])) },
          }));
          if (activateEnvironment && plan.environments[0]) get().setEnv(plan.environments[0].id);
        }
      } catch (error) {
        for (const envId of retainSecrets ? [] : staged) {
          try { localSecrets.remove(envId); } catch { /* A failed import must not hide the original error. */ }
        }
        throw error;
      }
    },

    async createCollection(name) {
      const workspaceId = get().workspaceId;
      const { data, error } = await supabase
        .from("collections")
        .insert({ workspace_id: workspaceId, name, sort_order: get().collections.length })
        .select().single();
      fail(error);
      const collection = data as Collection;
      if (get().workspaceId === workspaceId) set((s) => ({ collections: [...s.collections.filter((c) => c.id !== collection.id), collection] }));
      return collection;
    },

    async renameCollection(id, name) {
      fail((await supabase.from("collections").update({ name }).eq("id", id)).error);
    },

    async deleteCollection(id) {
      fail((await supabase.from("collections").delete().eq("id", id)).error);
    },

    async createItem(collectionId, kind, parentId = null) {
      const siblings = Object.values(get().items).filter(
        (i) => i.collection_id === collectionId && i.parent_id === parentId,
      );
      const { data, error } = await supabase
        .from("items")
        .insert({
          workspace_id: get().workspaceId,
          collection_id: collectionId,
          parent_id: parentId,
          kind,
          name: kind === "folder" ? "New folder" : "New request",
          sort_order: siblings.length,
        })
        .select()
        .single();
      fail(error);
      applyRemoteItem(data as Item);
      if (kind === "request") get().openItem((data as Item).id);
    },

    async renameItem(id, name) {
      const draft = get().drafts[id];
      if (draft) get().editDraft(id, { name });
      fail((await supabase.from("items").update({ name }).eq("id", id)).error);
    },

    async deleteItem(id) {
      fail((await supabase.from("items").delete().eq("id", id)).error);
      removeItemLocal(id);
    },

    openItem(id) {
      const item = get().items[id];
      if (!item || item.kind !== "request") return;
      set((s) => ({
        openTabs: s.openTabs.includes(id) ? s.openTabs : [...s.openTabs, id],
        activeItemId: id,
        drafts: s.drafts[id] ? s.drafts : { ...s.drafts, [id]: draftFrom(item) },
      }));
      trackPresence();
    },

    closeTab(id) {
      set((s) => {
        const openTabs = s.openTabs.filter((t) => t !== id);
        const drafts = { ...s.drafts };
        if (!drafts[id]?.dirty) delete drafts[id];
        const idx = s.openTabs.indexOf(id);
        return {
          openTabs,
          drafts,
          activeItemId: s.activeItemId === id ? openTabs[Math.max(0, idx - 1)] ?? null : s.activeItemId,
        };
      });
      trackPresence();
    },

    editDraft(id, patch) {
      set((s) => {
        const d = s.drafts[id];
        if (!d) return {};
        return { drafts: { ...s.drafts, [id]: { ...d, fields: { ...d.fields, ...patch }, dirty: true } } };
      });
    },

    async saveItem(id, opts = {}) {
      const d = get().drafts[id];
      if (!d) return;
      let q = supabase.from("items").update(d.fields).eq("id", id);
      if (!opts.force) q = q.eq("version", d.baseVersion);
      const { data, error } = await q.select().maybeSingle();
      fail(error);
      if (!data) {
        // Someone saved since we loaded: surface a conflict instead of clobbering.
        const { data: server } = await supabase.from("items").select("*").eq("id", id).maybeSingle();
        if (!server) return get().flash("This request was deleted by a teammate.");
        set({ conflict: { itemId: id, server: server as Item } });
        return;
      }
      const item = data as Item;
      set((s) => ({ items: { ...s.items, [id]: item }, drafts: { ...s.drafts, [id]: draftFrom(item) } }));
    },

    discardDraft(id) {
      const item = get().items[id];
      if (item) set((s) => ({ drafts: { ...s.drafts, [id]: draftFrom(item) } }));
    },

    async resolveConflict(choice) {
      const c = get().conflict;
      if (!c) return;
      set({ conflict: null });
      if (choice === "theirs") {
        set((s) => ({ items: { ...s.items, [c.itemId]: c.server }, drafts: { ...s.drafts, [c.itemId]: draftFrom(c.server) } }));
      } else {
        set((s) => ({ drafts: { ...s.drafts, [c.itemId]: { ...s.drafts[c.itemId], baseVersion: c.server.version } } }));
        await get().saveItem(c.itemId);
      }
    },

    restoreRevision(id, fields) {
      get().editDraft(id, structuredClone(fields));
      get().flash("Revision loaded into the editor. Save to make it the latest version.");
    },

    setEnv(id) {
      prefs.set(`env.${get().workspaceId}`, id);
      set({ envId: id });
    },

    async saveEnvironment(env) {
      const { data, error } = await supabase
        .from("environments")
        .update({ name: env.name, variables: env.variables })
        .eq("id", env.id)
        .eq("version", env.version)
        .select()
        .maybeSingle();
      fail(error);
      if (!data) {
        get().flash("A teammate changed this environment. Reopen it to see their changes.");
        return false;
      }
      set((s) => ({ environments: s.environments.map((e) => (e.id === env.id ? (data as Environment) : e)) }));
      return true;
    },

    async createEnvironment(name) {
      const { data, error } = await supabase
        .from("environments")
        .insert({ workspace_id: get().workspaceId, name })
        .select()
        .single();
      fail(error);
      set((s) => ({ environments: [...s.environments.filter((e) => e.id !== data.id), data as Environment] }));
    },

    async deleteEnvironment(id) {
      fail((await supabase.from("environments").delete().eq("id", id)).error);
      set((s) => ({ environments: s.environments.filter((e) => e.id !== id), envId: s.envId === id ? null : s.envId }));
    },

    async loadComments(itemId) {
      const { data, error } = await supabase.from("comments").select("*").eq("item_id", itemId).order("created_at");
      fail(error);
      set((s) => ({ comments: { ...s.comments, [itemId]: (data ?? []) as Comment[] } }));
    },

    async addComment(itemId, body) {
      const { data, error } = await supabase
        .from("comments")
        .insert({ workspace_id: get().workspaceId, item_id: itemId, body, author_id: get().me?.id })
        .select()
        .single();
      fail(error);
      set((s) => {
        const list = s.comments[itemId] ?? [];
        return list.some((c) => c.id === data.id) ? {} : { comments: { ...s.comments, [itemId]: [...list, data as Comment] } };
      });
    },

    async deleteComment(id, itemId) {
      fail((await supabase.from("comments").delete().eq("id", id)).error);
      set((s) => ({ comments: { ...s.comments, [itemId]: (s.comments[itemId] ?? []).filter((c) => c.id !== id) } }));
    },

    async send(itemId) {
      const d = get().drafts[itemId];
      if (!d) return;
      if (!d.fields.url.trim()) return get().flash("Add a request URL before sending.");
      const env = get().environments.find((e) => e.id === get().envId);
      const vars = env ? resolveVariables(env.variables, localSecrets.get(env.id)) : {};
      const req = buildHttpRequest(d.fields, vars);
      const workspaceId = get().workspaceId;
      const userId = get().session?.user.id ?? get().me?.id;
      if (workspaceId && userId) req.cookie_scope = { user_id: userId, workspace_id: workspaceId, environment_id: get().envId };
      set((s) => ({ responses: { ...s.responses, [itemId]: { loading: true } } }));
      try {
        const res = await sendHttp(req);
        set((s) => ({ responses: { ...s.responses, [itemId]: { loading: false, res } } }));
        history.add({ workspace_id: get().workspaceId!, item_id: itemId, method: req.method, url: req.url, status: res.status, elapsed_ms: res.elapsed_ms });
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        set((s) => ({ responses: { ...s.responses, [itemId]: { loading: false, error } } }));
        history.add({ workspace_id: get().workspaceId!, item_id: itemId, method: req.method, url: req.url, status: null, elapsed_ms: null, error });
      }
      set((s) => ({ historyTick: s.historyTick + 1 }));
    },

    flash(msg) {
      set({ toast: msg });
      setTimeout(() => get().toast === msg && set({ toast: null }), 4000);
    },
  };
});

/** Display name for a user id, from workspace members. */
export function useMemberName() {
  const members = useStore((s) => s.members);
  const me = useStore((s) => s.me);
  return (id: string | null | undefined) => {
    if (!id) return "someone";
    if (id === me?.id) return "you";
    const p = members.find((m) => m.user_id === id)?.profile;
    return p?.display_name || p?.email || "a teammate";
  };
}
