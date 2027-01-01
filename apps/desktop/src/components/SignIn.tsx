import { useState } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { Icon, Logo } from "./Icon";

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
        <Logo />
        <h1>{stage === "email" ? "Your APIs. Your team." : "Check your inbox"}</h1>
        <p className="muted">{stage === "email" ? "Sign in to the workspace where your requests, environments, and team come together." : "Enter the sign-in code from your email to continue to Relay."}</p>
        {!supabaseConfigured && (
          <p className="warn">Supabase isn't configured. Copy <code>.env.example</code> to <code>.env</code> and fill in your project URL and anon key.</p>
        )}
        {stage === "email" ? (
          <form onSubmit={(e) => (e.preventDefault(), sendCode())}>
            <label htmlFor="signin-email">Work email</label>
            <input id="signin-email" type="email" autoComplete="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            <button className="primary" disabled={busy || !email}><Icon name="mail" size={16} />{busy ? "Sending…" : "Email me a sign-in code"}</button>
          </form>
        ) : (
          <form onSubmit={(e) => (e.preventDefault(), verify())}>
            <label htmlFor="signin-code">Sign-in code sent to {email}</label>
            <input id="signin-code" autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Sign-in code" className="code" />
            <button className="primary" disabled={busy || code.length < 6}>{busy ? "Verifying…" : "Sign in"}</button>
            <button type="button" className="link" onClick={() => setStage("email")}>Use a different email</button>
          </form>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
