import { useMemo, useState } from "react";
import { useStore } from "../lib/store";
import { Icon } from "./Icon";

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

  if (!state || state.loading) return <section className="response response-idle" aria-label="Response"><div className="response-section-title">Response{state?.loading && <span className="loading-dot" />}</div><div className="empty-response" role="status"><span className="response-mark"><Icon name={state?.loading ? "activity" : "terminal"} size={25} /></span><strong>{state?.loading ? "Waiting for a response…" : "Your response will appear here"}</strong><p>{state?.loading ? "The request is on its way." : <>Send your request, or press <kbd>⌘</kbd> <kbd>↵</kbd>.</>}</p></div></section>;
  if (state.error) return <div className="response"><div className="error-box"><b>Could not send request</b><pre>{state.error}</pre></div></div>;
  const res = state.res!;

  return (
    <div className="response">
      <div className="response-head">
        <span className="response-section-title">Response</span>
        <div className="subtabs">
          <button className={tab === "body" ? "on" : ""} aria-pressed={tab === "body"} onClick={() => setTab("body")}>Body</button>
          <button className={tab === "headers" ? "on" : ""} aria-pressed={tab === "headers"} onClick={() => setTab("headers")}>Headers <sup>{res.headers.length}</sup></button>
        </div>
        <div className="meta">
          <span className={`status-pill s${String(res.status)[0]}`}>{res.status} {res.status_text}</span>
          <span>{res.elapsed_ms} ms</span>
          <span>{fmtBytes(res.size_bytes)}</span>
          {tab === "body" && <button className="link" onClick={() => setRaw(!raw)}>{raw ? "Pretty" : "Raw"}</button>}
          {tab === "body" && <button className="ghost icon-button" title="Copy response" aria-label="Copy response" onClick={async () => { try { await navigator.clipboard.writeText(res.body); useStore.getState().flash("Response copied"); } catch { useStore.getState().flash("Could not copy the response. Select and copy it manually."); } }}><Icon name="copy" size={14} /></button>}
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
