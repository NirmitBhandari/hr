import React, { useEffect, useState } from "react";
import { LinkedWorkbooks } from "./LinkedWorkbooks.js";
import { PayExtrasFields, type Allowance, type Contribution } from "./PayExtrasFields.js";
type Rule = { id: string; startsOn: string; settings: { kind?: string; grossFormula?: string; netFormula?: string }; reason: string };
type Result = { code: string; gross: string | null; net: string | null; error: string | null;
  previousGross?: string | null; previousNet?: string | null; netChange?: string | null;
  sourceColumns?: { column: string; label: string; value: string }[] };
type Component = { label: string; kind: "PERCENT" | "FIXED"; value: string; base: "GROSS" | "BASE"; cap: string; source: string };
export function PayRules({ month, api, onApproved, compact = false, onSetup }: { month: string; api: (path: string, body?: unknown) => Promise<any>;
  onApproved: () => Promise<unknown>; compact?: boolean; onSetup?: () => void }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [gross, setGross] = useState("");
  const [net, setNet] = useState("");
  const [startsOn, setStartsOn] = useState(month + "-01");
  const [reason, setReason] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [components, setComponents] = useState<Component[]>([]);
  const [allowances, setAllowances] = useState<Allowance[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const extraRules = () => ({ allowances, contributions: contributions.map(c => ({ ...c,
    codes: c.codes.split(",").map(code => code.trim()).filter(Boolean) })) });
  const [useOvertime, setUseOvertime] = useState(false);
  const [overtime, setOvertime] = useState({ threshold: "", multiplier: "", source: "" });
  function changeOvertime(patch: Partial<typeof overtime>) { setOvertime(old => ({ ...old, ...patch })); setReviewed(false); }
  function changeComponent(index: number, patch: Partial<Component>) {
    setComponents(old => old.map((c, i) => i === index ? { ...c, ...patch } : c)); setReviewed(false);
  }
  const [message, setMessage] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [fingerprint, setFingerprint] = useState("");
  const [requiresInputReview, setRequiresInputReview] = useState(false);
  const [inputReview, setInputReview] = useState(false);
  const [wageReview, setWageReview] = useState(false);
  const [changedCount, setChangedCount] = useState(0);
  const [excelResults, setExcelResults] = useState<Result[] | null>(null);
  const [excelReviewed, setExcelReviewed] = useState(false);
  const [excelReason, setExcelReason] = useState("");
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelReusable, setExcelReusable] = useState(false);
  useEffect(() => { api("/api/pay-rules").then(setRules).catch(e => setMessage(String(e))); }, []);
  useEffect(() => { setResults(null); setFingerprint(""); setExcelResults(null); setExcelReviewed(false); }, [month]);
  async function previewExcel() {
    setExcelBusy(true); setMessage(""); setExcelReviewed(false);
    try { const r = await api("/api/pay-rules/excel-preview?month=" + month); setExcelResults(r.workers); }
    catch (e) { setExcelResults(null); setMessage(String(e)); } finally { setExcelBusy(false); }
  }
  async function saveExcel(e: React.FormEvent) {
    e.preventDefault(); setExcelBusy(true); setMessage("");
    try {
      await api("/api/pay-rules/excel", { month, reason: excelReason, reviewed: excelReviewed, reusable: excelReusable });
      setRules(await api("/api/pay-rules")); setExcelReviewed(false);
      setMessage("Excel formulas saved. Preview the monthly calculation below.");
      setResults(null); setFingerprint("");
    } catch (err) { setMessage(String(err)); } finally { setExcelBusy(false); }
  }
  async function test() {
    try { const r = await api("/api/pay-rules/test", { grossFormula: gross, netFormula: net, components, ...extraRules(), overtime: useOvertime ? overtime : null });
      setMessage(`Fictional sample gross ₹${r.gross}, net ₹${r.net}. Sample HOURS=80, RATE=100 per day, DAYS=10, NORMAL_HOURS=8, BASE=1000.`);
    } catch (e) { setMessage(String(e)); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/pay-rules", { grossFormula: gross, netFormula: net, startsOn, reason, reviewed, components, ...extraRules(), overtime: useOvertime ? overtime : null });
      setRules(await api("/api/pay-rules")); setReviewed(false); setMessage("Dated rule saved."); setResults(null); setFingerprint("");
    } catch (err) { setMessage(String(err)); }
  }
  async function preview() {
    try { const r = await api(`/api/pay-rules/preview?month=${month}`); setResults(r.workers); setFingerprint(r.fingerprint);
      setRequiresInputReview(!!r.requiresInputReview); setInputReview(false); setWageReview(false);
      setChangedCount(r.changedCount ?? 0);
      setMessage("Review the calculation before approving."); }
    catch (e) { setMessage(String(e)); setResults(null); setFingerprint(""); }
  }
  async function approveFromPayroll() {
    if (!fingerprint || !results || results.some(r => r.error) ||
        !window.confirm(`Approve payroll for ${month}? These amounts will appear in the dashboard and worker portal.`)) return;
    setExcelBusy(true); setMessage("");
    try {
      await api("/api/pay-rules/approve-payroll", { month, fingerprint, inputReview, wageReview, reason: "Company wage, overtime and deduction review confirmed from Payroll" });
      setMessage("Payroll approved and saved."); setFingerprint(""); setResults(null);
      await onApproved();
    } catch (err) { setMessage(String(err)); }
    finally { setExcelBusy(false); }
  }
  if (compact) {
    const activeRule = rules.find(r => r.startsOn.slice(0, 7) <= month);
    const ready = !!results?.length && results.every(r => !r.error && r.gross !== null && r.net !== null);
    const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(value);
    const grossTotal = results?.reduce((sum, r) => sum + Number(r.gross ?? 0), 0) ?? 0;
    const payableTotal = results?.reduce((sum, r) => sum + Number(r.net ?? 0), 0) ?? 0;
    return <section className="card payroll-review"><div className="card-head"><div><h2>Review monthly payroll</h2>
      <p>{activeRule ? "Uses the pay calculation saved for this company." : "Set up the company workbook once to calculate payroll."}</p></div>
      {activeRule ? <button className="primary" disabled={excelBusy} onClick={() => void preview()}>{excelBusy ? "Calculating…" : "Calculate this month"}</button>
        : onSetup && <button className="outline" onClick={onSetup}>Set up company workbook</button>}</div>
      {results && <><div className="payroll-review-totals"><span>{results.length} workers</span><span>Gross <strong>{money(grossTotal)}</strong></span>
        <span>Payable <strong>{money(payableTotal)}</strong></span></div>
        {changedCount > 0 && <p className="alert">{changedCount} payable amounts differ from the previous saved calculation. Review the changes below.</p>}
        {results.some(r => r.error) && <div className="alert error">{results.filter(r => r.error).length} workers need review before payroll can be approved.</div>}
        {requiresInputReview && <p className="alert">This month reuses a saved workbook. Check the displayed advance and other fixed values. To refresh them, import this month’s workbook from Company setup.</p>}
        <details className="payroll-sample" open><summary>Review worker amounts and workbook inputs</summary><div className="table-wrap"><table><thead><tr><th>Worker ID</th>
          <th>Per day</th><th>PF</th><th>ESI</th><th>Advance</th><th>Net in hand</th><th>Gross</th><th>Previous payable</th><th>New payable</th><th>Change</th><th>Review</th></tr></thead>
          <tbody>{results.map(r => { const value = (pattern: RegExp) => r.sourceColumns?.find(c => pattern.test(c.label))?.value || "—"; return <tr key={r.code}><td>{r.code}</td>
            <td>{value(/\bper\s*day\b|daily\s*(rate|wage|salary)/i)}</td><td>{value(/^\s*pf\b|provident fund/i)}</td><td>{value(/^\s*esi\b/i)}</td>
            <td>{value(/adv|advance|a\.chgrs|loan/i)}</td><td>{value(/net in hand|take.?home/i)}</td><td>{r.gross ? money(Number(r.gross)) : "—"}</td>
            <td>{r.previousNet ? money(Number(r.previousNet)) : "—"}</td><td>{r.net ? money(Number(r.net)) : "—"}</td>
            <td>{r.netChange ? money(Number(r.netChange)) : "—"}</td><td>{r.error || "Ready"}</td></tr>; })}</tbody></table></div></details>
        {requiresInputReview && <label><input type="checkbox" checked={inputReview} onChange={e => setInputReview(e.target.checked)} /> I reviewed this month’s rates, advances and other fixed workbook inputs.</label>}
        {ready && <label><input type="checkbox" checked={wageReview} onChange={e => setWageReview(e.target.checked)} /> I verified applicable wage floors, overtime and deductions for this month.</label>}
        {ready && <button className="primary" disabled={excelBusy || !wageReview || (requiresInputReview && !inputReview)} onClick={() => void approveFromPayroll()}>Approve payroll</button>}
      </>}
      {message && <p className="alert" role="status">{message}</p>}
    </section>;
  }
  return <section className="card settings"><h2>Review payroll rules</h2>
    <p>Use the formulas from the imported workbook. The calculation runs directly from each worker’s Excel row.</p>
    {!rules.some(r => r.settings.kind === "EXCEL_TEMPLATE") && <details className="excel-rule-setup tools-disclosure"><summary>Set up formulas from a linked workbook</summary>
      <p>Preview the imported month first. Connect any linked source workbooks before calculating.</p>
      <LinkedWorkbooks api={api} />
      <button className="outline" disabled={excelBusy} onClick={() => void previewExcel()}>{excelBusy ? "Checking…" : "Preview Excel formulas"}</button>
      {excelResults && <><div className="table-wrap"><table><thead><tr><th>Worker</th><th>Gross</th><th>Payable</th><th>Review</th></tr></thead>
        <tbody>{excelResults.map(r => <tr key={r.code}><td>{r.code}</td><td>{r.gross ?? "—"}</td><td>{r.net ?? "—"}</td><td>{r.error}</td></tr>)}</tbody></table></div>
        <form className="worker-form" onSubmit={e => void saveExcel(e)}>
          <label>Reason<input value={excelReason} onChange={e => setExcelReason(e.target.value)} required maxLength={1000} /></label>
          <label><span><input type="checkbox" checked={excelReviewed} onChange={e => setExcelReviewed(e.target.checked)} required /> I reviewed the Excel calculation</span></label>
          <label><span><input type="checkbox" checked={excelReusable} onChange={e => setExcelReusable(e.target.checked)} />
            Reuse this 31-day template for future months</span></label>
          <small>Attendance will be replaced for each month. Rates, advances and other source inputs stay fixed. Upload a new setup if those inputs change.</small>
          <button className="primary" disabled={excelBusy || !excelReviewed || !excelResults.length || excelResults.some(r => !!r.error)}>Save Excel rule</button>
        </form></>}
    </details>}
    <details className="tools-disclosure"><summary>Manual formula settings</summary>
    <form className="worker-form" onSubmit={save}>
      <div className="formula-fields"><h3>Company formulas</h3>
      <p>Pay is based on the per-day rate and recorded present days. BASE adds each day’s dated rate. Formulas can also use HOURS, RATE, DAYS, NORMAL_HOURS and GROSS. Supported functions are ROUND, MIN and MAX.</p>
      <label>Gross formula<input placeholder="=BASE" value={gross} onChange={e => { setGross(e.target.value); setReviewed(false); }} required /></label>
      <label>Net formula<input placeholder="=GROSS" value={net} onChange={e => { setNet(e.target.value); setReviewed(false); }} required /></label>
      </div>
      <details><summary>Daily overtime rule</summary>
        <label><input type="checkbox" checked={useOvertime} onChange={e => { setUseOvertime(e.target.checked); setReviewed(false); }} /> Use a reviewed daily overtime rule</label>
        {useOvertime && <><label>Daily threshold in hours<input type="number" min=".01" max="24" step=".01" required value={overtime.threshold} onChange={e => changeOvertime({ threshold: e.target.value })} /></label>
          <label>Multiplier<input type="number" min="1" step=".0001" required value={overtime.multiplier} onChange={e => changeOvertime({ multiplier: e.target.value })} /></label>
          <label>Rule source<input required value={overtime.source} onChange={e => changeOvertime({ source: e.target.value })} /></label>
          <p>OT_BASE is the dated base pay for hours above the daily threshold. For a total multiplier, a formula can use BASE + OT_BASE × (OT_MULTIPLIER − 1). Enter multiplication as * and review the formula.</p></>}
      </details>
      <PayExtrasFields allowances={allowances} setAllowances={setAllowances} contributions={contributions}
        setContributions={setContributions} changed={() => setReviewed(false)} />
      <details><summary>Separate deductions</summary><p>Use only reviewed rules. With deductions, set the net formula to GROSS. Enter the applicable basis, cap and source for each item.</p>
        {components.map((c, i) => <div className="formula-fields" key={i}>
          <label>Name<input value={c.label} onChange={e => changeComponent(i, { label: e.target.value })} required /></label>
          <label>Type<select value={c.kind} onChange={e => changeComponent(i, { kind: e.target.value as Component["kind"] })}>
            <option value="PERCENT">Percentage</option><option value="FIXED">Fixed amount</option></select></label>
          <label>{c.kind === "PERCENT" ? "Percent" : "Amount (₹)"}<input type="number" min="0" step=".0001" value={c.value} onChange={e => changeComponent(i, { value: e.target.value })} required /></label>
          <label>Basis<select value={c.base} onChange={e => changeComponent(i, { base: e.target.value as Component["base"] })}>
            <option value="GROSS">Gross</option><option value="BASE">Per-day base</option></select></label>
          <label>Maximum basis (optional)<input type="number" min="0" step=".0001" value={c.cap} onChange={e => changeComponent(i, { cap: e.target.value })} /></label>
          <label>Rule source<input value={c.source} onChange={e => changeComponent(i, { source: e.target.value })} required /></label>
          <button type="button" className="outline" onClick={() => { setComponents(old => old.filter((_, n) => n !== i)); setReviewed(false); }}>Remove</button>
        </div>)}
        <button type="button" className="outline" disabled={components.length >= 20} onClick={() => {
          setComponents(old => [...old, { label: "", kind: "PERCENT", value: "", base: "GROSS", cap: "", source: "" }]); setReviewed(false);
        }}>Add deduction</button></details>
      <button className="outline" type="button" onClick={() => void test()}>Check example calculation</button>
      <label>Effective month<input type="month" value={startsOn.slice(0, 7)} onChange={e => setStartsOn(e.target.value + "-01")} required /></label>
      <label>Reason for rule<input value={reason} onChange={e => setReason(e.target.value)} required maxLength={1000} /></label>
      <label><span><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required /> I reviewed the formula and applicable wage rules</span></label>
      <button className="primary">Save dated rule</button>
    </form>
    </details>
    {message && <div className="alert">{message}</div>}
    <details><summary>Saved rules</summary>{rules.map(r => <div className="setting-line" key={r.id}><div>
      <strong>{r.startsOn.slice(0, 10)}</strong><p>{r.settings.kind?.startsWith("EXCEL") ? "Workbook formulas" : r.settings.grossFormula + " · " + r.settings.netFormula}</p><p>{r.reason}</p></div></div>)}</details>
    <p className="muted">Monthly payroll calculation and approval are available on the Payroll page.</p>
  </section>;
}
