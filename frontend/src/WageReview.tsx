import React, { useEffect, useState } from "react";
type Floor = { id: string; state: string | null; sector: string; category: string; basis: string; amount: string; startsOn: string; source: string };
export function WageReview({ api, month }: { api: (path: string, body?: unknown) => Promise<any>; month: string }) {
  const [floors, setFloors] = useState<Floor[]>([]);
  const [check, setCheck] = useState<{ unchecked: number; below: string[] } | null>(null);
  const [error, setError] = useState("");
  async function load() { setFloors(await api("/api/wage-floors")); setCheck(await api("/api/wage-floor-check?month=" + month)); }
  useEffect(() => { void load().catch(e => setError(String(e))); }, [month]);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; setError("");
    try { await api("/api/wage-floors", Object.fromEntries(new FormData(form))); form.reset(); await load(); }
    catch (err) { setError(String(err)); }
  }
  return <section className="card settings"><h2>Wage floor references</h2>
    <p>Enter verified company-applicable rates and sources. Comparisons require matching state, sector, category and rate basis.</p>
    {check && <p className="alert">{check.below.length} workers below a configured comparable floor · {check.unchecked} workers without a complete comparable reference.</p>}
    {check?.below.length ? <details><summary>Workers to review</summary>{check.below.join(", ")}</details> : null}
    <details><summary>Add a verified reference</summary><form className="worker-form" onSubmit={e => void save(e)}>
      <label>State<input name="state" required /></label><label>Sector<input name="sector" required /></label>
      <label>Worker category<input name="category" required /></label>
      <label>Basis<select name="basis"><option value="HOURLY">Hourly</option><option value="DAILY">Daily</option><option value="MONTHLY">Monthly</option></select></label>
      <label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required /></label>
      <label>Effective date<input name="startsOn" type="date" defaultValue={month + "-01"} required /></label>
      <label>Source and reference<input name="source" required maxLength={300} /></label>
      <label><input type="checkbox" name="reviewed" required /> I verified this reference and its applicability</label>
      <button className="primary">Save reference</button></form></details>
    {floors.map(f => <div className="setting-line" key={f.id}><span>{f.state} · {f.sector} · {f.category}<small>{f.basis} · ₹{f.amount} · From {f.startsOn.slice(0, 10)} · {f.source}</small></span></div>)}
    {error && <p className="alert error">{error}</p>}
  </section>;
}
