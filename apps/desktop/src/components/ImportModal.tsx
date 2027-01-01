import { useState, type ChangeEvent } from "react";
import { parsePostman, MAX_IMPORT_BYTES, type ImportPlan } from "../lib/postman";
import { useStore } from "../lib/store";
import { atLeast } from "../lib/types";
import { Modal } from "./ui";

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

export function ImportModal({ onClose }: { onClose(): void }) {
  const workspaceId = useStore((s) => s.workspaceId);
  const workspace = useStore((s) => s.workspaces.find((w) => w.id === s.workspaceId));
  const role = useStore((s) => s.role);
  const [mode, setMode] = useState<"files" | "paste">("files");
  const [sources, setSources] = useState<{ name: string; text: string }[]>([]);
  const [pasted, setPasted] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [activate, setActivate] = useState(true);
  const canEdit = atLeast(role, "editor");
  const close = () => { if (!busy && !reading) onClose(); };
  const reset = () => { setPlan(null); setError(null); };

  const chooseFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    reset();
    setSources([]);
    if (!files.length) return;
    if (files.length > 20 || files.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES) {
      setError("Choose at most 20 files, totaling 5 MB or less.");
      return;
    }
    setReading(true);
    try { setSources(await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })))); }
    catch { setError("Could not read the selected files. Please choose them again."); }
    finally { setReading(false); }
  };

  const preview = () => {
    setError(null);
    try { setPlan(parsePostman(mode === "files" ? sources : [{ name: "Pasted JSON", text: pasted }])); }
    catch (error) { setPlan(null); setError(error instanceof Error ? error.message : "Could not read this JSON."); }
  };
  const save = async () => {
    if (!plan || !workspaceId || !canEdit) return;
    setBusy(true);
    setError(null);
    try {
      await useStore.getState().importPostman(plan, activate);
      useStore.getState().flash(`Imported ${count(plan.collections.length, "collection")} and ${count(plan.environments.length, "environment")}`);
      onClose();
    } catch (error) { setError(error instanceof Error ? error.message : "Import failed. Please try again."); }
    finally { setBusy(false); }
  };
  const requests = plan?.collections.reduce((n, c) => n + c.items.filter((i) => i.kind === "request").length, 0) ?? 0;
  const folders = plan?.collections.reduce((n, c) => n + c.items.filter((i) => i.kind === "folder").length, 0) ?? 0;
  const vars = plan?.environments.reduce((n, e) => n + e.variables.length, 0) ?? 0;

  return (
    <Modal title="Import from Postman" onClose={close} wide>
      <div className="import-panel">
        <p className="muted">Add collections and environments to <b>{workspace?.name}</b> from Postman JSON exports (Collection v2.0/v2.1). Existing entries are kept; each import creates new copies.</p>
        {!plan ? <>
          <div className="seg import-tabs">
            <button className={mode === "files" ? "on" : ""} disabled={reading} onClick={() => { setMode("files"); reset(); }}>Choose files</button>
            <button className={mode === "paste" ? "on" : ""} disabled={reading} onClick={() => { setMode("paste"); reset(); }}>Paste JSON</button>
          </div>
          {mode === "files" ? <div className="import-files">
            <label htmlFor="postman-files">Collection or environment JSON files</label>
            <input id="postman-files" type="file" accept=".json,application/json" multiple disabled={reading} onChange={chooseFiles} />
            <span className="muted small">Up to 20 files · 5 MB total · 2,000 requests and folders</span>
            {reading && <p role="status">Reading files…</p>}
            {sources.length > 0 && <ul>{sources.map((source, i) => <li key={i}>{source.name}</li>)}</ul>}
          </div> : <>
            <label htmlFor="postman-json">Paste a collection or environment export</label>
            <textarea id="postman-json" className="import-json" spellCheck={false} value={pasted} onChange={(e) => { setPasted(e.target.value); reset(); }} placeholder={'{ "info": { "name": "My API", ... }, "item": [...] }'} />
          </>}
        </> : <>
          <div className="import-summary" role="status">
            <strong>Ready to import</strong>
            <span>{count(plan.collections.length, "collection")} · {count(requests, "request")} · {count(folders, "folder")} · {count(plan.environments.length, "environment")} · {count(vars, "variable")}</span>
          </div>
          {plan.collections.map((collection) => <div className="import-entry" key={collection.id}>
            <strong>{collection.name}</strong>
            <span className="muted small">{count(collection.items.filter((i) => i.kind === "request").length, "request")} · {count(collection.items.filter((i) => i.kind === "folder").length, "folder")}</span>
          </div>)}
          {plan.environments.map((env) => <div className="import-entry" key={env.id}>
            <strong>{env.name}</strong>
            <div className="import-variables">
              {env.variables.length === 0 && <span className="muted small">Empty environment</span>}
              {env.variables.map((variable, index) => <label className="import-variable" key={variable.key}>
                <code>{variable.key}</code>
                {!variable.enabled && <span className="muted small">disabled</span>}
                <span className="spacer" />
                <input type="checkbox" checked={variable.secret} disabled={busy} onChange={(e) => setPlan({ ...plan, environments: plan.environments.map((entry) => entry.id !== env.id ? entry : { ...entry, variables: entry.variables.map((v, i) => i !== index ? v : { ...v, secret: e.target.checked }) }) })} />
                Keep value local (secret)
              </label>)}
            </div>
          </div>)}
          <p className="muted small">Requests and ordinary variable values are shared with your workspace. Secret variable values stay on this computer. Imported requests are saved without being sent.</p>
          {plan.warnings.length > 0 && <div className="import-warnings">
            <strong>Review before importing</strong>
            <ul>{plan.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          </div>}
          {plan.environments.length > 0 && <label className="import-check"><input type="checkbox" checked={activate} disabled={busy} onChange={(e) => setActivate(e.target.checked)} />Use “{plan.environments[0].name}” as the active environment</label>}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        {!canEdit && <p className="error">Only workspace editors can import collections and environments.</p>}
        <div className="modal-actions">
          <button disabled={busy || reading} onClick={close}>Cancel</button>
          {plan ? <>
            <button disabled={busy} onClick={reset}>Back</button>
            <button className="primary" disabled={busy || !canEdit} onClick={save}>{busy ? "Importing…" : "Import to workspace"}</button>
          </> : <button className="primary" disabled={reading || !canEdit || (mode === "files" ? !sources.length : !pasted.trim())} onClick={preview}>Preview import</button>}
        </div>
      </div>
    </Modal>
  );
}
