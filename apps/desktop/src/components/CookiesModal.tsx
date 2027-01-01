import { useEffect, useMemo, useState } from "react";
import { clearCookies, deleteCookie, listCookies, nativeHttpAvailable } from "../lib/http";
import { useStore } from "../lib/store";
import type { StoredCookie } from "../lib/types";
import { confirmAction } from "./dialogs";
import { Icon } from "./Icon";
import { Modal } from "./ui";

export function CookiesModal({ onClose }: { onClose(): void }) {
  const userId = useStore((s) => s.session?.user.id);
  const workspaceId = useStore((s) => s.workspaceId);
  const environmentId = useStore((s) => s.envId);
  const workspace = useStore((s) => s.workspaces.find((w) => w.id === workspaceId)?.name);
  const environment = useStore((s) => s.environments.find((e) => e.id === environmentId)?.name);
  const scope = useMemo(() => userId && workspaceId ? { user_id: userId, workspace_id: workspaceId, environment_id: environmentId } : null, [userId, workspaceId, environmentId]);
  const [cookies, setCookies] = useState<StoredCookie[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [filter, setFilter] = useState("");
  const native = nativeHttpAvailable();
  const load = async () => { if (scope) setCookies(await listCookies(scope)); };
  useEffect(() => {
    let alive = true;
    setCookies([]); setRevealed(false); setError(null);
    if (scope && native) {
      setBusy(true);
      listCookies(scope).then((rows) => { if (alive) setCookies(rows); }).catch(() => { if (alive) setError("Could not load cookies. Try refreshing the panel."); }).finally(() => { if (alive) setBusy(false); });
    }
    return () => { alive = false; };
  }, [scope, native]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); await load(); } catch { setError("Could not update cookies. Try again."); }
    finally { setBusy(false); }
  };
  const visible = cookies.filter((c) => `${c.domain} ${c.name} ${c.path}`.toLowerCase().includes(filter.toLowerCase()));
  return <Modal title="Cookies" onClose={onClose} wide>
    <p><b>{workspace}</b> / <b>{environment ?? "No environment"}</b></p>
    <p className="muted">Cookies from responses are automatically reused for matching domains and paths. Each workspace and environment has its own jar. Cookies stay private in memory and are cleared when you sign out or quit Relay.</p>
    {!native ? <div className="tip"><Icon name="cookie" /><span>Open the Relay desktop app to use isolated cookie jars. Browser requests do not use this cookie jar.</span></div> : <>
      <div className="cookie-tools">
        <input aria-label="Filter cookies" placeholder="Filter by domain, name, or path…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button disabled={busy} onClick={() => action(async () => {})}>Refresh</button>
        <button disabled={busy || !cookies.length} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide values" : "Show values"}</button>
        <button className="danger-link" disabled={busy || !cookies.length} onClick={async () => { if (scope && await confirmAction("Clear cookies", "Clear every cookie in this workspace and environment? Requests may need to sign in again.")) await action(() => clearCookies(scope)); }}>Clear all</button>
      </div>
      <p className="muted small" role="status">{busy ? "Updating cookies…" : `${cookies.length} cookie${cookies.length === 1 ? "" : "s"} in this jar`}</p>
      {!busy && !cookies.length && <div className="empty"><Icon name="cookie" size={28} /><strong>No cookies yet</strong><p>Send a login request that returns Set-Cookie. Its cookies will appear here and be included in subsequent matching requests.</p></div>}
      {!!cookies.length && <div className="cookie-table-wrap"><table className="cookie-table"><thead><tr><th>Name / value</th><th>Domain / path</th><th>Expires</th><th>Attributes</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{visible.map((cookie) => <tr key={JSON.stringify([cookie.domain, cookie.path, cookie.name])}>
        <td><strong>{cookie.name}</strong><code>{revealed ? cookie.value : "••••••••"}</code></td>
        <td>{cookie.domain}<code>{cookie.path}</code></td>
        <td>{cookie.expires == null ? "Session" : new Date(cookie.expires * 1000).toLocaleString()}</td>
        <td>{[cookie.secure && "Secure", cookie.http_only && "HttpOnly", cookie.host_only && "Host only"].filter(Boolean).join(", ") || "—"}</td>
        <td><button className="ghost icon-button" aria-label={`Delete cookie ${cookie.name}`} disabled={busy} onClick={async () => { if (scope && await confirmAction("Delete cookie", `Delete “${cookie.name}” for ${cookie.domain}${cookie.path}?`)) await action(() => deleteCookie(scope, cookie)); }}><Icon name="trash" size={15} /></button></td>
      </tr>)}</tbody></table>{!visible.length && <p className="muted">No cookies match this filter.</p>}</div>}
      <p className="muted small">An explicit Cookie header on a request overrides the automatic cookie header. Use Refresh to see cookies received while this panel was open.</p>
    </>}
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
}
