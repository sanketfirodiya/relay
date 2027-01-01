import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { useMemberName, useStore } from "./lib/store";
import { atLeast } from "./lib/types";
import { SignIn } from "./components/SignIn";
import { Sidebar } from "./components/Sidebar";
import { RequestPane, Tabs } from "./components/RequestPane";
import { EnvironmentsModal } from "./components/Environments";
import { MembersModal } from "./components/Members";
import { ImportModal } from "./components/ImportModal";
import { CookiesModal } from "./components/CookiesModal";
import { DialogHost, promptText } from "./components/dialogs";
import { Avatar, Modal } from "./components/ui";
import { Icon, Logo } from "./components/Icon";

type WorkspaceModal = "env" | "members" | "import" | "cookies" | null;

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

  if (!ready) return <div className="splash"><Logo /></div>;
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
  const [modal, setModal] = useState<WorkspaceModal>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => setSidebarOpen(false), [activeItemId]);

  if (!workspaces.length) return <NoWorkspace />;
  return (
    <div className="shell">
      <TopBar onOpenModal={setModal} onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} sidebarOpen={sidebarOpen} />
      <div className={`main ${sidebarOpen ? "sidebar-open" : ""}`}>
        {sidebarOpen && <button className="sidebar-shade" onClick={() => setSidebarOpen(false)} aria-label="Close collections sidebar" />}
        <Sidebar onImport={() => setModal("import")} />
        <section className="content">
          <Tabs />
          {activeItemId ? <RequestPane key={activeItemId} itemId={activeItemId} /> : <EmptyState key={workspaceId} onImport={() => setModal("import")} />}
        </section>
      </div>
      <StatusBar />
      {modal === "env" && <EnvironmentsModal onClose={() => setModal(null)} />}
      {modal === "members" && <MembersModal onClose={() => setModal(null)} />}
      {modal === "import" && <ImportModal key={workspaceId} onClose={() => setModal(null)} />}
      {modal === "cookies" && <CookiesModal onClose={() => setModal(null)} />}
      <ConflictDialog />
    </div>
  );
}

function TopBar({ onOpenModal, onToggleSidebar, sidebarOpen }: { onOpenModal(modal: WorkspaceModal): void; onToggleSidebar(): void; sidebarOpen: boolean }) {
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const environments = useStore((s) => s.environments);
  const envId = useStore((s) => s.envId);
  const members = useStore((s) => s.members);
  const presence = useStore((s) => s.presence);
  const me = useStore((s) => s.me);
  const role = useStore((s) => s.role);
  const { selectWorkspace, createWorkspace, setEnv } = useStore.getState();
  const online = presence.filter((p) => p.user_id !== me?.id);

  return (
    <header className="topbar">
      <button className="ghost icon-button sidebar-toggle" aria-label="Toggle collections sidebar" aria-expanded={sidebarOpen} onClick={onToggleSidebar}><Icon name="panel" /></button>
      <Logo />
      <span className="topbar-divider" />
      <label className="workspace-switcher"><Icon name="collection" />
      <select aria-label="Workspace"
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
      </label>
      {role && <span className="pill">{role}</span>}
      <span className="spacer" />
      <div className="presence" title="Teammates online now">
        {online.map((p) => <Avatar key={p.user_id} name={p.email} title={`${p.email} — online`} />)}
      </div>
      <label className="environment-switcher"><span className={`environment-dot ${envId ? "selected" : ""}`} /><span className="sr-only">Active environment</span>
      <select value={envId ?? ""} onChange={(e) => setEnv(e.target.value || null)} aria-label="Active environment">
        <option value="">No environment</option>
        {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
      </label>
      <button className="ghost icon-button environment-settings" onClick={() => onOpenModal("env")} title="Manage environments" aria-label="Manage environments"><Icon name="settings" /></button>
      <span className="topbar-divider" />
      <button className="topbar-action" onClick={() => onOpenModal("cookies")} aria-label="Manage cookies" title="Cookies"><Icon name="cookie" /><span className="button-label">Cookies</span></button>
      {atLeast(role, "editor") && <button className="topbar-action" onClick={() => onOpenModal("import")} aria-label="Import JSON"><Icon name="upload" /><span className="button-label">Import JSON</span></button>}
      <button className="topbar-action" onClick={() => onOpenModal("members")} aria-label={atLeast(role, "admin") ? "Invite teammates" : "Workspace members"}><Icon name="users" /><span className="button-label">{atLeast(role, "admin") ? "Invite" : "Team"}</span><span className="button-count">{members.length}</span></button>
      <details className="account-menu">
        <summary aria-label="Account menu"><Avatar name={me?.email ?? "?"} size={28} /><Icon name="chevron-down" size={12} /></summary>
        <div className="account-popover"><span className="muted small">Signed in as</span><strong>{me?.email}</strong><button onClick={() => supabase.auth.signOut()}><Icon name="logout" />Sign out</button></div>
      </details>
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
        <Logo />
        <h1>Create your workspace</h1>
        <p>Create a workspace for your team. Collections, environments and comments are shared with everyone you invite.</p>
        <form onSubmit={(e) => (e.preventDefault(), name.trim() && createWorkspace(name.trim()))}>
          <label htmlFor="workspace-name">Workspace name</label>
          <input id="workspace-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Platform Team" />
          <button className="primary" disabled={!name.trim()}>Create workspace</button>
        </form>
        <p className="muted small">Waiting for an invite? Ask a workspace admin to invite <b>{me?.email}</b>, then sign in again.</p>
        <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  );
}

function EmptyState({ onImport }: { onImport(): void }) {
  const collections = useStore((s) => s.collections);
  const role = useStore((s) => s.role);
  const { createItem, createCollection } = useStore.getState();
  const canEdit = atLeast(role, "editor");
  const [creating, setCreating] = useState(false);
  const create = async () => {
    setCreating(true);
    try {
      const collection = collections[0] ?? await createCollection("My first collection");
      await createItem(collection.id, "request");
    } catch (error) { useStore.getState().flash(error instanceof Error ? error.message : "Could not create the request. Try again."); }
    finally { setCreating(false); }
  };
  return (
    <div className="empty-state">
      <div className="workspace-page-head"><Icon name="terminal" /><span>Workspace</span><Icon name="chevron-right" size={12} /><span className="muted">No request selected</span></div>
      <div className="empty-state-content">
        <span className="empty-mark"><Icon name="relay" size={42} /></span>
        <h1>{collections.length ? "Make your next request." : "A home for your APIs."}</h1>
        <p>{collections.length ? "Open a request from your collections, or start a new one. Your team’s work is all here." : "Bring your collections, configure your environments, and start building with your team."}</p>
        {canEdit && <div className="empty-actions">
          <button className="primary" onClick={onImport}><Icon name="upload" />Import JSON</button>
          <button disabled={creating} onClick={create}><Icon name="plus" />{creating ? "Creating…" : "New request"}</button>
        </div>}
        {!canEdit && <p className="muted">A workspace editor can add requests and collections for the team.</p>}
        <div className="workspace-notes">
          <div><Icon name="collection" /><span><strong>Keep requests together</strong>Organize endpoints into collections and folders.</span></div>
          <div><Icon name="settings" /><span><strong>Switch environments</strong>Use variables for development, staging, and production.</span></div>
          <div><Icon name="users" /><span><strong>Build with your team</strong>Share requests and leave context in comments.</span></div>
        </div>
      </div>
    </div>
  );
}

function StatusBar() {
  const requestCount = useStore((s) => Object.values(s.items).filter((item) => item.kind === "request").length);
  const dirtyCount = useStore((s) => Object.entries(s.drafts).filter(([id, draft]) => s.items[id] && draft.dirty).length);
  return <footer className="statusbar"><span><Icon name="users" size={13} />Shared workspace</span><span>{requestCount} request{requestCount === 1 ? "" : "s"}</span><span className={dirtyCount ? "status-unsaved" : "status-saved"}><Icon name={dirtyCount ? "edit" : "check"} size={13} />{dirtyCount ? `${dirtyCount} unsaved request${dirtyCount === 1 ? "" : "s"}` : "No unsaved edits"}</span><span className="spacer" /><span className="shortcut"><kbd>⌘</kbd><kbd>↵</kbd> Send</span><span className="shortcut"><kbd>⌘</kbd><kbd>S</kbd> Save</span></footer>;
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
  return toast ? <div className="toast" role="status"><Icon name="activity" />{toast}</div> : null;
}
