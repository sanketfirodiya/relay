import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { useMemberName, useStore } from "./lib/store";
import { atLeast } from "./lib/types";
import { SignIn } from "./components/SignIn";
import { Sidebar } from "./components/Sidebar";
import { RequestPane, Tabs } from "./components/RequestPane";
import { EnvironmentsModal } from "./components/Environments";
import { MembersModal } from "./components/Members";
import { DialogHost, promptText } from "./components/dialogs";
import { Avatar, Modal } from "./components/ui";

export default function App() {
  const session = useStore((s) => s.session);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const { setSession } = useStore.getState();
    supabase.auth.getSession().then(({ data }) => setSession(data.session).finally(() => setReady(true)));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_IN" && s?.user.id !== useStore.getState().session?.user.id) void setSession(s);
      if (event === "SIGNED_OUT") void setSession(null);
      if (event === "TOKEN_REFRESHED") useStore.setState({ session: s });
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!ready) return <div className="splash">⇄</div>;
  return (
    <>
      {session ? <Shell /> : <SignIn />}
      <DialogHost />
      <Toast />
    </>
  );
}

function Shell() {
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const activeItemId = useStore((s) => s.activeItemId);

  if (!workspaces.length) return <NoWorkspace />;
  return (
    <div className="shell">
      <TopBar />
      <div className="main">
        <Sidebar />
        <section className="content">
          <Tabs />
          {activeItemId ? <RequestPane key={activeItemId} itemId={activeItemId} /> : <EmptyState key={workspaceId} />}
        </section>
      </div>
      <ConflictDialog />
    </div>
  );
}

function TopBar() {
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const environments = useStore((s) => s.environments);
  const envId = useStore((s) => s.envId);
  const members = useStore((s) => s.members);
  const presence = useStore((s) => s.presence);
  const me = useStore((s) => s.me);
  const role = useStore((s) => s.role);
  const { selectWorkspace, createWorkspace, setEnv } = useStore.getState();
  const [modal, setModal] = useState<"env" | "members" | null>(null);
  const online = presence.filter((p) => p.user_id !== me?.id);

  return (
    <header className="topbar">
      <span className="brand">⇄ Relay</span>
      <select
        value={workspaceId ?? ""}
        onChange={async (e) => {
          if (e.target.value === "__new") {
            const n = await promptText("New workspace", "");
            if (n) await createWorkspace(n);
          } else void selectWorkspace(e.target.value);
        }}
      >
        {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        <option value="__new">＋ New workspace…</option>
      </select>
      {role && <span className="pill">{role}</span>}
      <span className="spacer" />
      <div className="presence" title="Teammates online now">
        {online.map((p) => <Avatar key={p.user_id} name={p.email} title={`${p.email} — online`} />)}
      </div>
      <button onClick={() => setModal("members")}>👥 {members.length}{atLeast(role, "admin") && " · Invite"}</button>
      <select value={envId ?? ""} onChange={(e) => setEnv(e.target.value || null)} title="Active environment">
        <option value="">No environment</option>
        {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
      <button onClick={() => setModal("env")} title="Manage environments">⚙︎ Env</button>
      <span className="me" title={me?.email}>
        <Avatar name={me?.email ?? "?"} />
        <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </span>
      {modal === "env" && <EnvironmentsModal onClose={() => setModal(null)} />}
      {modal === "members" && <MembersModal onClose={() => setModal(null)} />}
    </header>
  );
}

function NoWorkspace() {
  const { createWorkspace } = useStore.getState();
  const me = useStore((s) => s.me);
  const [name, setName] = useState("");
  return (
    <div className="signin">
      <div className="signin-card">
        <div className="brand big">⇄ Relay</div>
        <p>Create a workspace for your team. Collections, environments and comments are shared with everyone you invite.</p>
        <form onSubmit={(e) => (e.preventDefault(), name.trim() && createWorkspace(name.trim()))}>
          <label>Workspace name</label>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Platform Team" />
          <button className="primary" disabled={!name.trim()}>Create workspace</button>
        </form>
        <p className="muted small">Waiting for an invite? Ask a workspace admin to invite <b>{me?.email}</b>, then sign in again.</p>
        <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  );
}

function EmptyState() {
  const collections = useStore((s) => s.collections);
  const role = useStore((s) => s.role);
  const { createItem, createCollection } = useStore.getState();
  const canEdit = atLeast(role, "editor");
  return (
    <div className="empty-state">
      <h2>Pick a request from the sidebar</h2>
      <p className="muted">Everything here is shared live with your workspace. Edits sync when you save (⌘S).</p>
      {canEdit && (
        <button
          className="primary"
          onClick={async () => {
            let cid = collections[0]?.id;
            if (!cid) {
              await createCollection("My first collection");
              cid = useStore.getState().collections[0]?.id;
            }
            if (cid) await createItem(cid, "request");
          }}
        >
          New request
        </button>
      )}
    </div>
  );
}

function ConflictDialog() {
  const conflict = useStore((s) => s.conflict);
  const { resolveConflict } = useStore.getState();
  const name = useMemberName();
  if (!conflict) return null;
  return (
    <Modal title="Someone else saved this request" onClose={() => useStore.setState({ conflict: null })}>
      <p>
        <b>{name(conflict.server.updated_by)}</b> saved version {conflict.server.version} of <b>{conflict.server.name}</b> after you started editing.
        Which version should the team keep?
      </p>
      <div className="modal-actions">
        <button onClick={() => resolveConflict("theirs")}>Discard mine, load theirs</button>
        <button className="primary" onClick={() => resolveConflict("mine")}>Overwrite with mine</button>
      </div>
      <p className="muted small">If you overwrite, their version stays in the request's change history and can be restored.</p>
    </Modal>
  );
}

function Toast() {
  const toast = useStore((s) => s.toast);
  return toast ? <div className="toast">{toast}</div> : null;
}
