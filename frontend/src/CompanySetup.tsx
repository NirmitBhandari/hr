import { useState } from "react";
import { RosterImport } from "./RosterImport.js";

type Mapping = { attendanceSheet: string; firstRow: number; codeColumn: string; nameColumn: string;
  firstDayColumn: string; days: number; restLabel: string; holidayLabel: string;
  paySheet: string; payFirstRow: number; payCodeColumn: string; grossColumn: string; netColumn: string; capacity?: number;
  identityMode?: "CODE_NAME"; payNameColumn?: string; lastRow?: number; payLastRow?: number; sourceHeaderSignature?: string; dailyRateColumn?: string;
  formulaOverrides?: Record<string, string> };
type Sheet = { name: string; rows: number; columns: number; formulas: number; headers?: { row: number; column: string; text: string }[] };
type Features = { formulas: number; tables: number; definedNames: number; warnings: string[] };
type FormulaIssue = { workerCode: string; sheet: string; cell: string; row: number; column: string; formula: string; message: string };
type Preview = { count: number; errors: string[]; rows: { code: string; sourceCode: string; name: string; gross: string; net: string;
  dailyRate?: string | null; previousGross?: string | null; previousNet?: string | null;
  attendanceColumns?: { column: string; label: string; value: string }[];
  sourceColumns?: { column: string; label: string; value: string }[] }[]; dailyRateCount?: number; formulaIssues?: FormulaIssue[];
  formulas: { row: number; gross: string; net: string }[]; fingerprint: string; changeCount: number;
  changes: { code: string; day: number; before: string; after: string }[]; replaceExisting?: boolean;
  unmatchedPayroll: { row: number; code: string; name: string; reason: string; gross: string | null; net: string | null }[] };
type Link = { id: string; file: string; name: string };
type Api = (path: string, body?: unknown) => Promise<any>;
const rupees = (value: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
  minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));
function issueSummary(errors: string[]) {
  const groups = new Map<string, { count: number; message: string }>();
  for (const e of errors) {
    const key = e.replace(/\brow \d+\b/gi, "row").replace(/^Attendance row: /, "");
    const existing = groups.get(key);
    if (existing) existing.count++; else groups.set(key, { count: 1, message: key });
  }
  return [...groups.values()];
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Could not read the workbook."));
    reader.readAsDataURL(file);
  });
}
export function CompanySetup({ api, month }: { api: Api; month: string }) {
  const [file, setFile] = useState("");
  const [filename, setFilename] = useState("");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [features, setFeatures] = useState<Features | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [reusable, setReusable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [rosterDone, setRosterDone] = useState(false);
  const [rateConfirmed, setRateConfirmed] = useState(false);
  const [wageReview, setWageReview] = useState(false);
  const [manual, setManual] = useState(false);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [unmatchedConfirmed, setUnmatchedConfirmed] = useState(false);
  const [monthlyInputsReviewed, setMonthlyInputsReviewed] = useState(false);
  const [profileUsed, setProfileUsed] = useState(false);
  const [formulaDrafts, setFormulaDrafts] = useState<Record<string, string>>({});
  const [previewView, setPreviewView] = useState<"attendance" | "salary">("salary");
  const [previewSearch, setPreviewSearch] = useState("");
  async function select(f?: File) {
    setFile(""); setFilename(""); setMapping(null); setPreview(null); setFeatures(null); setLinks([]); setError(""); setManual(false);
    setReplaceConfirmed(false); setUnmatchedConfirmed(false); setMonthlyInputsReviewed(false); setProfileUsed(false); setFormulaDrafts({});
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".xlsx") || f.size > 6_000_000) { setError("Choose an .xlsx file under 6 MB."); return; }
    try { setFile(await readFile(f)); setFilename(f.name); } catch (e) { setError(String(e)); }
  }
  const linkedFiles = (items: Link[]) => items.filter(l => l.file).map(({ id, file }) => ({ id, file }));
  async function check(m = mapping, linked = links) {
    if (!m) return;
    setBusy(true); setError(""); setPreview(null); setReplaceConfirmed(false); setUnmatchedConfirmed(false); setRateConfirmed(false); setWageReview(false); setMonthlyInputsReviewed(false);
    try {
      const result: Preview = await api("/api/company-setup/preview", { file, month, mapping: m, links: linkedFiles(linked) });
      setPreview(result); setPreviewView("salary"); setPreviewSearch(""); setManual(false);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setManual(true); }
    finally { setBusy(false); }
  }
  async function detect() {
    setBusy(true); setError("");
    try {
      const r = await api("/api/company-setup/inspect", { file, month });
      setSheets(r.sheets); setFeatures(r.features ?? null);
      let m: Mapping = r.mapping;
      try {
        const saved = await api("/api/company-setup/profile");
        const candidate = saved?.mapping as Mapping | undefined;
        const monthDays = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
        const capacity = candidate?.capacity ?? candidate?.days ?? 0;
        if (candidate && r.sheets.some((s: Sheet) => s.name === candidate.attendanceSheet) &&
            r.sheets.some((s: Sheet) => s.name === candidate.paySheet) && capacity >= monthDays &&
            candidate.sourceHeaderSignature && candidate.sourceHeaderSignature === r.mapping.sourceHeaderSignature) {
          m = { ...candidate, days: monthDays, capacity };
          setProfileUsed(true);
        } else setProfileUsed(false);
      } catch { setProfileUsed(false); }
      setMapping(m);
      const linked: Link[] = [];
      setLinks(linked);
      if (m.codeColumn && m.nameColumn && m.firstDayColumn && m.payCodeColumn && m.grossColumn && m.netColumn)
        await check(m, linked);
      else setManual(true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function update(key: keyof Mapping, value: string | number | undefined) {
    if (mapping) setMapping({ ...mapping, [key]: value });
    setPreview(null); setError("");
  }
  async function applyFormulaOverride(issue: FormulaIssue) {
    if (!mapping) return;
    const key = issue.sheet + "!" + issue.cell, formula = (formulaDrafts[key] ?? issue.formula).trim();
    if (!formula.startsWith("=")) { setError("Enter a valid Excel formula beginning with =."); return; }
    const next = { ...mapping, formulaOverrides: { ...mapping.formulaOverrides, [key]: formula } };
    setMapping(next); await check(next);
  }
  function updateHeader(key: keyof Mapping, value: string) {
    if (!mapping) return;
    const [headerRow, column] = value.split("|");
    const headerIndex = Number(headerRow);
    const startsAttendance = key === "codeColumn" || key === "nameColumn";
    const startsPayroll = key === "payCodeColumn" || key === "grossColumn" || key === "netColumn" || key === "payNameColumn";
    setMapping({ ...mapping, [key]: column, ...(startsAttendance ? { firstRow: headerIndex + 1 } : {}),
      ...(startsPayroll ? { payFirstRow: headerIndex + 1 } : {}) });
    setPreview(null); setError(""); setReplaceConfirmed(false); setUnmatchedConfirmed(false);
  }
  function changeLink(i: number, patch: Partial<Link>) {
    setLinks(old => old.map((l, n) => n === i ? { ...l, ...patch } : l)); setPreview(null);
  }
  function headerSelect(key: keyof Mapping, label: string, sheetName: string, current: string) {
    const headers = sheets.find(s => s.name === sheetName)?.headers ?? [];
    const options = headers.filter(h => h.text.trim());
    const attendanceField = key === "codeColumn" || key === "nameColumn" || key === "firstDayColumn";
    const headerRow = attendanceField ? (mapping?.firstRow ?? 1) - 1 : (mapping?.payFirstRow ?? 1) - 1;
    const selected = options.find(h => h.column === current && h.row === headerRow) ?? options.find(h => h.column === current);
    const value = selected ? `${selected.row}|${selected.column}` : current ? `${headerRow}|${current}` : "";
    return <label key={String(key)}>{label}<select value={value} onChange={e => updateHeader(key, e.target.value)}>
      <option value="">Choose from workbook headings</option>
      {current && !selected && <option value={value}>Current column {current}</option>}
      {options.map((h, i) => <option key={`${h.row}-${h.column}-${i}`} value={`${h.row}|${h.column}`}>
        {h.text} · row {h.row} · column {h.column}</option>)}
    </select></label>;
  }
  async function save() {
    if (!mapping || !preview || preview.errors.length || preview.unmatchedPayroll.length && !unmatchedConfirmed) return;
    setBusy(true); setError("");
    try {
      await api("/api/company-setup/import", { file, month, mapping, fingerprint: preview.fingerprint,
        reviewed: true, reusable, replaceExisting: replaceConfirmed, acceptUnmatchedPayroll: unmatchedConfirmed,
        links: linkedFiles(links), rateConfirmed, wageReview, monthlyInputsReviewed });
      setDone(true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const visiblePreviewRows = (preview?.rows ?? []).filter(row =>
    `${row.name} ${row.sourceCode} ${row.code}`.toLowerCase().includes(previewSearch.trim().toLowerCase()));
  const previewColumns = previewView === "attendance" ? preview?.rows[0]?.attendanceColumns : preview?.rows[0]?.sourceColumns;
  return <section className="card settings setup-wizard">
    <div className="wizard-heading"><div className="eyebrow">COMPANY SETUP</div><h2>Import this month’s Excel</h2>
      <p>Choose one workbook. We’ll find the attendance and salary sheets, then show you what will be imported.</p></div>
    <div className="wizard-steps">{["Upload Excel", "Review results", "Finish"].map((s, i) =>
      <div key={s} className={i === (done ? 2 : preview ? 1 : 0) ? "current" : ""}><b>{i + 1}</b>{s}</div>)}</div>
    {done ? <div className="setup-step"><h3>{rosterDone ? "Worker list imported" : "Setup complete"}</h3><p>{rosterDone ? "Workers are saved. Create their portal logins under Workers. Pay rules and attendance still need setup." : "Your workers and reviewed Excel template are saved. Continue with daily attendance and monthly payroll."}</p>
      <button className="primary" onClick={() => window.location.reload()}>Return to workspace</button></div> : <>
      {!mapping && <div className="setup-step"><h3>1. Choose the Excel file</h3>
        <p>Choose the workbook for {month}. Excel files up to 6 MB are accepted.</p>
        <label className="upload-box">{filename || "Choose Excel file"}<input type="file" accept=".xlsx" disabled={busy}
          onChange={e => void select(e.target.files?.[0])} /></label>
        <button className="primary" disabled={!file || busy} onClick={() => void detect()}>{busy ? "Checking your workbook…" : "Find sheets and preview →"}</button>
      </div>}
      {mapping && <>
        <div className="wizard-file"><span>▤</span><div><strong>{filename}</strong><small>{month} · Excel workbook</small></div>
          <button className="outline" disabled={busy} onClick={() => { setMapping(null); setPreview(null); setFile(""); setFilename(""); setError(""); }}>Change file</button></div>
        {profileUsed && <p className="wizard-note">We recognized this company’s saved workbook layout.</p>}
        {preview && <div className="setup-step"><h3>2. Check the results</h3>
          <div className="wizard-stats"><div><strong>{preview.count}</strong><small>Workers matched</small></div>
            <div><strong>{preview.changeCount}</strong><small>Attendance changes</small></div>
            <div><strong>{preview.errors.length ? "Needs review" : "Ready"}</strong><small>Formula check</small></div></div>
          {mapping.identityMode === "CODE_NAME" && <p className="wizard-note">Repeated IDs are matched using the worker’s name too.</p>}
          {preview.errors.length > 0 && <div className="wizard-warning">
            <strong>Some records need attention before import</strong>
            <ul>{issueSummary(preview.errors).slice(0, 5).map((g, i) => <li key={i}>{g.message} · {g.count}</li>)}</ul>
            <details><summary>Show row details ({preview.errors.length})</summary>
              {preview.errors.map((e, i) => <p key={i}>{e}</p>)}</details>
            <button className="outline" onClick={() => setManual(true)}>Review matching settings</button>
          </div>}
          {!!preview.formulaIssues?.length && <div className="wizard-warning"><strong>Formula issues by Excel cell</strong>
            <p>Enter an Excel formula for the specific cell and recalculate the preview. The importer evaluates its supported Excel functions; unsupported formulas remain blocked for review.</p>
            {preview.formulaIssues.map(issue => { const key = issue.sheet + "!" + issue.cell; return <div className="formula-issue" key={key + issue.workerCode}>
              <strong>{issue.sheet}!{issue.cell} · row {issue.row}, column {issue.column} · worker {issue.workerCode}</strong>
              <small>{issue.message}</small>
              <label>Excel formula<input value={formulaDrafts[key] ?? issue.formula} onChange={e => setFormulaDrafts(old => ({ ...old, [key]: e.target.value }))}
                placeholder="=ROUND(A1*B1,2)" /></label>
              <button type="button" className="outline" disabled={busy || !(formulaDrafts[key] ?? issue.formula).trim().startsWith("=")}
                onClick={() => void applyFormulaOverride(issue)}>Apply formula and recalculate</button>
            </div>; })}
          </div>}
          {!!preview.rows.length && <section className="payroll-sample import-sheet-preview" aria-label="Workbook preview">
            <h3>Workbook preview</h3><p>Every matched worker and populated column from the selected sheet.</p>
            <div className="import-preview-controls">
              <div className="import-preview-tabs" role="tablist" aria-label="Workbook sheets">
                <button type="button" role="tab" aria-selected={previewView === "attendance"} className={previewView === "attendance" ? "primary" : "outline"}
                  onClick={() => setPreviewView("attendance")}>Attendance sheet</button>
                <button type="button" role="tab" aria-selected={previewView === "salary"} className={previewView === "salary" ? "primary" : "outline"}
                  onClick={() => setPreviewView("salary")}>Salary sheet</button>
              </div>
              <label className="import-preview-search"><span className="sr-only">Search workers in preview</span>
                <input type="search" placeholder="Search worker name or ID…" value={previewSearch} onChange={e => setPreviewSearch(e.target.value)} /></label>
              <small>Showing {visiblePreviewRows.length} of {preview.rows.length} workers</small>
            </div>
            <div className="table-wrap import-preview-table"><table><thead><tr><th className="import-preview-worker">Worker</th>
              {(previewColumns ?? []).map(column => <th key={column.column} title={`Excel column ${column.column}`}>
                {column.label || `Column ${column.column}`}</th>)}</tr></thead><tbody>
              {visiblePreviewRows.map(row => { const columns = previewView === "attendance" ? row.attendanceColumns : row.sourceColumns;
                const values = new Map((columns ?? []).map(column => [column.column, column.value]));
                return <tr key={row.code}><td className="import-preview-worker"><strong>{row.name}</strong><small>{row.sourceCode}</small></td>
                  {(previewColumns ?? []).map(column => <td key={column.column}>{values.get(column.column) || "—"}</td>)}</tr>;
              })}</tbody></table>{!visiblePreviewRows.length && <p className="empty">No workers match that search.</p>}</div>
          </section>}
          {!!preview.unmatchedPayroll.length && <div className="wizard-warning">
            <strong>{preview.unmatchedPayroll.length} payroll rows do not match a worker</strong>
            <p>These rows will not be included in the dashboard payroll total unless you correct the workbook and upload it again.</p>
            <details><summary>Review unmatched rows</summary><div className="table-wrap"><table><thead><tr>
              <th>Excel row</th><th>Worker ID</th><th>Worker name</th><th>Reason</th><th>Gross</th><th>Payable</th></tr></thead>
              <tbody>{preview.unmatchedPayroll.map(r => <tr key={r.row}><td>{r.row}</td><td>{r.code}</td><td>{r.name || "Blank"}</td>
                <td>{r.reason}</td><td>{r.gross === null ? "—" : rupees(r.gross)}</td><td>{r.net === null ? "—" : rupees(r.net)}</td></tr>)}</tbody>
            </table></div></details>
            <label className="wizard-check"><input type="checkbox" checked={unmatchedConfirmed} onChange={e => setUnmatchedConfirmed(e.target.checked)} />
              Continue with the matched workers and leave these rows out</label>
          </div>}
          <details><summary>Attendance changes ({preview.changeCount})</summary>
            <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Day</th><th>Before</th><th>After</th></tr></thead>
              <tbody>{preview.changes.map(c => <tr key={c.code + c.day}><td>{c.code}</td><td>{c.day}</td><td>{c.before}</td><td>{c.after}</td></tr>)}</tbody></table></div>
            {preview.changeCount > preview.changes.length && <small>Showing the first {preview.changes.length} changes.</small>}</details>
          {!preview.errors.length && <>
            {mapping.dailyRateColumn && <label className="wizard-check"><input type="checkbox" checked={rateConfirmed} onChange={e => setRateConfirmed(e.target.checked)} />
              I checked the per-day rates shown in Excel for {preview.dailyRateCount} workers</label>}
            <label className="wizard-check"><input type="checkbox" checked={monthlyInputsReviewed && wageReview} onChange={e => {
              setMonthlyInputsReviewed(e.target.checked); setWageReview(e.target.checked);
            }} />
              I checked this month’s payroll figures, advances, overtime and deductions</label>
            {preview.replaceExisting && <label className="wizard-check"><input type="checkbox" checked={replaceConfirmed} onChange={e => setReplaceConfirmed(e.target.checked)} />
              Replace the earlier upload for this month (it stays in history)</label>}
            <details className="wizard-advanced"><summary>Optional: reuse this formula in future months</summary>
              <label className="wizard-check"><input type="checkbox" checked={reusable} onChange={e => setReusable(e.target.checked)} />
                I checked that future months use the same workbook layout and formulas</label>
            </details>
            <button className="primary" disabled={busy || !wageReview || !monthlyInputsReviewed || !!mapping.dailyRateColumn && !rateConfirmed || !!preview.replaceExisting && !replaceConfirmed ||
              !!preview.unmatchedPayroll.length && !unmatchedConfirmed} onClick={() => void save()}>Import this month’s data</button></>}
          <details className="payroll-sample"><summary>Formula details</summary>{preview.formulas.map(f => <div key={f.row}><p>Example payroll row {f.row}</p>
            <pre>Gross {f.gross}</pre><pre>Payable {f.net}</pre></div>)}</details>
        </div>}
        <details className="wizard-advanced"><summary>I only need to add worker names</summary>
            <RosterImport key={filename} file={file} sheets={sheets} api={api} initial={{ sheet: mapping.attendanceSheet,
              firstRow: mapping.firstRow, nameColumn: mapping.nameColumn, codeColumn: mapping.codeColumn }}
              onDone={() => { setRosterDone(true); setDone(true); }} />
        </details>
        <details className="wizard-advanced" open={manual} onToggle={e => { if (e.target === e.currentTarget) setManual(e.currentTarget.open); }}>
          <summary>Something looks wrong? Fix workbook matching</summary>
          <p>Most people can leave these settings alone. Open them only if the preview has errors or the wrong workers.</p>
          {features && <details><summary>Formula support information</summary><p>{features.formulas} formulas · {features.definedNames} named ranges · {features.tables} tables</p>
            {features.warnings.map(w => <p className="alert error" key={w}>{w}</p>)}</details>}
          <div className="wizard-fields">
            {(["attendanceSheet", "paySheet"] as const).map(k => <label key={k}>{k === "attendanceSheet" ? "Attendance sheet" : "Payroll sheet"}
              <select value={mapping[k]} onChange={e => update(k, e.target.value)}>{sheets.map(s => <option key={s.name}>{s.name}</option>)}</select></label>)}
            {headerSelect("codeColumn", "Worker ID heading", mapping.attendanceSheet, mapping.codeColumn)}
            {headerSelect("nameColumn", "Worker name heading", mapping.attendanceSheet, mapping.nameColumn)}
            {headerSelect("firstDayColumn", "First day heading", mapping.attendanceSheet, mapping.firstDayColumn)}
            {headerSelect("payCodeColumn", "Payroll worker ID heading", mapping.paySheet, mapping.payCodeColumn)}
            {mapping.identityMode === "CODE_NAME" && headerSelect("payNameColumn", "Payroll worker name heading", mapping.paySheet, mapping.payNameColumn ?? "")}
            {headerSelect("grossColumn", "Gross amount heading", mapping.paySheet, mapping.grossColumn)}
            {headerSelect("netColumn", "Payable amount heading", mapping.paySheet, mapping.netColumn)}
            <label>Per-day rate column (optional)<select value={mapping.dailyRateColumn ?? ""} onChange={e => update("dailyRateColumn", e.target.value || undefined)}>
              <option value="">Do not import a separate rate</option>
              {sheets.find(s => s.name === mapping.paySheet)?.headers?.filter(h => h.row === mapping.payFirstRow - 1).map(h =>
                <option key={h.column} value={h.column}>{h.text} · {h.column}</option>)}
            </select></label>
            <label>Reusable day columns<input type="number" min={mapping.days} max={31} value={mapping.capacity ?? ""}
              placeholder={String(mapping.days)} onChange={e => update("capacity", e.target.value ? Number(e.target.value) : undefined)} /></label>
            <label>Match workers using<select value={mapping.identityMode ?? "CODE"} onChange={e => {
              setMapping({ ...mapping, identityMode: e.target.value === "CODE_NAME" ? "CODE_NAME" : undefined }); setPreview(null);
            }}><option value="CODE">Worker ID</option><option value="CODE_NAME">Worker ID and name</option></select></label>
          </div>
          <details><summary>Table boundaries and attendance codes</summary><div className="wizard-fields">
            {([["firstRow", "First attendance row"], ["payFirstRow", "First payroll row"]] as const).map(([k, label]) =>
              <label key={k}>{label}<input type="number" min="1" value={mapping[k]} onChange={e => update(k, Number(e.target.value))} /></label>)}
            {([["lastRow", "Last attendance row"], ["payLastRow", "Last payroll row"]] as const).map(([k, label]) =>
              <label key={k}>{label}<input type="number" min="1" value={mapping[k] ?? ""}
                placeholder="End of sheet" onChange={e => update(k, e.target.value ? Number(e.target.value) : undefined)} /></label>)}
            {([["restLabel", "Weekly rest code"], ["holidayLabel", "Holiday code"]] as const).map(([k, label]) =>
              <label key={k}>{label}<input value={mapping[k]} onChange={e => update(k, e.target.value)} /></label>)}
          </div></details>
          {links.map((l, i) => <div className="setup-step" key={i}>
            <label>Linked workbook ID<input value={l.id} onChange={e => changeLink(i, { id: e.target.value })} /></label>
            <input type="file" accept=".xlsx" onChange={e => {
              const f = e.target.files?.[0]; if (!f) return;
              if (!f.name.toLowerCase().endsWith(".xlsx") || f.size > 6_000_000) { setError("Choose an .xlsx file under 6 MB."); return; }
              void readFile(f).then(file => changeLink(i, { file, name: f.name })).catch(err => setError(String(err)));
            }} />{l.name && <small>{l.name}</small>}
            <button className="outline" onClick={() => { setLinks(old => old.filter((_, n) => n !== i)); setPreview(null); }}>Remove link</button>
          </div>)}
          {links.length < 3 && <button className="outline" onClick={() => { setLinks(old => [...old, { id: "", file: "", name: "" }]); setPreview(null); }}>Add linked workbook</button>}
          <button className="primary" disabled={busy} onClick={() => void check()}>Check and preview</button>
        </details>
      </>}
    </>}
    {error && <p className="alert error" role="alert">{error}</p>}
  </section>;
}
