import React, { useEffect, useState } from "react";
import { requestJson } from "./http.js";
import { useTranslation } from "react-i18next";
import "./i18n.js";
import { RecoveryForm } from "./AccountRecovery.js";
export type Session = { id: string; companyId: string; role: "ADMIN" | "CONTRACTOR" | "WORKER"; workerId: string | null; mustChange: boolean };
export async function authApi(path: string, body?: unknown) { return requestJson(path, body); }
type View = "choose" | "contractor" | "worker" | "register" | "forgot" | "reset";
function currentView(): View {
  const p = new URLSearchParams(window.location.search).get("portal");
  return p === "worker" || p === "contractor" || p === "register" || p === "forgot" ? p : "choose";
}
export function AuthGate({ children }: { children: (session: Session, logout: () => void) => React.ReactNode }) {
  const { i18n } = useTranslation();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("reset") || "");
  const [view, setView] = useState<View>(() => resetToken ? "reset" : currentView());
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [companyId, setCompanyId] = useState(() => new URLSearchParams(window.location.search).get("company") || "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function reload() { setSession(await authApi("/api/session")); }
  useEffect(() => { void reload().catch(() => setSession(null)).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    if (resetToken) window.history.replaceState({}, "", window.location.pathname + window.location.search);
  }, [resetToken]);
  useEffect(() => {
    const back = () => { setView(currentView()); setError(""); setPassword(""); setConfirm(""); };
    window.addEventListener("popstate", back); return () => window.removeEventListener("popstate", back);
  }, []);
  function navigate(next: View) {
    const url = new URL(window.location.href);
    if (next === "choose") url.searchParams.delete("portal"); else url.searchParams.set("portal", next);
    window.history.pushState({}, "", url);
    setView(next); setError(""); setPassword(""); setConfirm(""); setNotice(""); setResetToken("");
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setNotice("");
    if ((view === "register" || session?.mustChange) && password !== confirm) { setError("The credentials do not match."); return; }
    setBusy(true);
    try {
      if (session?.mustChange) { await authApi("/api/password", { password }); setPassword(""); setConfirm(""); await reload(); }
      else if (view === "register") {
        const fields = Object.fromEntries(new FormData(e.currentTarget).entries());
        const result = await authApi("/api/register-company", { ...fields, username, password });
        sessionStorage.removeItem("workspaceContractor");
        setCompanyId(result.companyId);
        const url = new URL(window.location.href);
        url.searchParams.set("company", result.companyId);
        url.searchParams.set("portal", "contractor");
        window.history.replaceState({}, "", url);
        setView("contractor");
        await authApi("/api/login", { username, password, companyId: result.companyId, portal: "contractor" });
        setPassword(""); setConfirm("");
        await reload();
      } else {
        sessionStorage.removeItem("workspaceContractor");
        await authApi("/api/login", { username, password, companyId, portal: view });
        if (companyId) {
          const url = new URL(window.location.href); url.searchParams.set("company", companyId);
          window.history.replaceState({}, "", url);
        }
        setPassword(""); await reload();
      }
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  function signOut() {
    void authApi("/api/logout", {}).then(() => {
      sessionStorage.removeItem("workspaceContractor");
      const next = session?.role === "WORKER" ? "worker" : "contractor";
      setSession(null); setPassword(""); setConfirm(""); setError(""); navigate(next);
    }).catch(e => setError(String(e)));
  }
  if (loading) return <div className="auth-loading">Loading workspace…</div>;
  if (session && !session.mustChange && view !== "reset") return <>{children(session, signOut)}</>;
  const worker = session ? session.role === "WORKER" : view === "worker";
  const wt = (en: string, hi: string, pa: string) => i18n.language === "hi" ? hi : i18n.language === "pa" ? pa : en;
  const register = !session && view === "register";
  return <div className="auth-screen">
    <header className="auth-top"><div className="auth-brand"><span className="auth-mark">W</span><strong>Workforce</strong></div>
      {worker ? <select aria-label="Language" value={i18n.language} onChange={e => void i18n.changeLanguage(e.target.value)}>
        <option value="en">English</option><option value="hi">हिंदी</option><option value="pa">ਪੰਜਾਬੀ</option>
      </select> : <span>Workforce workspace</span>}</header>
    <div className="auth-content">
      <section className="auth-intro"><div className="auth-intro-mark" aria-hidden="true">W</div>
        <div className="eyebrow">WORKFORCE</div>
        <h1>{worker ? wt("Your work, in one place.", "आपका काम, एक जगह", "ਤੁਹਾਡਾ ਕੰਮ, ਇੱਕ ਥਾਂ") : "Manage your workforce."}</h1>
        <p>{worker ? wt("Check attendance, payments and your pay details.", "हाजिरी, भुगतान और वेतन देखें।", "ਹਾਜ਼ਰੀ, ਭੁਗਤਾਨ ਅਤੇ ਤਨਖਾਹ ਵੇਖੋ।") : "Manage workers, attendance and payroll from your company workspace."}</p>
        <div className="auth-intro-list">{(worker ? ["View your attendance", "Check recorded payments", "Ask about your pay"] :
          ["Record daily attendance", "Review company payroll", "Manage worker access"]).map(s => <div key={s}><span>✓</span>{s}</div>)}</div>
      </section>
      <main className="auth-panel">
        {view === "forgot" || view === "reset" ? <RecoveryForm token={resetToken} companyId={companyId} onBack={() => {
          if (view === "reset" && session) {
            void authApi("/api/logout", {}).catch(() => {}).finally(() => { setSession(null); navigate("contractor"); });
          } else navigate("contractor");
        }} /> : !session && view === "choose" ? <>
          <div className="eyebrow">SIGN IN</div><h2>Choose your portal</h2>
          <p>Select the portal for your account.</p>
          <div className="auth-choices">
            <button onClick={() => navigate("contractor")}><span className="auth-choice-icon">▦</span><span><strong>Company and contractor portal</strong><small>Attendance, workers and payroll</small></span><b>→</b></button>
            <button onClick={() => navigate("worker")}><span className="auth-choice-icon">♙</span><span><strong>Worker portal</strong><small>Your attendance and payments</small></span><b>→</b></button>
          </div>
          <div className="auth-footer">New company? <button onClick={() => navigate("register")}>Register company</button></div>
          <div className="auth-footer"><a href="/?portal=plans">View subscription plans</a></div>
          <div className="auth-footer"><a href="/?portal=platform">Platform administrator</a></div>
        </> : <>
          {!session && <button className="auth-back" onClick={() => navigate("choose")}>← {worker ? wt("Choose portal", "पोर्टल चुनें", "ਪੋਰਟਲ ਚੁਣੋ") : "Choose portal"}</button>}
          <div className="eyebrow">{session ? "FIRST SIGN IN" : register ? "COMPANY REGISTRATION" : worker ? "WORKER PORTAL" : "CONTRACTOR PORTAL"}</div>
          <h2>{session ? (worker ? wt("Set your new PIN", "नया PIN बनाएं", "ਨਵਾਂ PIN ਬਣਾਓ") : "Set your new password") : register ? "Register your company" : worker ? wt("Worker sign in", "कर्मचारी लॉगिन", "ਕਰਮਚਾਰੀ ਲੌਗਇਨ") : "Contractor sign in"}</h2>
          <p>{session ? "Replace your temporary credential to continue." : register ? "Create your company workspace and administrator account." :
            worker ? wt("Use the username and PIN provided by your contractor.", "ठेकेदार से मिला यूज़रनेम और PIN डालें।", "ਠੇਕੇਦਾਰ ਤੋਂ ਮਿਲਿਆ ਯੂਜ਼ਰਨੇਮ ਅਤੇ PIN ਪਾਓ।") : "Sign in with your company administrator or contractor account."}</p>
          <form className="auth-form" onSubmit={e => void submit(e)}>
            {register && <>
              <label>Company name<input name="name" autoComplete="organization" required maxLength={150} /></label>
              <div className="auth-form-grid"><label>State<input name="state" required maxLength={100} /></label>
                <label>Sector<input name="sector" placeholder="Construction" required maxLength={100} /></label></div>
              <label>Recovery email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            </>}
            {!session && !register && <label>{worker ? wt("Company name or ID", "कंपनी का नाम या ID", "ਕੰਪਨੀ ਦਾ ਨਾਮ ਜਾਂ ID") : "Company name or ID"} <small>{worker ? wt("Use your company name or the ID shared by your company.", "कंपनी का नाम या कंपनी से मिली ID डालें।", "ਕੰਪਨੀ ਦਾ ਨਾਮ ਜਾਂ ਕੰਪਨੀ ਤੋਂ ਮਿਲੀ ID ਪਾਓ।") : "Enter your company name, or its ID if the name is shared by multiple companies."}</small>
              <input value={companyId} onChange={e => setCompanyId(e.target.value.trim())} placeholder="Company name or ID" autoComplete="organization" required /></label>}
            {!session && <label>{worker ? wt("Worker username", "कर्मचारी यूज़रनेम", "ਕਰਮਚਾਰੀ ਯੂਜ਼ਰਨੇਮ") : "Username"}<input autoComplete="username" value={username}
              onChange={e => setUsername(e.target.value)} required maxLength={100} /></label>}
            <label>{worker ? "PIN" : "Password"}<input type="password" inputMode={worker ? "numeric" : undefined}
              autoComplete={session || register ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)}
              minLength={session || register ? (worker ? 6 : 10) : undefined} maxLength={worker ? 12 : 128} required /></label>
            {(session || register) && <label>Confirm {worker ? "PIN" : "password"}<input type="password" inputMode={worker ? "numeric" : undefined}
              autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} required /></label>}
            {error && <p className="alert error" role="alert">{error}</p>}
            {notice && <p className="alert success" role="status">{notice}</p>}
            <button className="primary" disabled={busy}>{busy ? "…" : session ? (worker ? wt("Save and continue", "सहेजें और आगे बढ़ें", "ਸੰਭਾਲੋ ਅਤੇ ਅੱਗੇ ਵਧੋ") : "Save and continue") :
              register ? "Create company" : worker ? wt("Sign in", "लॉगिन करें", "ਲੌਗਇਨ ਕਰੋ") : "Sign in"}</button>
          </form>
          {!session && <div className="auth-footer">{register ? <>Already registered? <button onClick={() => navigate("contractor")}>Sign in</button></> :
            worker ? <>Need a PIN? Ask your contractor to reset it.</> : <>
              <button onClick={() => navigate("forgot")}>Forgot password?</button> · New company? <button onClick={() => navigate("register")}>Register company</button></>}</div>}
          {session?.mustChange && <button className="auth-back" onClick={signOut}>Sign out</button>}
        </>}
      </main>
    </div>
  </div>;
}
