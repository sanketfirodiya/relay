import { useMemo, useState } from "react";
import { useStore } from "../lib/store";

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function ResponseView({ itemId }: { itemId: string }) {
  const state = useStore((s) => s.responses[itemId]);
  const [tab, setTab] = useState<"body" | "headers">("body");
  const [raw, setRaw] = useState(false);

  const pretty = useMemo(() => {
    const body = state?.res?.body ?? "";
    const ct = state?.res?.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
    if (raw) return body;
    if (ct.includes("json") || /^\s*[[{]/.test(body)) {
      try {
        return JSON.stringify(JSON.parse(body), null, 2);
      } catch {
        return body;
      }
    }
    return body;
  }, [state?.res, raw]);

  if (!state) return <div className="response empty-response"><p className="muted">Send the request to see a response. <kbd>⌘</kbd>+<kbd>↵</kbd></p></div>;
  if (state.loading) return <div className="response empty-response"><p className="muted">Waiting for response…</p></div>;
  if (state.error) return <div className="response"><div className="error-box"><b>Could not send request</b><pre>{state.error}</pre></div></div>;
  const res = state.res!;

  return (
    <div className="response">
      <div className="response-head">
        <div className="subtabs">
          <button className={tab === "body" ? "on" : ""} onClick={() => setTab("body")}>Body</button>
          <button className={tab === "headers" ? "on" : ""} onClick={() => setTab("headers")}>Headers <sup>{res.headers.length}</sup></button>
        </div>
        <div className="meta">
          <span className={`status-pill s${String(res.status)[0]}`}>{res.status} {res.status_text}</span>
          <span>{res.elapsed_ms} ms</span>
          <span>{fmtBytes(res.size_bytes)}</span>
          {tab === "body" && <button className="link" onClick={() => setRaw(!raw)}>{raw ? "Pretty" : "Raw"}</button>}
          {tab === "body" && <button className="link" onClick={() => navigator.clipboard.writeText(res.body)}>Copy</button>}
        </div>
      </div>
      {tab === "body" ? (
        <pre className="response-body">{pretty || <span className="muted">(empty body)</span>}</pre>
      ) : (
        <table className="kv readonly">
          <tbody>
            {res.headers.map(([k, v], i) => (
              <tr key={i}><td>{k}</td><td>{v}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
