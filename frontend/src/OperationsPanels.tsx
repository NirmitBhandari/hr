import React, { useEffect, useState } from "react";
type Api = (path: string, body?: unknown) => Promise<any>;
type Worker = { id: string; code: string; name: string; payable: string | null; paid: string; due: string | null };
type Advance = { id: string; worker: { id: string; name: string; workerCode: string }; day: string; amount: string; remaining: string;
  reason: string; settlements: { id: string; month: string; amount: string; mode: string; reason: string }[] };
const cash = (n: string | null) => n === null ? "Unavailable" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(n));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export function Reconciliation({ api, workers, month, refresh }: { api: Api; workers: Worker[]; month: string; refresh: () => void }) {
  const [list, setList] = useState<Advance[]>([]);
  const [mode, setMode] = useState<"advance" | "settle" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [advanceId, setAdvanceId] = useState("");
  const [treatment, setTreatment] = useState("");
  const [evidence, setEvidence] = useState<{ available: boolean; allocated: string; columns: { column: string; label: string; amount: string }[] } | null>(null);
  async function load() { setList(await api("/api/advances")); }
  useEffect(() => { void load().catch(e => setError(String(e))); }, []);
  useEffect(() => {
    const worker = list.find(a => a.id === advanceId)?.worker; setEvidence(null);
    if (!worker) return;
    let active = true;
    void api(`/api/advance-evidence?workerId=${worker.id}&month=${month}`).then(r => { if (active) setEvidence(r); })
      .catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [advanceId, month, list]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setNotice(""); setBusy(true);
    const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      await api(mode === "advance" ? "/api/advances" : "/api/advance-settlements", { ...form, month });
      setMode(null); setAdvanceId(""); setTreatment(""); setNotice(mode === "advance" ? "Advance recorded." : "Advance allocation recorded.");
      await load(); refresh();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return <>
    <section className="card settings"><div className="card-head"><div><h2>Monthly reconciliation</h2><p>Balances for {month}</p></div></div>
      {!workers.length ? <p className="empty">Add workers to begin recording payments and advances.</p> :
        <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Payable</th><th>Paid / credited</th><th>Balance</th></tr></thead>
          <tbody>{workers.map(w => <tr key={w.id}><td>{w.name} · {w.code}</td><td>{cash(w.payable)}</td><td>{cash(w.paid)}</td><td>{cash(w.due)}</td></tr>)}</tbody></table></div>}
    </section>
    <section className="card settings"><div className="card-head"><div><h2>Advances</h2><p>Record advances and allocate them to a wage month.</p></div>
      <button className="primary" disabled={!workers.length} onClick={() => { setMode("advance"); setError(""); }}>Record advance</button></div>
      {notice && <p className="alert success">{notice}</p>}{error && <p className="alert error">{error}</p>}
      {mode && <form className="worker-form" onSubmit={e => void submit(e)}>
        {mode === "advance" ? <>
          <label>Worker<select name="workerId" required><option value="">Select worker</option>{workers.map(w => <option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select></label>
          <label>Advance date<input type="date" name="day" defaultValue={today()} required /></label>
        </> : <>
          <label>Advance<select name="advanceId" required value={advanceId} onChange={e => { setAdvanceId(e.target.value); setTreatment(""); }}><option value="">Select advance</option>
            {list.filter(a => Number(a.remaining) > 0).map(a => <option key={a.id} value={a.id}>{a.worker.name} · {cash(a.remaining)} left · {a.day}</option>)}</select></label>
          {evidence && <p>{evidence.available ? `Payroll advance columns: ${evidence.columns.map(c => `${c.label} ${cash(c.amount)}`).join(", ") || "None identified"}. Already allocated ${cash(evidence.allocated)}.` : "Approve this month’s payroll first."}</p>}
          <label>Accounting treatment<select name="mode" required value={treatment} onChange={e => setTreatment(e.target.value)}><option value="">Choose treatment</option>
            <option value="PAYROLL_INCLUDED">Already deducted in payroll</option><option value="PAYMENT_CREDIT">Credit against payable</option></select></label>
          {treatment === "PAYROLL_INCLUDED" && <label>Deduction column<select name="evidenceColumn" required><option value="">Select column</option>
            {evidence?.columns.map(c => <option key={c.column} value={c.column}>{c.label} · {cash(c.amount)}</option>)}</select></label>}
          <label><input name="reviewed" type="checkbox" required /> I checked whether this advance is already deducted</label>
          <small>A payment credit reduces the balance due. Allocate identified payroll deductions first.</small>
        </>}
        <label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required /></label>
        <label>Reason<input name="reason" maxLength={1000} required /></label>
        <button className="primary" disabled={busy}>Save</button><button type="button" className="outline" onClick={() => setMode(null)}>Cancel</button>
      </form>}
      {!list.length ? <p className="empty">No advances recorded.</p> : <>
        <button className="outline" disabled={!list.some(a => Number(a.remaining) > 0)} onClick={() => setMode("settle")}>Allocate advance</button>
        {list.map(a => <div className="setting-line" key={a.id}><div><strong>{a.worker.name} · {a.worker.workerCode}</strong>
          <small>{a.day} · {cash(a.amount)} · {a.reason}</small>
          {a.settlements.map(s => <div key={s.id}><small>{s.month} · {cash(s.amount)} · {s.mode === "PAYROLL_INCLUDED" ? "In payroll" : "Payment credit"}</small>
            <button className="outline" onClick={() => {
              const reason = window.prompt("Reason for reversing this allocation");
              if (reason?.trim() && window.confirm("Reverse this allocation?")) void api(`/api/advance-settlements/${s.id}/reverse`, { reason })
                .then(async () => { await load(); refresh(); setNotice("Allocation reversed."); }).catch(e => setError(String(e)));
            }}>Reverse allocation</button></div>)}</div>
          <strong>{cash(a.remaining)} unallocated</strong></div>)}</>}
    </section>
  </>;
}
export function ImportHistory({ api, refresh }: { api: Api; refresh: () => void }) {
  type Entry = { id: string; name: string; month: string; importedAt: string; historyId: string | null; changes: number | null; restoredAt: string | null };
  const [list, setList] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  async function load() { setList(await api("/api/import-history")); }
  useEffect(() => { void load().catch(e => setError(String(e))); }, []);
  async function restore(e: React.FormEvent) {
    e.preventDefault(); setError("");
    try {
      const r = await api("/api/import-history/" + selected + "/restore", { reason });
      setNotice("Restored " + r.restored + " attendance entries. Workers and source files remain."); setSelected(""); setReason(""); await load(); refresh();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  return <section className="card settings"><h2>Excel import history</h2><p>Review previous company workbooks and restore unchanged attendance from newer imports.</p>
    {error && <p className="alert error">{error}</p>}{notice && <p className="alert success">{notice}</p>}
    {!list.length && <p className="empty">No workbooks have been imported yet.</p>}
    {list.map(a => <div className="setting-line" key={a.id}><div><strong>{a.name} · {a.month}</strong>
      <small>Imported {a.importedAt.slice(0, 10)} · {a.changes === null ? "Earlier import" : a.changes + " attendance changes"}</small>
      {a.restoredAt && <small>Attendance restored</small>}</div>
      {a.historyId && !a.restoredAt && <button className="outline" onClick={() => { setSelected(a.historyId!); setReason(""); }}>Restore attendance</button>}
    </div>)}
    {selected && <form className="worker-form" onSubmit={e => void restore(e)}>
      <p>This restores attendance only. Worker records and the saved Excel template remain. Changed attendance blocks restoration.</p>
      <label>Reason<input required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className="primary">Confirm restore</button><button type="button" className="outline" onClick={() => setSelected("")}>Cancel</button></form>}
  </section>;
}
export function Reports({ month }: { month: string }) {
  return <section className="card settings"><h2>Company reports</h2><p>Download the selected month’s payroll, attendance and payment records in one Excel workbook.</p>
    <a className="primary" href={"/api/reports/monthly?month=" + month + (sessionStorage.getItem("workspaceContractor") ? "&contractorId=" + encodeURIComponent(sessionStorage.getItem("workspaceContractor")!) : "")}>Download {month} report</a></section>;
}

export function ActivityLog({ api }: { api: Api }) {
  type Event = { id: string; actor: string; role: string; contractor: string; action: string; entity: string;
    entityId: string; reason: string; before: unknown; after: unknown; createdAt: string };
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState("");
  useEffect(() => { void api("/api/activity").then(setEvents).catch(e => setError(String(e))); }, []);
  const changes = (event: Event) => {
    const before = event.before && typeof event.before === "object" && !Array.isArray(event.before) ? event.before as Record<string, unknown> : {};
    const after = event.after && typeof event.after === "object" && !Array.isArray(event.after) ? event.after as Record<string, unknown> : {};
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key =>
      JSON.stringify(before[key]) !== JSON.stringify(after[key]) && !/id|companyid|workerid|contractorid|createdat|updatedat/i.test(key));
    return keys.map(key => ({ key, from: before[key], to: after[key] }));
  };
  return <section className="card settings"><div className="card-head"><div><h2>Company activity</h2>
    <p>Who changed records, what changed, and when. Times are shown in India Standard Time.</p></div></div>
    {error && <p className="alert error">{error}</p>}
    {!error && !events.length && <p className="empty">No recorded activity yet.</p>}
    {events.map(event => <article className="setting-line" key={event.id} style={{ alignItems: "flex-start" }}>
      <div><strong>{event.actor}</strong><small>{event.role || "Unknown role"}{event.contractor ? ` · ${event.contractor}` : ""}</small>
        <p><strong>{event.action.replaceAll("_", " ")} · {event.entity}</strong> · {event.reason}</p>
        <small>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(event.createdAt))}</small>
        {changes(event).length > 0 && <details><summary>See changed values</summary>{changes(event).map(change => <small key={change.key}>
          {change.key}: {change.from === undefined ? "(empty)" : String(change.from)} → {change.to === undefined ? "(empty)" : String(change.to)}
        </small>)}</details>}
      </div></article>)}
  </section>;
}
