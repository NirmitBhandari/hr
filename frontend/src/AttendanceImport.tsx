import { useState } from "react";
import { AttendanceMapping } from "./AttendanceMapping.js";
type Change = { day: string; code: string; status: string; hours: number; expected: string };
type Preview = { changes: Change[]; errors: string[]; fingerprint: string };
type SheetInfo = { name: string; rows: number; columns: number; formulaCount: number; formulas: { address: string; formula: string }[] };
export function AttendanceImport({ month, api, onSaved }: {
  month: string; api: (path: string, body?: unknown) => Promise<any>; onSaved: () => Promise<unknown>;
}) {
  const [file, setFile] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<SheetInfo[] | null>(null);
  async function select(f?: File) {
    setFile(""); setPreview(null); setAnalysis(null); setMessage("");
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".xlsx") || f.size > 6_000_000) { setMessage("Choose an .xlsx file under 6 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => setFile(String(reader.result).split(",")[1] || "");
    reader.onerror = () => setMessage("Could not read the file.");
    reader.readAsDataURL(f);
  }
  async function inspect() {
    setBusy(true); setMessage(""); setPreview(null);
    try { setPreview(await api("/api/attendance-import/preview", { file, month })); }
    catch (e) { setMessage(String(e)); } finally { setBusy(false); }
  }
  async function analyze() {
    setBusy(true); setMessage(""); setAnalysis(null);
    try { setAnalysis(await api("/api/workbook/inspect", { file })); }
    catch (e) { setMessage(String(e)); } finally { setBusy(false); }
  }
  async function apply() {
    if (!preview || !window.confirm("Replace the attendance values shown in this preview? Blank cells will be kept.")) return;
    setBusy(true);
    try {
      const result = await api("/api/attendance-import/apply", { file, month, fingerprint: preview.fingerprint });
      setPreview(null); setFile(""); setMessage(`Saved ${result.updated} attendance changes.`); await onSaved();
    } catch (e) { setMessage(String(e)); setPreview(null); } finally { setBusy(false); }
  }
  return <><section className="card settings"><h2>Import attendance from Excel</h2>
    <p>Choose your Excel file, preview changes, then confirm. Blank cells keep existing records.</p>
    <label className="simple-file-label">1. Choose Excel file
    <input type="file" accept=".xlsx" disabled={busy} onChange={e => void select(e.target.files?.[0])} />
    </label>
    <button className="primary" disabled={!file || busy} onClick={() => void inspect()}>2. Preview changes</button>
    <details className="tools-disclosure"><summary>Advanced Excel tools</summary>
      <button className="outline" disabled={!file || busy} onClick={() => void analyze()}>Analyze sample formulas</button>
    </details>
    {message && <div className="alert">{message}</div>}
    {analysis && <section><h3>Sample workbook analysis</h3>
      <p>Formulas are shown for review. They are not executed as payroll rules.</p>
      {analysis.map(s => <details key={s.name}><summary>{s.name} · {s.rows} rows · {s.columns} columns · {s.formulaCount} formulas</summary>
        {s.formulas.map(f => <pre key={f.address}>{f.address} = {f.formula}</pre>)}
        {s.formulaCount > s.formulas.length && <p>Showing the first {s.formulas.length} formulas.</p>}
      </details>)}</section>}
    {preview && <><p>{preview.changes.length} changes · {preview.errors.length} errors</p>
      {preview.errors.slice(0, 100).map((e, i) => <p className="alert error" key={i}>{e}</p>)}
      <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Date</th><th>Old</th><th>New</th></tr></thead>
        <tbody>{preview.changes.slice(0, 200).map(c => <tr key={c.code + c.day}><td>{c.code}</td><td>{c.day}</td>
          <td>{c.expected}</td><td>{c.status} · {c.hours}h</td></tr>)}</tbody></table></div>
      {preview.changes.length > 200 && <p>Showing 200 of {preview.changes.length} changes.</p>}
      <button className="primary" disabled={busy || !!preview.errors.length || !preview.changes.length} onClick={() => void apply()}>Confirm and save</button>
    </>}
  </section><details className="tools-disclosure"><summary>Change Excel column mapping</summary>
    <AttendanceMapping api={api} onSaved={() => { setPreview(null); setMessage("Mapping changed. Preview again."); }} />
  </details></>;
}
