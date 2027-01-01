import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { atLeast, type Invite, type Role } from "../lib/types";
import { Avatar, Modal, timeAgo } from "./ui";
import { confirmAction } from "./dialogs";
import { Icon } from "./Icon";

const ROLE_HELP: Record<Role, string> = {
  owner: "Full control, including deleting the workspace",
  admin: "Manage members and invites, edit everything",
  editor: "Create and edit collections, requests, environments",
  viewer: "Read, send requests, and comment",
};

export function MembersModal({ onClose }: { onClose(): void }) {
  const members = useStore((s) => s.members);
  const role = useStore((s) => s.role);
  const me = useStore((s) => s.me);
  const workspaceId = useStore((s) => s.workspaceId);
  const presence = useStore((s) => s.presence);
  const { refreshMembers, flash } = useStore.getState();
  const isAdmin = atLeast(role, "admin");
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("editor");

  const loadInvites = async () => {
    if (!isAdmin) return;
    const { data } = await supabase.from("workspace_invites").select("*").eq("workspace_id", workspaceId).is("accepted_at", null).order("created_at");
    setInvites((data ?? []) as Invite[]);
  };
  useEffect(() => {
    void loadInvites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, isAdmin]);

  const invite = async () => {
    const addr = email.trim().toLowerCase();
    if (!addr) return;
    const { error } = await supabase.from("workspace_invites").insert({ workspace_id: workspaceId, email: addr, role: inviteRole });
    if (error) return flash(error.code === "23505" ? "That email already has a pending invite." : error.message);
    setEmail("");
    flash(`Invited ${addr}. They'll join automatically the next time they sign in to Relay with that email.`);
    void loadInvites();
  };

  const online = new Set(presence.map((p) => p.user_id));

  return (
    <Modal title="Members" onClose={onClose} wide>
      {isAdmin && (
        <form className="invite-row" onSubmit={(e) => (e.preventDefault(), invite())}>
          <input type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
            <option value="admin">Admin</option>
          </select>
          <button className="primary" disabled={!email.trim()}>Invite</button>
        </form>
      )}
      <table className="members">
        <tbody>
          {members.map((m) => {
            const label = m.profile?.display_name || m.profile?.email || m.user_id;
            const editable = isAdmin && m.role !== "owner" && m.user_id !== me?.id;
            return (
              <tr key={m.user_id}>
                <td><Avatar name={m.profile?.email ?? "?"} /> {online.has(m.user_id) && <span className="online" title="Online now" />}</td>
                <td><b>{label}</b>{m.user_id === me?.id && <span className="muted"> (you)</span>}<div className="muted small">{m.profile?.email}</div></td>
                <td>
                  {editable ? (
                    <select value={m.role} onChange={async (e) => {
                      const { error } = await supabase.from("workspace_members").update({ role: e.target.value }).eq("workspace_id", m.workspace_id).eq("user_id", m.user_id);
                      if (error) flash(error.message);
                      void refreshMembers();
                    }}>
                      <option value="viewer">Viewer</option>
                      <option value="editor">Editor</option>
                      <option value="admin">Admin</option>
                    </select>
                  ) : (
                    <span className="pill" title={ROLE_HELP[m.role]}>{m.role}</span>
                  )}
                </td>
                <td>
                  {editable && (
                    <button className="link danger-link" onClick={async () => {
                      if (!(await confirmAction("Remove member", `Remove ${label} from this workspace?`))) return;
                      const { error } = await supabase.from("workspace_members").delete().eq("workspace_id", m.workspace_id).eq("user_id", m.user_id);
                      if (error) flash(error.message);
                      void refreshMembers();
                    }}>Remove</button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {isAdmin && invites.length > 0 && (
        <>
          <h4>Pending invites</h4>
          <table className="members">
            <tbody>
              {invites.map((i) => (
                <tr key={i.id}>
                  <td><Icon name="mail" /></td>
                  <td>{i.email}<div className="muted small">invited {timeAgo(i.created_at)}</div></td>
                  <td><span className="pill">{i.role}</span></td>
                  <td><button className="link danger-link" onClick={async () => { await supabase.from("workspace_invites").delete().eq("id", i.id); void loadInvites(); }}>Revoke</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="role-help">
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => <div key={r}><b>{r}</b> — {ROLE_HELP[r]}</div>)}
      </div>
    </Modal>
  );
}
