// In-app replacements for window.prompt / window.confirm, which aren't reliable in Tauri webviews.
import { useState } from "react";
import { create } from "zustand";
import { Modal } from "./ui";

type Pending =
  | { kind: "prompt"; title: string; value: string; resolve(v: string | null): void }
  | { kind: "confirm"; title: string; message: string; danger: boolean; resolve(v: boolean): void };

const useDialog = create<{ pending: Pending | null }>(() => ({ pending: null }));

export function promptText(title: string, value = ""): Promise<string | null> {
  return new Promise((resolve) => useDialog.setState({ pending: { kind: "prompt", title, value, resolve } }));
}

export function confirmAction(title: string, message: string, danger = true): Promise<boolean> {
  return new Promise((resolve) => useDialog.setState({ pending: { kind: "confirm", title, message, danger, resolve } }));
}

export function DialogHost() {
  const pending = useDialog((s) => s.pending);
  if (!pending) return null;
  return <Dialog p={pending} />;
}

function Dialog({ p }: { p: Pending }) {
  const [value, setValue] = useState(p.kind === "prompt" ? p.value : "");
  const close = (result: unknown) => {
    useDialog.setState({ pending: null });
    (p.resolve as (v: unknown) => void)(result);
  };
  if (p.kind === "prompt") {
    return (
      <Modal title={p.title} onClose={() => close(null)}>
        <form onSubmit={(e) => (e.preventDefault(), close(value.trim() || null))}>
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
          <div className="modal-actions">
            <button type="button" onClick={() => close(null)}>Cancel</button>
            <button className="primary" disabled={!value.trim()}>OK</button>
          </div>
        </form>
      </Modal>
    );
  }
  return (
    <Modal title={p.title} onClose={() => close(false)}>
      <p>{p.message}</p>
      <div className="modal-actions">
        <button onClick={() => close(false)}>Cancel</button>
        <button autoFocus className={p.danger ? "danger" : "primary"} onClick={() => close(true)}>Confirm</button>
      </div>
    </Modal>
  );
}
