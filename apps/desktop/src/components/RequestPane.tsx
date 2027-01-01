import { useEffect, useMemo, useState } from "react";
import { useMemberName, useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { localSecrets } from "../lib/local";
import { resolveVariables, unresolved } from "../lib/vars";
import { atLeast, METHODS, type AuthConfig, type BodyMode, type Revision } from "../lib/types";
import { Avatar, KVEditor, MethodBadge, timeAgo } from "./ui";
import { ResponseView } from "./ResponseView";
import { Icon } from "./Icon";

export function Tabs() {
  const openTabs = useStore((s) => s.openTabs);
  const items = useStore((s) => s.items);
  const drafts = useStore((s) => s.drafts);
  const active = useStore((s) => s.activeItemId);
  const { openItem, closeTab } = useStore.getState();
  if (!openTabs.length) return null;
  return (
    <div className="tabs" role="tablist" aria-label="Open requests">
      {openTabs.map((id) => {
        const d = drafts[id];
        const item = items[id];
        if (!item) return null;
        return (
          <div key={id} className={`tab ${id === active ? "on" : ""}`} role="tab" aria-selected={id === active} tabIndex={id === active ? 0 : -1} onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openItem(id); }
            const ids = openTabs.filter((tabId) => items[tabId]);
            const index = ids.indexOf(id);
            const next = e.key === "ArrowRight" ? (index + 1) % ids.length : e.key === "ArrowLeft" ? (index - 1 + ids.length) % ids.length : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : -1;
            if (next >= 0) { e.preventDefault(); openItem(ids[next]); e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus(); }
          }} onClick={() => openItem(id)} onAuxClick={(e) => e.button === 1 && closeTab(id)}>
            <MethodBadge method={d?.fields.method ?? item.method} />
            <span className="label">{d?.fields.name ?? item.name}</span>
            {d?.dirty && <span className="dot">●</span>}
            <button className="ghost icon-button x" onClick={(e) => (e.stopPropagation(), closeTab(id))} aria-label={`Close ${d?.fields.name ?? item.name}`}><Icon name="x" size={13} /></button>
          </div>
        );
      })}
    </div>
  );
}

export function RequestPane({ itemId }: { itemId: string }) {
  const draft = useStore((s) => s.drafts[itemId]);
  const item = useStore((s) => s.items[itemId]);
  const collection = useStore((s) => s.collections.find((c) => c.id === item?.collection_id));
  const role = useStore((s) => s.role);
  const presence = useStore((s) => s.presence);
  const me = useStore((s) => s.me);
  const env = useStore((s) => s.environments.find((e) => e.id === s.envId));
  const loading = useStore((s) => s.responses[itemId]?.loading);
  const { editDraft, saveItem, send, discardDraft } = useStore.getState();
  const name = useMemberName();
  const [tab, setTab] = useState<"params" | "headers" | "body" | "auth">("params");
  const [side, setSide] = useState<"comments" | "history" | null>(null);
  const canEdit = atLeast(role, "editor");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "s") {
        e.preventDefault();
        if (canEdit) void saveItem(itemId);
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        void send(itemId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [itemId, canEdit, saveItem, send]);

  const missing = useMemo(() => {
    if (!draft) return [];
    const vars = env ? resolveVariables(env.variables, localSecrets.get(env.id)) : {};
    const f = draft.fields;
    const text = [f.url, ...f.params.map((p) => p.value), ...f.headers.map((h) => h.value), f.body.raw, JSON.stringify(f.auth)].join(" ");
    return unresolved(text, Object.fromEntries(Object.entries(vars).filter(([, v]) => v !== "")));
  }, [draft, env]);

  if (!draft || !item) return null;
  const f = draft.fields;
  const others = presence.filter((p) => p.item_id === itemId && p.user_id !== me?.id);
  const count = (rows: { enabled: boolean; key: string }[]) => rows.filter((r) => r.enabled && r.key).length;

  return (
    <div className="request-pane">
      {draft.remoteChange && (
        <div className="banner">
          <span><b>{name(draft.remoteChange.by)}</b> saved a newer version of this request while you were editing.</span>
          <span>
            <button onClick={() => discardDraft(itemId)}>Load their version</button>
            <button className="ghost" onClick={() => useStore.setState((s) => ({ drafts: { ...s.drafts, [itemId]: { ...draft, remoteChange: undefined } } }))}>Keep editing mine</button>
          </span>
        </div>
      )}
      {!canEdit && <div className="banner info">You have view-only access to this workspace. You can still send requests and comment.</div>}

      <div className="request-breadcrumb"><Icon name="collection" size={14} /><span>{collection?.name ?? "Collection"}</span><Icon name="chevron-right" size={12} /><span>Request</span></div>

      <div className="req-head">
        <input className="req-name" aria-label="Request name" value={f.name} readOnly={!canEdit} onChange={(e) => editDraft(itemId, { name: e.target.value })} />
        <div className="presence">
          {others.map((p) => <Avatar key={p.user_id} name={p.email} title={`${p.email} is viewing`} />)}
        </div>
        <span className={`request-save-state ${draft.dirty ? "unsaved" : ""}`}>
          {draft.dirty ? "Unsaved changes" : `Version ${item.version}`}
        </span>
        <span className="muted small request-edited" title={new Date(item.updated_at).toLocaleString()}>{name(item.updated_by)} saved {timeAgo(item.updated_at)}</span>
        <button className={`ghost icon-button ${side === "comments" ? "on" : ""}`} title="Comments" aria-label="Toggle comments" aria-pressed={side === "comments"} onClick={() => setSide(side === "comments" ? null : "comments")}><Icon name="message" /></button>
        <button className={`ghost icon-button ${side === "history" ? "on" : ""}`} title="Change history" aria-label="Toggle change history" aria-pressed={side === "history"} onClick={() => setSide(side === "history" ? null : "history")}><Icon name="clock" /></button>
        {canEdit && <button className="save-button" onClick={() => saveItem(itemId)} disabled={!draft.dirty} title="Save for the team (⌘S)"><Icon name="check" size={14} />Save</button>}
      </div>

      <div className="urlbar">
        <select aria-label="HTTP method" value={f.method} disabled={!canEdit} onChange={(e) => editDraft(itemId, { method: e.target.value })} className={`m-${f.method.toLowerCase()}`}>
          {!METHODS.some((method) => method === f.method) && <option>{f.method}</option>}
          {METHODS.map((m) => <option key={m}>{m}</option>)}
        </select>
        <input
          className="url"
          aria-label="Request URL"
          placeholder="https://api.example.com/v1/users"
          value={f.url}
          readOnly={!canEdit}
          onChange={(e) => editDraft(itemId, { url: e.target.value })}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (!loading) void send(itemId); } }}
        />
        <button className="primary send-button" onClick={() => send(itemId)} disabled={loading || !f.url.trim()} title={f.url.trim() ? "Send (⌘↵)" : "Add a request URL before sending"}><Icon name="send" size={15} />{loading ? "Sending…" : "Send"}<kbd>↵</kbd></button>
      </div>
      {missing.length > 0 && <div className="hint">Unresolved variables: {missing.map((m) => <code key={m}>{`{{${m}}}`}</code>)} {!env && "— no environment selected"}</div>}

      <div className="split">
        <div className="editor-col">
          <div className="subtabs">
            <button className={tab === "params" ? "on" : ""} onClick={() => setTab("params")}>Params {count(f.params) > 0 && <sup>{count(f.params)}</sup>}</button>
            <button className={tab === "headers" ? "on" : ""} onClick={() => setTab("headers")}>Headers {count(f.headers) > 0 && <sup>{count(f.headers)}</sup>}</button>
            <button className={tab === "body" ? "on" : ""} onClick={() => setTab("body")}>Body {f.body.mode !== "none" && <sup>•</sup>}</button>
            <button className={tab === "auth" ? "on" : ""} onClick={() => setTab("auth")}>Authorization {f.auth.type !== "none" && <sup>•</sup>}</button>
          </div>
          <div className="subtab-body">
            {tab === "params" && <KVEditor rows={f.params} readOnly={!canEdit} onChange={(params) => editDraft(itemId, { params })} />}
            {tab === "headers" && <KVEditor rows={f.headers} readOnly={!canEdit} onChange={(headers) => editDraft(itemId, { headers })} keyPlaceholder="Header" />}
            {tab === "body" && <BodyEditor itemId={itemId} readOnly={!canEdit} />}
            {tab === "auth" && <AuthEditor auth={f.auth} readOnly={!canEdit} onChange={(auth) => editDraft(itemId, { auth })} />}
          </div>
          <ResponseView itemId={itemId} />
        </div>
        {side === "comments" && <CommentsPanel itemId={itemId} />}
        {side === "history" && <ChangesPanel itemId={itemId} canEdit={canEdit} />}
      </div>
    </div>
  );
}

function BodyEditor({ itemId, readOnly }: { itemId: string; readOnly: boolean }) {
  const body = useStore((s) => s.drafts[itemId].fields.body);
  const { editDraft } = useStore.getState();
  const set = (patch: Partial<typeof body>) => editDraft(itemId, { body: { ...body, ...patch } });
  const modes: BodyMode[] = ["none", "json", "text", "form-urlencoded"];
  const format = () => {
    try {
      set({ raw: JSON.stringify(JSON.parse(body.raw), null, 2) });
    } catch {
      useStore.getState().flash("Body isn't valid JSON (variables inside strings are fine).");
    }
  };
  return (
    <div className="body-editor">
      <div className="radio-row">
        {modes.map((m) => (
          <label key={m}>
            <input type="radio" checked={body.mode === m} disabled={readOnly} onChange={() => set({ mode: m })} /> {m}
          </label>
        ))}
        {body.mode === "json" && !readOnly && <button className="link" onClick={format}>Format</button>}
      </div>
      {(body.mode === "json" || body.mode === "text") && (
        <textarea aria-label="Request body" spellCheck={false} value={body.raw} readOnly={readOnly} onChange={(e) => set({ raw: e.target.value })} placeholder={body.mode === "json" ? '{\n  "name": "{{userName}}"\n}' : ""} />
      )}
      {body.mode === "form-urlencoded" && <KVEditor rows={body.form ?? []} readOnly={readOnly} onChange={(form) => set({ form })} />}
      {body.mode === "none" && <p className="muted">This request has no body.</p>}
    </div>
  );
}

function AuthEditor({ auth, onChange, readOnly }: { auth: AuthConfig; onChange(a: AuthConfig): void; readOnly: boolean }) {
  const pick = (type: AuthConfig["type"]) => {
    if (type === "none") onChange({ type });
    if (type === "bearer") onChange({ type, token: "{{token}}" });
    if (type === "basic") onChange({ type, username: "", password: "" });
    if (type === "apikey") onChange({ type, key: "X-API-Key", value: "{{apiKey}}", in: "header" });
  };
  return (
    <div className="auth-editor">
      <select value={auth.type} disabled={readOnly} onChange={(e) => pick(e.target.value as AuthConfig["type"])}>
        <option value="none">No auth</option>
        <option value="bearer">Bearer token</option>
        <option value="basic">Basic auth</option>
        <option value="apikey">API key</option>
      </select>
      {auth.type === "bearer" && <label>Token<input value={auth.token} readOnly={readOnly} onChange={(e) => onChange({ ...auth, token: e.target.value })} /></label>}
      {auth.type === "basic" && (
        <>
          <label>Username<input value={auth.username} readOnly={readOnly} onChange={(e) => onChange({ ...auth, username: e.target.value })} /></label>
          <label>Password<input value={auth.password} readOnly={readOnly} onChange={(e) => onChange({ ...auth, password: e.target.value })} /></label>
        </>
      )}
      {auth.type === "apikey" && (
        <>
          <label>Key<input value={auth.key} readOnly={readOnly} onChange={(e) => onChange({ ...auth, key: e.target.value })} /></label>
          <label>Value<input value={auth.value} readOnly={readOnly} onChange={(e) => onChange({ ...auth, value: e.target.value })} /></label>
          <label>Add to
            <select value={auth.in} disabled={readOnly} onChange={(e) => onChange({ ...auth, in: e.target.value as "header" | "query" })}>
              <option value="header">Header</option>
              <option value="query">Query params</option>
            </select>
          </label>
        </>
      )}
      {auth.type !== "none" && (
        <p className="tip"><Icon name="shield" size={16} /><span>Requests are shared with your team. Put credentials in a <b>secret</b> environment variable like <code>{"{{token}}"}</code> so each teammate uses their own value.</span></p>
      )}
    </div>
  );
}

function CommentsPanel({ itemId }: { itemId: string }) {
  const comments = useStore((s) => s.comments[itemId]);
  const me = useStore((s) => s.me);
  const role = useStore((s) => s.role);
  const { loadComments, addComment, deleteComment } = useStore.getState();
  const name = useMemberName();
  const [text, setText] = useState("");

  useEffect(() => {
    if (!comments) void loadComments(itemId);
  }, [itemId, comments, loadComments]);

  const submit = async () => {
    if (!text.trim()) return;
    await addComment(itemId, text.trim());
    setText("");
  };

  return (
    <div className="side-panel">
      <h4>Comments</h4>
      <div className="comments">
        {!comments && <p className="muted">Loading…</p>}
        {comments?.length === 0 && <p className="muted">No comments yet. Ask a question or leave context for your team.</p>}
        {comments?.map((c) => (
          <div key={c.id} className="comment">
            <div className="comment-head">
              <Avatar name={name(c.author_id)} size={18} />
              <b>{name(c.author_id)}</b>
              <span className="muted small">{timeAgo(c.created_at)}</span>
              {(c.author_id === me?.id || atLeast(role, "admin")) && (
                <button className="ghost small" onClick={() => deleteComment(c.id, itemId)}>✕</button>
              )}
            </div>
            <div className="comment-body">{c.body}</div>
          </div>
        ))}
      </div>
      <textarea
        placeholder="Add a comment… (⌘↵ to post)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && (e.stopPropagation(), void submit())}
      />
      <button className="primary" disabled={!text.trim()} onClick={submit}>Comment</button>
    </div>
  );
}

function ChangesPanel({ itemId, canEdit }: { itemId: string; canEdit: boolean }) {
  const version = useStore((s) => s.items[itemId]?.version);
  const { restoreRevision } = useStore.getState();
  const name = useMemberName();
  const [revs, setRevs] = useState<Revision[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    supabase
      .from("item_revisions")
      .select("*")
      .eq("item_id", itemId)
      .order("version", { ascending: false })
      .limit(50)
      .then(({ data }) => live && setRevs((data ?? []) as Revision[]));
    return () => {
      live = false;
    };
  }, [itemId, version]);

  return (
    <div className="side-panel">
      <h4>Change history</h4>
      {!revs && <p className="muted">Loading…</p>}
      <div className="revisions">
        {revs?.map((r, i) => {
          const prev = revs[i + 1]?.snapshot;
          const changed = prev ? (Object.keys(r.snapshot) as (keyof typeof r.snapshot)[]).filter((k) => JSON.stringify(r.snapshot[k]) !== JSON.stringify(prev[k])) : ["created"];
          return (
            <div key={r.id} className="revision">
              <div className="rev-head" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <b>v{r.version}</b> <span>{name(r.edited_by)}</span> <span className="muted small">{timeAgo(r.edited_at)}</span>
                {r.version === version && <span className="pill">current</span>}
              </div>
              <div className="muted small">{changed.length ? `changed ${changed.join(", ")}` : "no field changes"}</div>
              {open === r.id && (
                <div className="rev-detail">
                  <code>{r.snapshot.method} {r.snapshot.url}</code>
                  {canEdit && r.version !== version && <button onClick={() => restoreRevision(itemId, r.snapshot)}>Restore this version</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
