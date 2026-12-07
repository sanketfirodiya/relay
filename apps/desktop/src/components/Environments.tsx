import { useState } from "react";
import { useMemberName, useStore } from "../lib/store";
import { localSecrets } from "../lib/local";
import { atLeast, type Environment, type EnvVar } from "../lib/types";
import { Modal, timeAgo } from "./ui";
import { confirmAction, promptText } from "./dialogs";

export function EnvironmentsModal({ onClose }: { onClose(): void }) {
  const environments = useStore((s) => s.environments);
  const envId = useStore((s) => s.envId);
  const role = useStore((s) => s.role);
  const { createEnvironment } = useStore.getState();
  const [selected, setSelected] = useState(envId ?? environments[0]?.id ?? null);
  const env = environments.find((e) => e.id === selected);
  const canEdit = atLeast(role, "editor");

  return (
    <Modal title="Environments" onClose={onClose} wide>
      <div className="env-layout">
        <div className="env-list">
          {environments.map((e) => (
            <div key={e.id} className={`row ${e.id === selected ? "active" : ""}`} onClick={() => setSelected(e.id)}>
              <span className="label">{e.name}</span>
            </div>
          ))}
          {canEdit && (
            <button className="link" onClick={async () => { const n = await promptText("New environment", "Staging"); if (n) await createEnvironment(n); }}>
              ＋ New environment
            </button>
          )}
        </div>
        {env ? <EnvEditor key={`${env.id}:${env.version}`} env={env} canEdit={canEdit} /> : <p className="muted">Create an environment to share base URLs and config with your team.</p>}
      </div>
    </Modal>
  );
}

function EnvEditor({ env, canEdit }: { env: Environment; canEdit: boolean }) {
  const { saveEnvironment, deleteEnvironment } = useStore.getState();
  const name = useMemberName();
  const [vars, setVars] = useState<EnvVar[]>(env.variables);
  const [secrets, setSecrets] = useState(() => localSecrets.get(env.id));
  const [dirty, setDirty] = useState(false);

  const rows = [...vars, { key: "", value: "", enabled: true, secret: false }];
  const update = (i: number, patch: Partial<EnvVar>) => {
    const next = [...vars];
    if (i === vars.length) next.push({ key: "", value: "", enabled: true, secret: false, ...patch });
    else next[i] = { ...next[i], ...patch };
    setVars(next);
    setDirty(true);
  };
  const setSecret = (key: string, value: string) => {
    localSecrets.set(env.id, key, value);
    setSecrets(localSecrets.get(env.id));
  };

  return (
    <div className="env-editor">
      <p className="muted small">
        Shared with everyone in the workspace · v{env.version}, edited by {name(env.updated_by)} {timeAgo(env.updated_at)}.
        Values marked <b>secret</b> stay on this computer and are never uploaded. Each teammate enters their own.
      </p>
      <table className="kv env">
        <thead>
          <tr><th></th><th>Variable</th><th>Shared value</th><th>Secret</th><th>Your value (local only)</th><th></th></tr>
        </thead>
        <tbody>
          {(canEdit ? rows : vars).map((v, i) => (
            <tr key={i} className={v.enabled ? "" : "disabled"}>
              <td className="kv-check">{i < vars.length && <input type="checkbox" checked={v.enabled} disabled={!canEdit} onChange={(e) => update(i, { enabled: e.target.checked })} />}</td>
              <td><input value={v.key} placeholder="baseUrl" readOnly={!canEdit} onChange={(e) => update(i, { key: e.target.value })} /></td>
              <td>
                {v.secret ? <span className="muted small">🔒 not synced</span> : (
                  <input value={v.value} placeholder="https://api.staging.example.com" readOnly={!canEdit} onChange={(e) => update(i, { value: e.target.value })} />
                )}
              </td>
              <td className="kv-check">
                <input type="checkbox" checked={v.secret} disabled={!canEdit || i >= vars.length} onChange={(e) => update(i, { secret: e.target.checked, value: "" })} />
              </td>
              <td>
                {v.secret && v.key && (
                  <input type="password" value={secrets[v.key] ?? ""} placeholder="Your value" onChange={(e) => setSecret(v.key, e.target.value)} />
                )}
              </td>
              <td className="kv-del">{canEdit && i < vars.length && <button className="ghost" onClick={() => { setVars(vars.filter((_, j) => j !== i)); setDirty(true); }}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canEdit && (
        <div className="modal-actions">
          <button className="danger-link link" onClick={async () => (await confirmAction("Delete environment", `Delete "${env.name}" for the whole team?`)) && deleteEnvironment(env.id)}>Delete environment</button>
          <span className="spacer" />
          {dirty && <button onClick={() => { setVars(env.variables); setDirty(false); }}>Discard</button>}
          <button className="primary" disabled={!dirty} onClick={async () => { if (await saveEnvironment({ ...env, variables: vars.filter((v) => v.key.trim()) })) setDirty(false); }}>
            Save for team
          </button>
        </div>
      )}
    </div>
  );
}
