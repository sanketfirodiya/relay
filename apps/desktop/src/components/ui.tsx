import { useEffect, useId, useRef, type ReactNode } from "react";
import type { KV } from "../lib/types";
import { Icon } from "./Icon";

export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]') ?? []).filter((element) => element.getClientRects().length > 0);
    if (!dialog.current?.contains(document.activeElement)) (focusable()[0] ?? dialog.current)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const modals = document.querySelectorAll('[aria-modal="true"]');
      if (modals[modals.length - 1] !== dialog.current) return;
      if (e.key === "Escape") { e.preventDefault(); close.current(); }
      if (e.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (!first) { e.preventDefault(); dialog.current?.focus(); return; }
      if (!dialog.current?.contains(document.activeElement) || (!e.shiftKey && document.activeElement === last)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div ref={dialog} tabIndex={-1} className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <button className="ghost icon-button" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Avatar({ name, title, size = 22 }: { name: string; title?: string; size?: number }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span
      className="avatar"
      title={title ?? name}
      style={{ width: size, height: size, fontSize: size * 0.45, background: `hsl(${h} 22% 29%)`, color: `hsl(${h} 60% 88%)` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Editable key/value table with an always-present empty trailing row. */
export function KVEditor({
  rows,
  onChange,
  readOnly,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
}: {
  rows: KV[];
  onChange(rows: KV[]): void;
  readOnly?: boolean;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}) {
  const display = readOnly ? rows : [...rows, { key: "", value: "", enabled: true }];
  const update = (idx: number, patch: Partial<KV>) => {
    const next = [...rows];
    if (idx === rows.length) next.push({ key: "", value: "", enabled: true, ...patch });
    else next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };
  return (
    <table className="kv">
      <thead><tr><th className="kv-check"><span className="sr-only">Enabled</span></th><th>{keyPlaceholder}</th><th>{valuePlaceholder}</th><th className="kv-del"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>
        {display.map((r, i) => (
          <tr key={i} className={r.enabled ? "" : "disabled"}>
            <td className="kv-check">
              {i < rows.length && (
                <input type="checkbox" aria-label={`Enable row ${i + 1}`} checked={r.enabled} disabled={readOnly} onChange={(e) => update(i, { enabled: e.target.checked })} />
              )}
            </td>
            <td>
              <input aria-label={`${keyPlaceholder} ${i + 1}`} value={r.key} placeholder={keyPlaceholder} readOnly={readOnly} onChange={(e) => update(i, { key: e.target.value })} />
            </td>
            <td>
              <input aria-label={`${valuePlaceholder} ${i + 1}`} value={r.value} placeholder={valuePlaceholder} readOnly={readOnly} onChange={(e) => update(i, { value: e.target.value })} />
            </td>
            <td className="kv-del">
              {!readOnly && i < rows.length && (
                <button className="ghost icon-button" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}><Icon name="x" size={14} /></button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function MethodBadge({ method }: { method: string }) {
  return <span className={`method m-${method.toLowerCase()}`}>{method === "DELETE" ? "DEL" : method}</span>;
}
