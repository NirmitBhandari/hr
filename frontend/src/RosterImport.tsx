import { useState } from "react";
type Sheet = { name: string; headers?: { row: number; column: string; text: string }[] };
type Mapping = { sheet: string; firstRow: number; nameColumn: string; codeColumn?: string };
type Plan = { rows: { row: number; code: string; name: string; action: string }[]; errors: string[]; fingerprint: string };
function detectRoster(sheet: Sheet): Mapping | null {
  const name = sheet.headers?.find(h => /^(worker\s*name|employee\s*name|name|name of (worker|employee)|empl\.?\s*name)$/i.test(h.text));
  if (!name) return null;
  const code = sheet.headers?.find(h => h.row === name.row && /^(worker\s*(id|code|no\.?|number)|employee\s*(id|code|no\.?|number)|id|code)$/i.test(h.text));
  return { sheet: sheet.name, firstRow: name.row + 1, nameColumn: name.column, codeColumn: code?.column };
}
export function RosterImport({ file, sheets, initial, api, onDone }: { file: string; sheets: Sheet[]; initial: Mapping;
  api: (path: string, body?: unknown) => Promise<any>; onDone: () => void }) {
  const [mapping, setMapping] = useState(() => initial.nameColumn ? initial : sheets.map(detectRoster).find(m => m !== null) ?? initial);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  function change(next: Mapping) { setMapping(next); setPlan(null); setConfirmed(false); setError(""); }
  async function preview() {
    setBusy(true); setError(""); setPlan(null); setConfirmed(false);
    try { setPlan(await api("/api/company-setup/roster-preview", { file, mapping })); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function save() {
    if (!plan || !confirmed) return;
    setBusy(true); setError("");
    try { await api("/api/company-setup/roster-import", { file, mapping, fingerprint: plan.fingerprint }); onDone(); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  return <div className="roster-import-only">
    <p>Use this only if you want to add names and IDs without importing attendance or pay. For a normal payroll workbook, use the main review above; it reads the attendance and salary sheets together.</p>
    <div className="wizard-fields">
      <label>Worksheet<select value={mapping.sheet} onChange={e => {
        const sheet = sheets.find(s => s.name === e.target.value);
        change((sheet && detectRoster(sheet)) ?? { sheet: e.target.value, firstRow: 2, nameColumn: "", codeColumn: "" });
      }}>
        {sheets.map(s => <option key={s.name}>{s.name}</option>)}</select></label>
      <label>First worker row<input type="number" min="1" max="10000" value={mapping.firstRow} onChange={e => change({ ...mapping, firstRow: Number(e.target.value) })} /></label>
      <label>Worker name column<input value={mapping.nameColumn} placeholder="e.g. B" onChange={e => change({ ...mapping, nameColumn: e.target.value.toUpperCase() })} /></label>
      <label>Worker ID column (optional)<input value={mapping.codeColumn ?? ""} placeholder="Generate IDs" onChange={e => change({ ...mapping, codeColumn: e.target.value.toUpperCase() })} /></label>
    </div><button className="outline" disabled={busy || !mapping.nameColumn} onClick={() => void preview()}>Preview worker list</button>
    {plan && <><p>{plan.rows.filter(r => r.action === "CREATE").length} new workers · {plan.rows.filter(r => r.action === "EXISTING").length} already present</p>
      {plan.errors.map((e, i) => <p className="alert error" key={i}>{e}</p>)}
      <details><summary>Review workers</summary><div className="table-wrap"><table><thead><tr><th>Row</th><th>ID</th><th>Name</th><th>Action</th></tr></thead>
        <tbody>{plan.rows.map(r => <tr key={r.row}><td>{r.row}</td><td>{r.code}</td><td>{r.name}</td><td>{r.action}</td></tr>)}</tbody></table></div></details>
      <label className="wizard-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> I reviewed this worker list</label>
      <button className="primary" disabled={busy || !confirmed || !!plan.errors.length} onClick={() => void save()}>Import workers</button></>}
    {error && <p className="alert error">{error}</p>}
  </div>;
}
