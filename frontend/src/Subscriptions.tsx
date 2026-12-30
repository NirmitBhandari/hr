import React, { useEffect, useState } from "react";
import { requestJson } from "./http.js";

type Plan = { id: string; name: string; workerLimit: number; contractorLimit: number; monthlyPrice: string | null; yearlyPrice: string | null; active: boolean };
type Subscription = { planId: string; cycle: string; status: string; periodStart: string; periodEnd: string; plan: Plan };
type Company = { id: string; name: string; state: string; sector: string; subscription: Subscription | null; _count: { workers: number; contractors: number } };
type Payment = { id: string; amount: string; reference: string; cycle: string; paidOn: string; periodEnd: string; company?: { name: string } };
type Request = { id: string; cycle: string; status: string; plan: Plan; company?: { name: string } };
type Feedback = { id: string; category: string; message: string; status: string; resolution: string | null; createdAt: string; company?: { name: string } };
const price = (value: string | null) => value === null ? "Contact for price" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value));
const date = (value: string) => value.slice(0, 10);
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export function PublicPlans() {
  const [plans, setPlans] = useState<Omit<Plan, "active">[]>([]);
  const [cycle, setCycle] = useState("MONTHLY");
  const [error, setError] = useState("");
  useEffect(() => { void requestJson("/api/public/plans").then(setPlans).catch(e => setError(errorText(e))); }, []);
  return <div className="auth-screen"><header className="auth-top"><div className="auth-brand"><span className="auth-mark">W</span><strong>Workforce</strong></div>
    <a href="/">Sign in</a></header><main style={{ maxWidth: 900, margin: "24px auto", padding: 16 }}>
      <section className="card settings"><h1>Company subscription plans</h1><p>Choose a plan for your company and its contractor workspaces.</p>
        <label>Billing cycle<select value={cycle} onChange={e => setCycle(e.target.value)}><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></label>
      </section>
      {plans.map(p => <section className="card settings" key={p.id}><h2>{p.name}</h2>
        <strong>{price(cycle === "MONTHLY" ? p.monthlyPrice : p.yearlyPrice)}</strong>
        <p>Up to {p.workerLimit} workers and {p.contractorLimit} contractors.</p></section>)}
      {error && <p className="alert error">{error}</p>}
      <a className="primary" href="/?portal=register">Register company</a>
    </main></div>;
}

export function CompanyBilling() {
  const [data, setData] = useState<{ status: string; sub: Subscription | null; plans: Plan[]; payments: Payment[]; requests: Request[]; usage: { workers: number; contractors: number }; demoUnlimitedWorkers?: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [cycle, setCycle] = useState("MONTHLY");
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  async function load() { setData(await requestJson("/api/subscription")); }
  useEffect(() => { void load().catch(e => setError(errorText(e))); }, []);
  useEffect(() => { void requestJson("/api/subscription/feedback").then(setFeedback).catch(e => setError(errorText(e))); }, []);
  async function sendFeedback(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; setError("");
    try { await requestJson("/api/subscription/feedback", Object.fromEntries(new FormData(form))); form.reset();
      setFeedback(await requestJson("/api/subscription/feedback")); setMessage("Feedback submitted."); }
    catch (err) { setError(errorText(err)); }
  }
  async function request(planId: string) {
    setError(""); setMessage("");
    try { await requestJson("/api/subscription/request", { planId, cycle }); await load(); setMessage("Plan request submitted for review."); }
    catch (e) { setError(errorText(e)); }
  }
  return <div className="account-hub">
    <section className="card settings"><h2>Company subscription</h2>
      {!data ? <p>Loading subscription…</p> : <>
        <div className="setting-line"><strong>{data.sub?.plan.name ?? "No plan"}</strong><span className="category-tag">{data.status}</span></div>
        {data.sub && <p>{data.sub.cycle.toLowerCase()} · Until {date(data.sub.periodEnd)}</p>}
        <div className="setting-line"><span>Workers</span><strong>{data.usage.workers} / {data.demoUnlimitedWorkers ? "Unlimited (demo)" : data.sub?.plan.workerLimit ?? "—"}</strong></div>
        <div className="setting-line"><span>Contractors</span><strong>{data.usage.contractors} / {data.sub?.plan.contractorLimit ?? "—"}</strong></div>
      </>}
    </section>
    {data && <><section className="card settings"><h2>Request a plan</h2><p>Requests are reviewed by the platform administrator.</p>
      <label>Billing cycle<select value={cycle} onChange={e => setCycle(e.target.value)}><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></label>
      {data.plans.map(p => <div className="setting-line" key={p.id}><span><strong>{p.name}</strong><small> · {p.workerLimit} workers · {p.contractorLimit} contractors</small></span>
        <strong>{price(cycle === "MONTHLY" ? p.monthlyPrice : p.yearlyPrice)}</strong>
        <button className="outline" onClick={() => void request(p.id)}>Request</button></div>)}
      {data.requests.filter(r => r.status === "PENDING").map((r, i) => <p key={i}>Pending · {r.plan.name} · {r.cycle.toLowerCase()}</p>)}
    </section>
    <section className="card settings"><h2>Billing history</h2>{data.payments.length ? data.payments.map(p =>
      <div className="setting-line" key={p.id}><span>{date(p.paidOn)} · {p.reference}</span><strong>{price(p.amount)}</strong></div>) : <p>No subscription payments recorded.</p>}</section></>}
    <section className="card settings"><h2>Pilot feedback</h2><p>Report a problem to the platform team. Avoid including worker personal details.</p>
      <form className="worker-form" onSubmit={e => void sendFeedback(e)}>
        <label>Category<select name="category"><option value="PAYROLL">Payroll</option><option value="IMPORT">Excel import</option>
          <option value="ATTENDANCE">Attendance</option><option value="PAYMENTS">Payments</option><option value="OTHER">Other</option></select></label>
        <label>What happened?<textarea name="message" required maxLength={2000} /></label><button className="primary">Submit feedback</button>
      </form>{feedback.map(f => <div className="setting-line" key={f.id}><span>{f.category} · {f.message}{f.resolution && <small> · {f.resolution}</small>}</span><strong>{f.status}</strong></div>)}
    </section>
    {message && <p className="alert success">{message}</p>}{error && <p className="alert error">{error}</p>}
  </div>;
}

export function ContractorWorkspaces({ onSelect }: { onSelect: (id: string) => void }) {
  const [items, setItems] = useState<{ id: string; name: string; _count: { workers: number } }[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function load() { setItems(await requestJson("/api/contractors")); }
  useEffect(() => { void load().catch(e => setError(errorText(e))); }, []);
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; setError(""); setMessage("");
    try { const r = await requestJson("/api/contractors", Object.fromEntries(new FormData(form))); form.reset();
      setMessage(r.username + " · Temporary password: " + r.temporary); await load(); } catch (err) { setError(errorText(err)); }
  }
  async function login(id: string) {
    const username = window.prompt("Contractor username"); if (!username) return;
    try { const r = await requestJson("/api/accounts", { username, role: "CONTRACTOR", contractorId: id });
      setMessage(r.username + " · Temporary password: " + r.temporary); } catch (e) { setError(errorText(e)); }
  }
  return <section className="card settings"><h2>Contractor workspaces</h2><p>Choose a workspace or add a contractor within this company.</p>
    {items.map(c => <div className="setting-line" key={c.id}><span><strong>{c.name}</strong><small> · {c._count.workers} workers</small></span>
      <button className="outline" onClick={() => onSelect(c.id)}>Open workspace</button>
      <button className="outline" onClick={() => void login(c.id)}>Create login</button></div>)}
    <details><summary>Add contractor</summary><form className="worker-form" onSubmit={e => void create(e)}>
      <label>Contractor name<input name="name" required maxLength={150} /></label>
      <label>Login username<input name="username" required minLength={3} maxLength={100} /></label>
      <button className="primary">Create contractor</button></form></details>
    {message && <p className="alert success">{message} <button onClick={() => setMessage("")}>Dismiss</button></p>}
    {error && <p className="alert error">{error}</p>}
  </section>;
}

export function CompanyOverview({ month, onSelect }: { month: string; onSelect: (id: string) => void }) {
  const [rows, setRows] = useState<{ id: string; name: string; workers: number; earned: string; paid: string; due: string; missingPayroll: number }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void requestJson("/api/company-overview?month=" + encodeURIComponent(month)).then(r => { if (active) setRows(r.contractors); })
      .catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [month]);
  return <section className="card settings"><h2>Company contractors</h2><p>Workforce and payroll for the selected month.</p>
    {error && <p className="alert error">{error}</p>}
    {!rows && !error && <p>Loading company overview…</p>}
    {rows?.map(r => <div className="setting-line" key={r.id}><span><strong>{r.name}</strong>
      <small> · {r.workers} workers · Gross {price(r.earned)} · Paid {price(r.paid)} · Due {price(r.due)}</small>
      {r.missingPayroll > 0 && <small> · {r.missingPayroll} without payroll</small>}</span>
      <button className="outline" onClick={() => onSelect(r.id)}>Open workspace</button></div>)}
  </section>;
}

export function PlatformConsole() {
  const [signedIn, setSignedIn] = useState(false);
  const [data, setData] = useState<{ plans: Plan[]; companies: Company[]; requests: Request[]; payments: Payment[]; feedback: Feedback[] } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load() { const r = await requestJson("/api/platform/overview"); setData(r); setSignedIn(true); }
  useEffect(() => { void load().catch(() => setSignedIn(false)); }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault(); const form = e.currentTarget; setError(""); setNotice("");
    try { await requestJson(path, Object.fromEntries(new FormData(form))); await load(); setNotice("Saved."); }
    catch (err) { setError(errorText(err)); }
  }
  async function suspend(id: string) {
    if (!window.confirm("Suspend this company's subscription?")) return;
    try { await requestJson("/api/platform/suspend", { companyId: id }); await load(); setNotice("Subscription suspended."); }
    catch (e) { setError(errorText(e)); }
  }
  return <div className="auth-screen"><header className="auth-top"><div className="auth-brand"><span className="auth-mark">W</span><strong>Workforce Platform</strong></div>
    <a href="/">Company portal</a></header>
    <main style={{ maxWidth: 1050, margin: "24px auto", padding: 16 }}>
    {!signedIn ? <section className="card settings"><h1>Platform administrator</h1><form className="worker-form" onSubmit={e => void submit(e, "/api/platform/login")}>
      <label>Username<input name="username" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label><button className="primary">Sign in</button>
    </form></section> : data && <>
      <div className="card-head"><div><h1>Platform dashboard</h1><p>Companies, plans and subscription payments.</p></div>
        <button className="outline" onClick={() => { void requestJson("/api/platform/logout", {}).then(() => { setSignedIn(false); setData(null); }); }}>Sign out</button></div>
      <section className="card settings"><div className="detail-stats">
        <div><small>Companies</small><strong>{data.companies.length}</strong></div>
        <div><small>Active subscriptions</small><strong>{data.companies.filter(c => c.subscription?.status === "ACTIVE").length}</strong></div>
        <div><small>Payments recorded</small><strong>{price(String(data.payments.reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0) / 100))}</strong></div>
      </div></section>
      <section className="card settings"><h2>Companies</h2>{data.companies.map(c => <div className="setting-line" key={c.id}>
        <span><strong>{c.name}</strong><small> · {c._count.workers} workers · {c._count.contractors} contractors</small></span>
        <span>{c.subscription ? c.subscription.plan.name + " · " + c.subscription.status + " · " + date(c.subscription.periodEnd) : "Unassigned"}</span>
        <button className="outline" onClick={() => void suspend(c.id)}>Suspend</button></div>)}</section>
      <section className="card settings"><h2>Start a 90-day pilot</h2><p>Give a selected company free access within the chosen plan limits.</p>
        <form className="worker-form" onSubmit={e => { if (window.confirm("Start this company’s 90-day pilot?")) void submit(e, "/api/platform/pilot"); else e.preventDefault(); }}>
          <label>Company<select name="companyId" required>{data.companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Plan limits<select name="planId" required>{data.plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <button className="primary">Start free pilot</button>
        </form></section>
      <section className="card settings"><h2>Pilot feedback</h2>{data.feedback.length ? data.feedback.map(f => <div className="setting-line" key={f.id}>
        <div><strong>{f.company?.name} · {f.category}</strong><p>{f.message}</p>{f.resolution && <p>{f.resolution}</p>}</div>
        {f.status === "OPEN" ? <button className="outline" onClick={() => { const resolution = window.prompt("Resolution note");
          if (resolution?.trim()) void requestJson(`/api/platform/feedback/${f.id}/resolve`, { resolution }).then(load).catch(e => setError(errorText(e))); }}>Resolve</button> : <strong>{f.status}</strong>}
      </div>) : <p>No feedback yet.</p>}</section>
      <section className="card settings"><h2>Record subscription payment</h2><p>Record a payment received outside the app and activate or renew the selected plan.</p>
        <form className="worker-form" onSubmit={e => void submit(e, "/api/platform/payments")}>
          <label>Company<select name="companyId" required>{data.companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Plan<select name="planId" required>{data.plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Cycle<select name="cycle"><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></label>
          <label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required /></label>
          <label>Payment reference<input name="reference" required maxLength={150} /></label><button className="primary">Record payment</button>
        </form></section>
      <section className="card settings"><h2>Plan requests</h2>{data.requests.length ? data.requests.map(r => <div className="setting-line" key={r.id}>
        <span>{r.company?.name} · {r.plan.name} · {r.cycle}</span><strong>{r.status}</strong></div>) : <p>No requests yet.</p>}</section>
      <section className="card settings"><h2>Plans</h2>{data.plans.map(p => <details key={p.id}><summary>{p.name}</summary>
        <form className="worker-form" onSubmit={e => void submit(e, "/api/platform/plans")}>
          <input type="hidden" name="id" value={p.id} /><label>Name<input name="name" defaultValue={p.name} required /></label>
          <label>Worker limit<input name="workerLimit" type="number" min="1" defaultValue={p.workerLimit} required /></label>
          <label>Contractor limit<input name="contractorLimit" type="number" min="1" defaultValue={p.contractorLimit} required /></label>
          <label>Monthly price (₹)<input name="monthlyPrice" type="number" min="0" step=".01" defaultValue={p.monthlyPrice ?? ""} /></label>
          <label>Yearly price (₹)<input name="yearlyPrice" type="number" min="0" step=".01" defaultValue={p.yearlyPrice ?? ""} /></label>
          <label>Availability<select name="active" defaultValue={String(p.active)}><option value="true">Available</option><option value="false">Hidden</option></select></label>
          <button className="primary">Save plan</button>
        </form></details>)}
        <details><summary>Add plan</summary><form className="worker-form" onSubmit={e => void submit(e, "/api/platform/plans")}>
          <label>Name<input name="name" required maxLength={80} /></label>
          <label>Worker limit<input name="workerLimit" type="number" min="1" required /></label>
          <label>Contractor limit<input name="contractorLimit" type="number" min="1" required /></label>
          <label>Monthly price (₹)<input name="monthlyPrice" type="number" min="0" step=".01" /></label>
          <label>Yearly price (₹)<input name="yearlyPrice" type="number" min="0" step=".01" /></label>
          <button className="primary">Create plan</button></form></details>
      </section>
      <section className="card settings"><h2>Payment history</h2>{data.payments.map(p => <div className="setting-line" key={p.id}>
        <span>{p.company?.name} · {p.reference}</span><strong>{price(p.amount)}</strong></div>)}</section>
    </>}
    {notice && <p className="alert success">{notice}</p>}{error && <p className="alert error">{error}</p>}
    </main></div>;
}
