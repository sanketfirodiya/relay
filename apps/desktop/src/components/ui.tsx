import { useEffect, type ReactNode } from "react";
import type { KV } from "../lib/types";

export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className={`modal ${wide ? "wide" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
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
      style={{ width: size, height: size, fontSize: size * 0.45, background: `hsl(${h} 55% 45%)` }}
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
      <tbody>
        {display.map((r, i) => (
          <tr key={i} className={r.enabled ? "" : "disabled"}>
            <td className="kv-check">
              {i < rows.length && (
                <input type="checkbox" checked={r.enabled} disabled={readOnly} onChange={(e) => update(i, { enabled: e.target.checked })} />
              )}
            </td>
            <td>
              <input value={r.key} placeholder={keyPlaceholder} readOnly={readOnly} onChange={(e) => update(i, { key: e.target.value })} />
            </td>
            <td>
              <input value={r.value} placeholder={valuePlaceholder} readOnly={readOnly} onChange={(e) => update(i, { value: e.target.value })} />
            </td>
            <td className="kv-del">
              {!readOnly && i < rows.length && (
                <button className="ghost" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove row">✕</button>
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
