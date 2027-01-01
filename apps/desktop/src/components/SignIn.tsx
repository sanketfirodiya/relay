import { useState } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) setError(error.message);
    else setStage("code");
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setBusy(false);
    if (error) setError(error.message);
  };

  return (
    <div className="signin">
      <div className="signin-card">
        <div className="brand big">⇄ Relay</div>
        <p className="muted">The API client your whole team works in.</p>
        {!supabaseConfigured && (
          <p className="warn">Supabase isn't configured. Copy <code>.env.example</code> to <code>.env</code> and fill in your project URL and anon key.</p>
        )}
        {stage === "email" ? (
          <form onSubmit={(e) => (e.preventDefault(), sendCode())}>
            <label>Work email</label>
            <input type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            <button className="primary" disabled={busy || !email}>{busy ? "Sending…" : "Email me a sign-in code"}</button>
          </form>
        ) : (
          <form onSubmit={(e) => (e.preventDefault(), verify())}>
            <label>Enter the sign-in code sent to {email}</label>
            <input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Sign-in code" className="code" />
            <button className="primary" disabled={busy || code.length < 6}>{busy ? "Verifying…" : "Sign in"}</button>
            <button type="button" className="link" onClick={() => setStage("email")}>Use a different email</button>
          </form>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
