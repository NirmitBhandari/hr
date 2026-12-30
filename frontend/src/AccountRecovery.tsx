import React, { useState } from "react";
import { requestJson } from "./http.js";

export function RecoveryForm({ token, companyId, onBack }: { token: string; companyId: string; onBack: () => void }) {
  const [company, setCompany] = useState(companyId);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setMessage("");
    if (token && password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      await requestJson(token ? "/api/recovery/finish" : "/api/recovery/request",
        token ? { token, password } : { companyId: company, username, email });
      setPassword(""); setConfirm("");
      setMessage(token ? "Password updated. Sign in with your new password." :
        "If the details match an account, a reset link will be emailed to you. Check your spam folder too.");
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return <>
    <button className="auth-back" onClick={onBack}>← Back to sign in</button>
    <div className="eyebrow">ACCOUNT RECOVERY</div>
    <h2>{token ? "Set a new password" : "Forgot your password?"}</h2>
    <p>{token ? "Choose a new password of at least 10 characters." : "Enter your company name or ID, username and recovery email."}</p>
    {!message && <form className="auth-form" onSubmit={e => void submit(e)}>
      {token ? <>
        <label>New password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label>Confirm password<input type="password" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
      </> : <>
        <label>Company name or ID<input required value={company} onChange={e => setCompany(e.target.value.trim())} /></label>
        <label>Username<input required autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>
        <label>Recovery email<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
      </>}
      <button className="primary" disabled={busy}>{busy ? "Please wait…" : token ? "Save password" : "Send reset link"}</button>
    </form>}
    {message && <p className="alert success" role="status">{message}</p>}
    {error && <p className="alert error" role="alert">{error}</p>}
  </>;
}

export function RecoverySettings() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMessage("");
    try {
      await requestJson("/api/recovery/email", { email, currentPassword: password });
      setPassword(""); setMessage("Recovery email saved.");
    } catch (err) { setMessage(err instanceof Error ? err.message : String(err)); }
  }
  return <details className="card settings"><summary>My password recovery</summary>
    <p>Set the email address used to recover your sign-in password.</p>
    <form className="worker-form" onSubmit={e => void save(e)}>
      <label>Recovery email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Current password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
      <button className="primary">Save email</button>
    </form>{message && <p role="status">{message}</p>}
  </details>;
}
