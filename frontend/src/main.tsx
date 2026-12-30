import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { WorkerPortal } from "./WorkerPortal.js";
import { loadDrafts, storeDrafts, version, type Draft } from "./offline.js";
import { DraftReview } from "./DraftReview.js";
import { WageReview } from "./WageReview.js";
import { OfflineAttendance } from "./OfflineAttendance.js";
import { readOfflineRoster, saveOfflineRoster, clearOfflineRoster } from "./offline-roster.js";
import { NotificationsPanel } from "./NotificationsPanel.js";
import { AttendanceImport } from "./AttendanceImport.js";
import { PayRules } from "./PayRules.js";
import { AuthGate, type Session } from "./AuthGate.js";
import { AccountsPanel } from "./AccountsPanel.js";
import { RecoverySettings } from "./AccountRecovery.js";
import { WorkerAccess } from "./WorkerAccess.js";
import { WorkerOnboarding } from "./WorkerOnboarding.js";
import { AssistantPanel } from "./AssistantPanel.js";
import { CompanySetup } from "./CompanySetup.js";
import { Reconciliation, ImportHistory, Reports, ActivityLog } from "./OperationsPanels.js";
import { requestJson } from "./http.js";
import { CompanyBilling, ContractorWorkspaces, CompanyOverview, PlatformConsole, PublicPlans } from "./Subscriptions.js";
import "./design.css";
import { isEmploymentDateWithin } from "../../shared/employment-period.js";

type Attendance = { day: string; status: string; hours: string | null; overtimeHours?: string | null;
  checkIn?: string | null; checkOut?: string | null; remarks?: string | null };
type AttendanceDraft = { status: string; hours: number; overtimeHours: number; checkIn: string; checkOut: string; remarks: string };
type Payment = { id: string; day: string; amount: string; method: string | null };
type Worker = {
  id: string; code: string; name: string; category: string; joinedOn?: string | null; entryDate?: string | null;
  rate: string | null; basis: string | null;
  employmentType: "UNSPECIFIED" | "TEMPORARY" | "PERMANENT"; temporaryType: "REUSABLE" | "ONE_DAY" | null;
  employmentStatus: string; fatherName?: string | null; mobile?: string | null; gender?: string | null;
  department?: string | null; designation?: string | null; wageCategory?: string | null; unit?: string | null;
  privateDetails?: { aadhaar: string; uan: string; esiNumber: string; bankName: string; bankAccount: string; ifsc: string } | null;
  employmentPeriods: { type: string; code: string; startsOn: string; endsOn: string | null; rateBasis: string;
    rateAmount: string; wageCategory: string | null; department: string | null; designation: string | null }[];
  rateHistory: { startsOn: string; amount: string; basis: string; reason: string }[];
  hours: string; earned: string | null; paid: string; due: string | null; paySource: string;
  payable: string | null; adjustments: string | null; components: { label: string; amount: string }[];
  payrollStale?: boolean; payrollReviewReason?: string | null;
  activeShift?: { day: string; startedAt: string } | null;
  pendingShifts?: { day: string; hours: string }[];
  excelColumns: { column: string; label: string; value: string }[] | null;
  attendance: Attendance[]; payments: Payment[];
};
type Dashboard = {
  month: string; today: string; contractor: { name: string; budget: string | null; normalHours: number; units: { id: string; name: string }[] };
  missingPayroll: number;
  workers: Worker[]; todayPresent: number;
  totals: { earned: string; paid: string; due: string; hours: string };
  chart: { day: number; present: number; absent: number; hours: number }[];
};
type Page = "Overview" | "Workers" | "Attendance" | "Payroll" | "Pay rules" | "Payments" | "Queries" | "Workbook" | "AI assistant" | "Accounts" | "Notifications" | "Settings" | "Company setup" | "Import history" | "Reports" | "Billing" | "Company" | "Activity";
type Modal = "payment" | "budget" | null;
const navigation: { label: string; items: Page[] }[] = [
  { label: "Workspace", items: ["Overview", "Workers", "Attendance"] },
  { label: "Finance", items: ["Payroll", "Payments"] },
  { label: "Requests", items: ["Queries"] },
  { label: "Management", items: ["Company", "Accounts", "Billing", "Import history", "Reports", "Activity"] },
  { label: "Tools", items: ["Settings"] },
];
const paths: Record<Page | "calendar" | "money" | "clock" | "people" | "download" | "plus" | "check" | "building", string> = {
  Billing: "M3 6h18v13H3z M3 10h18 M7 15h4",
  Company: "M4 21V5l9-3v19 M13 9h7v12 M2 21h20",
  Overview: "M3 3h8v8H3z M13 3h8v5h-8z M13 10h8v11h-8z M3 13h8v8H3z",
  Workers: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 21v-2a4 4 0 0 0-3-3.9 M16 3.2a4 4 0 0 1 0 7.6",
  Attendance: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M14 14h2",
  Payroll: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6",
  "Pay rules": "M5 4h14v16H5z M8 8h8 M8 12h3 M13 16h3",
  "AI assistant": "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  Accounts: "M4 5h16v14H4z M8 11h8 M8 15h5",
  Payments: "M3 6h18v13H3z M3 10h18 M7 15h4",
  Settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2",
  "Company setup": "M4 21V5l9-3v19 M13 9h7v12 M2 21h20 M7 8h3 M7 12h3 M7 16h3",
  "Import history": "M4 5v5h5 M4 10a8 8 0 1 1 2 8 M12 7v5l3 2",
  Reports: "M5 3h10l4 4v14H5z M8 16v-4 M12 16V9 M16 16v-6",
  Activity: "M3 12h4l3-8 4 16 3-8h4 M4 4h16v16H4z",
  Workbook: "M4 3h16v18H4z M4 9h16 M4 15h16 M10 3v18",
  Queries: "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
  Notifications: "M5 5h14v12H9l-4 4z M8 9h8 M8 13h5",
  calendar: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16",
  money: "M5 5h14 M5 9h14 M7 5c9 0 9 9 0 9l9 7",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 3",
  people: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 21v-2a4 4 0 0 0-3-4",
  download: "M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4",
  plus: "M12 4v16 M4 12h16",
  check: "M4 12l5 5L20 6",
  building: "M4 21V5l9-3v19 M13 9h7v12 M2 21h20 M7 8h3 M7 12h3 M7 16h3 M16 13h2 M16 17h2",
};
function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
const money = (n: string | number | null) => n === null ? "—" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n));
const preciseMoney = (n: string | number | null) => n === null ? "—" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
const todayIndia = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const monthLabel = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dateLabel = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const workedHours = (start: string, end: string) => {
  if (!start || !end) return null;
  const minutes = (time: string) => { const [hours, mins] = time.split(":").map(Number); return hours * 60 + mins; };
  let span = minutes(end) - minutes(start); if (span < 0) span += 24 * 60;
  return Number((span / 60).toFixed(2));
};
async function api(path: string, body?: unknown) {
  return requestJson(path, body);
}
function Badge({ status }: { status: string }) {
  return <span className={`badge ${status.toLowerCase()}`}>{status.replaceAll("_", " ")}</span>;
}
type TableColumn = { key: string; label: string; group: "Summary" | "Excel" };
function WorkerTable({ workers, onSelect, preferencesKey, selectedWorkerIds, onToggleWorker }: {
  workers: Worker[]; onSelect?: (w: Worker) => void; preferencesKey: string;
  selectedWorkerIds?: Set<string>; onToggleWorker?: (id: string, selected: boolean) => void;
}) {
  const [columnSearch, setColumnSearch] = useState("");
  const excelColumns = new Map<string, string>();
  for (const worker of workers) for (const column of worker.excelColumns ?? []) {
    const key = `excel:${column.column}`;
    const label = column.label.trim();
    if (!/\bper\s*day\b|daily\s*(rate|wage|salary)/i.test(label) && !excelColumns.has(key))
      excelColumns.set(key, label ? `${label} (${column.column})` : `Column ${column.column}`);
  }
  const columns: TableColumn[] = [
    { key: "category", label: "Category", group: "Summary" }, { key: "employment", label: "Employment", group: "Summary" },
    { key: "hours", label: "Hours", group: "Summary" },
    ...(workers.some(w => w.excelColumns?.some(c => /\bper\s*day\b|daily\s*(rate|wage|salary)/i.test(c.label))) ?
      [{ key: "perDay", label: "Per day", group: "Summary" as const }] : []),
    { key: "gross", label: "Gross earned", group: "Summary" }, { key: "adjustments", label: "Deductions", group: "Summary" },
    { key: "payable", label: "Payable", group: "Summary" }, { key: "paid", label: "Recorded paid", group: "Summary" },
    { key: "due", label: "Balance due", group: "Summary" },
    ...[...excelColumns].filter(([, label]) => !/^(worker|employee)\s*(id|code|name)$/i.test(label))
      .map(([key, label]) => ({ key, label, group: "Excel" as const })),
  ];
  const defaults = ["category", "employment", "hours", "perDay", "gross", "adjustments", "payable", "paid", "due"];
  const recommended = defaults.filter(key => key !== "perDay" || columns.some(c => c.key === key));
  const [preferences, setPreferences] = useState<{ selected: string[]; order: Record<string, number> }>(() => {
    try {
      const saved = localStorage.getItem(preferencesKey);
      if (saved === null) return { selected: recommended, order: Object.fromEntries(recommended.map((key, index) => [key, recommended.length - index])) };
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const selected = parsed.filter((key): key is string => typeof key === "string");
        return { selected, order: Object.fromEntries(selected.map((key, index) => [key, selected.length - index])) };
      }
      if (parsed && typeof parsed === "object" && "selected" in parsed && "order" in parsed) {
        const record = parsed as { selected?: unknown; order?: unknown };
        const selected = Array.isArray(record.selected) ? record.selected.filter((key): key is string => typeof key === "string") : recommended;
        const order = record.order && typeof record.order === "object" ? record.order as Record<string, number> : {};
        return { selected, order };
      }
      return { selected: recommended, order: Object.fromEntries(recommended.map((key, index) => [key, recommended.length - index])) };
    } catch { return { selected: recommended, order: Object.fromEntries(recommended.map((key, index) => [key, recommended.length - index])) }; }
  });
  const validSelected = preferences.selected.filter(key => columns.some(c => c.key === key));
  const matchingColumns = columns.filter(column => column.label.toLowerCase().includes(columnSearch.trim().toLowerCase()));
  const visibleColumns = validSelected.map((key, index) => ({ column: columns.find(c => c.key === key)!, index }))
    .filter(item => item.column).sort((a, b) => (preferences.order[b.column.key] ?? -b.index) - (preferences.order[a.column.key] ?? -a.index) || a.index - b.index)
    .map(item => item.column);
  function savePreferences(selected: string[], order: Record<string, number>) {
    const next = { selected, order };
    setPreferences(next);
    try { localStorage.setItem(preferencesKey, JSON.stringify(next)); } catch { /* keep the current view */ }
  }
  function toggle(key: string, checked: boolean) {
    if (checked) {
      const order = { ...preferences.order };
      order[key] = Math.min(0, ...validSelected.map(item => preferences.order[item] ?? 0)) - 1;
      savePreferences([...validSelected, key], order);
    } else {
      const order = { ...preferences.order }; delete order[key];
      savePreferences(validSelected.filter(item => item !== key), order);
    }
  }
  function setOrder(key: string, value: string) {
    if (!/^-?\d{1,3}$/.test(value)) return;
    savePreferences(validSelected, { ...preferences.order, [key]: Number(value) });
  }
  function value(worker: Worker, key: string) {
    if (key === "category") return <span className="category-tag">{worker.category}</span>;
    if (key === "employment") return worker.employmentType === "UNSPECIFIED" ? "Not set" :
      `${worker.employmentType === "TEMPORARY" ? "Temporary" : "Permanent"}${worker.temporaryType === "ONE_DAY" ? " · one day" : ""}`;
    if (key === "hours") return worker.hours;
    if (key === "gross") return money(worker.earned);
    if (key === "adjustments") return money(worker.adjustments);
    if (key === "payable") return money(worker.payable);
    if (key === "paid") return money(worker.paid);
    if (key === "due") return <strong>{money(worker.due)}</strong>;
    const column = worker.excelColumns?.find(c => `excel:${c.column}` === key);
    if (!column) {
      if (key === "perDay") {
        if (worker.basis === "DAILY" && worker.rate) return preciseMoney(worker.rate);
        const perDay = worker.excelColumns?.find(c => /\bper\s*day\b|daily\s*(rate|wage|salary)/i.test(c.label));
        if (!perDay?.value.trim()) return "—";
        const amount = Number(perDay.value.replace(/[₹,\s]/g, ""));
        return Number.isFinite(amount) ? preciseMoney(amount) : "—";
      }
      return "—";
    }
    const raw = column.value.trim();
    const amount = Number(raw.replace(/[₹,\s]/g, ""));
    return raw && Number.isFinite(amount) && /per\s*day|salary|basic|gross|payable|pf|esi|advance|adv|amount|wage|deduct|paid/i.test(column.label)
      ? money(amount) : raw || "—";
  }
  return <div className="worker-table-card"><div className="column-toolbar">
    <span>{visibleColumns.length} columns shown</span>
    <details className="column-picker"><summary className="outline">Choose columns</summary><div className="column-picker-panel">
      <p>Worker stays visible. Higher order numbers appear first: 10 comes before 9.</p>
      <label className="column-search-label">Find a column<input type="search" placeholder="Search PF, ESI, advance…" value={columnSearch}
        onChange={e => setColumnSearch(e.target.value)} /></label>
      <strong>Visible order</strong><ol>{visibleColumns.map(column => <li key={column.key}>
        <span>{column.label}</span><label className="column-order-label">Order<input className="column-order-input" type="number" min="-999" max="999" step="1"
          value={preferences.order[column.key] ?? 0} aria-label={`Order for ${column.label}`} onChange={e => setOrder(column.key, e.target.value)} /></label>
      </li>)}</ol>
      {(["Summary", "Excel"] as const).map(group => <fieldset key={group}><legend>{group === "Excel" ? "From company workbook" : group}</legend>
        {matchingColumns.filter(column => column.group === group).map(column => <label key={column.key}>
          <input type="checkbox" checked={validSelected.includes(column.key)} onChange={e => toggle(column.key, e.target.checked)} />{column.label}</label>)}</fieldset>)}
      <button type="button" className="outline" onClick={() => savePreferences(recommended,
        Object.fromEntries(recommended.map((key, index) => [key, recommended.length - index])))}>Reset to recommended</button>
    </div></details>
  </div><div className="table-wrap"><table><thead><tr>{onToggleWorker && <th className="worker-select-cell">Select</th>}<th>Worker</th>{visibleColumns.map(column => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>
    {workers.map((worker, i) => <tr key={worker.id} className={onSelect ? "clickable" : ""}>
      {onToggleWorker && <td className="worker-select-cell">{worker.employmentType === "UNSPECIFIED" ?
        <input type="checkbox" aria-label={`Select ${worker.name} for employment type assignment`} checked={selectedWorkerIds?.has(worker.id) ?? false}
          onChange={event => onToggleWorker(worker.id, event.target.checked)} /> : <span aria-label="Already assigned">—</span>}</td>}
      <td><div className="person"><span className={`avatar color-${i % 5}`}>{worker.name.trim().slice(0, 1).toUpperCase()}</span>
        <span>{onSelect ? <button className="text-link" onClick={() => onSelect(worker)}>{worker.name}</button> : <strong>{worker.name}</strong>}
          <small>{worker.code}</small></span></div></td>
      {visibleColumns.map(column => <td key={column.key}>{value(worker, column.key)}</td>)}
    </tr>)}
    </tbody></table>{!workers.length && <p className="empty">No workers in this view.</p>}</div></div>;
}
function WorkerDetail({ worker: w, month, close, recordPayment, saveRate, convertWorker }: { worker: Worker; month: string; close: () => void;
  recordPayment: () => void; saveRate: (values: Record<string, string>) => Promise<void>;
  convertWorker: (values: Record<string, string>) => Promise<void> }) {
  const [rateMessage, setRateMessage] = useState("");
  const [savingRate, setSavingRate] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [conversionMessage, setConversionMessage] = useState("");
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const importedPerDay = w.excelColumns?.find(item => /\bper\s*day\b|daily\s*(rate|wage|salary)/i.test(item.label));
  const importedPerDayAmount = importedPerDay?.value.trim() ? Number(importedPerDay.value.replace(/[₹,\s]/g, "")) : NaN;
  const storedPerDayRate = w.basis === "DAILY" ? w.rate : null;
  const hasActiveTemporaryPeriod = w.employmentPeriods.some(period => period.type === "TEMPORARY" && period.endsOn === null);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [close]);
  return <div className="overlay drawer-overlay" onMouseDown={close}>
    <section className="drawer" role="dialog" aria-modal="true" aria-label="Worker details" onMouseDown={e => e.stopPropagation()}>
      <div className="drawer-head"><span className="eyebrow">WORKER PROFILE</span><button className="close" onClick={close} aria-label="Close worker details" autoFocus>×</button></div>
      <div className="profile-heading"><span className="avatar color-0">{w.name.slice(0, 1)}</span>
        <div><h2>{w.name}</h2><p>{w.code} · {w.category} · {w.employmentType === "UNSPECIFIED" ? "Employment type not set" : w.employmentType.toLowerCase()}</p></div></div>
      <div className="setting-line"><span>Father / husband</span><strong>{w.fatherName || "Not recorded"}</strong></div>
      <div className="setting-line"><span>Date of joining</span><strong>{w.joinedOn || "Not recorded"}</strong></div>
      <div className="setting-line"><span>Entry date</span><strong>{w.entryDate || "Not recorded"}</strong></div>
      <div className="setting-line"><span>Mobile</span><strong>{w.mobile || "Not recorded"}</strong></div>
      {(w.department || w.designation) && <div className="setting-line"><span>Department / designation</span><strong>{[w.department, w.designation].filter(Boolean).join(" · ")}</strong></div>}
      {w.unit && <div className="setting-line"><span>Unit</span><strong>{w.unit}</strong></div>}
      {w.privateDetails && <details className="worker-detail-disclosure"><summary>Protected identity and bank details</summary>
        <div className="setting-line"><span>Aadhaar</span><strong>{w.privateDetails.aadhaar || "Not recorded"}</strong></div>
        <div className="setting-line"><span>UAN</span><strong>{w.privateDetails.uan || "Not recorded"}</strong></div>
        <div className="setting-line"><span>ESI number</span><strong>{w.privateDetails.esiNumber || "Not recorded"}</strong></div>
        <div className="setting-line"><span>Bank</span><strong>{[w.privateDetails.bankName, w.privateDetails.bankAccount, w.privateDetails.ifsc].filter(Boolean).join(" · ") || "Not recorded"}</strong></div>
      </details>}
      <div className="detail-stats">
        <div><small>{w.basis === "MONTHLY" ? "Monthly salary" : "Per day"}</small><strong>{w.basis === "MONTHLY" && w.rate ? `${money(w.rate)} / month` : storedPerDayRate ? preciseMoney(storedPerDayRate) : Number.isFinite(importedPerDayAmount) ? preciseMoney(importedPerDayAmount) : "—"}</strong></div>
        <div><small>Hours</small><strong>{w.hours}</strong></div>
        <div><small>Gross earned</small><strong>{preciseMoney(w.earned)}</strong></div>
        <div><small>Recorded balance</small><strong>{preciseMoney(w.due)}</strong></div>
      </div>
      <details className="card worker-section worker-detail-disclosure"><summary>Set dated per-day rate</summary>
        <p>Use the company’s confirmed rate. Earlier dates retain their previous rates.</p>
        <form className="worker-form" onSubmit={e => {
          e.preventDefault(); const form = e.currentTarget; const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
          setSavingRate(true); setRateMessage("");
          void saveRate({ ...values, workerId: w.id }).then(() => { form.reset(); setRateMessage("Rate saved."); })
            .catch(err => setRateMessage(String(err))).finally(() => setSavingRate(false));
        }}>
          <label>Per-day rate (₹)<input name="amount" type="number" min=".0000000000000001" step="any" required /></label>
          <label>Effective date<input name="startsOn" type="date" defaultValue={todayIndia()} required /></label>
          <label>Reason<input name="reason" required maxLength={1000} /></label>
          <button className="primary" disabled={savingRate}>Save rate</button>{rateMessage && <p role="status">{rateMessage}</p>}
        </form></details>
      {w.employmentType === "TEMPORARY" && w.temporaryType === "REUSABLE" && hasActiveTemporaryPeriod && <section className="card worker-section worker-detail-disclosure">
        <h3>Make this worker permanent</h3>
        <p>The same worker record, attendance, payments and portal login are kept. The new salary starts on the effective date.</p>
        {!conversionOpen ? <button className="primary" onClick={() => { setConversionOpen(true); setConversionMessage(""); }}>Convert to permanent</button> :
          <form className="worker-form" onSubmit={e => {
            e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
            setConverting(true); setConversionMessage("");
            void convertWorker(form).then(() => setConversionMessage("Converted. Payroll for this month needs a reviewed monthly salary formula."))
              .catch(err => setConversionMessage(err instanceof Error ? err.message : String(err))).finally(() => setConverting(false));
          }}>
            <label>New employee code<input name="newCode" defaultValue={w.code} pattern="[A-Za-z0-9][A-Za-z0-9-]{0,49}" required /></label>
            <label>Permanent effective date<input name="effectiveDate" type="date" min={w.employmentPeriods.find(p => p.endsOn === null)?.startsOn ?? undefined} defaultValue={todayIndia()} required /></label>
            <label>Wage category<input name="wageCategory" defaultValue={w.wageCategory ?? w.category} required maxLength={100} /></label>
            <label>Monthly salary (₹)<input name="monthlySalary" type="number" min="0.01" step="0.01" required /></label>
            <label>Department<input name="department" defaultValue={w.department ?? ""} maxLength={120} /></label>
            <label>Designation<input name="designation" defaultValue={w.designation ?? ""} maxLength={120} /></label>
            <details className="worker-detail-disclosure"><summary>Protected ID and bank details (optional)</summary>
              <label>Aadhaar<input name="aadhaar" inputMode="numeric" autoComplete="off" maxLength={16} /></label>
              <label>UAN<input name="uan" inputMode="numeric" autoComplete="off" maxLength={16} /></label>
              <label>ESI number<input name="esiNumber" autoComplete="off" maxLength={30} /></label>
              <label>Bank name<input name="bankName" maxLength={120} /></label>
              <label>Bank account number<input name="bankAccount" autoComplete="off" maxLength={34} /></label>
              <label>IFSC<input name="ifsc" autoComplete="off" maxLength={11} /></label>
              <small>Identity and bank details are encrypted before they are saved.</small>
            </details>
            <label>Reason<input name="reason" defaultValue="Converted temporary worker to permanent employment" required maxLength={1000} /></label>
            <button className="primary" disabled={converting}>{converting ? "Converting…" : "Confirm conversion"}</button>
            <button type="button" className="outline" onClick={() => setConversionOpen(false)}>Cancel</button>
            {conversionMessage && <p className={conversionMessage.startsWith("Converted") ? "alert success" : "alert error"} role="status">{conversionMessage}</p>}
          </form>}
      </section>}
      {!!w.employmentPeriods.length && <details className="card worker-section worker-detail-disclosure"><summary>Employment history</summary>
        {w.employmentPeriods.map((period, i) => <div className="worker-list-line" key={period.startsOn + period.code + i}>
          <span><strong>{period.type}</strong> · {period.code}<br /><small>{period.startsOn} to {period.endsOn ?? "Current"}</small></span>
          <strong>{period.rateBasis === "MONTHLY" ? `${money(period.rateAmount)} / month` : `${preciseMoney(period.rateAmount)} / day`}</strong>
        </div>)}
      </details>}
      {!!w.rateHistory.length && <details className="card worker-section worker-detail-disclosure"><summary>Wage / salary history</summary>
        {w.rateHistory.map((rate, i) => <div className="worker-list-line" key={rate.startsOn + i}>
          <span>{rate.startsOn} · {rate.reason}</span>
          <strong>{rate.basis === "MONTHLY" ? `${money(rate.amount)} / month` : `${preciseMoney(rate.amount)} / day`}</strong>
        </div>)}
      </details>}
      <div className="pay-breakdown"><h3>Where the salary goes</h3>
        {w.payrollStale && <p className="alert">Payroll needs review after a change. {w.payrollReviewReason}</p>}
        <div><span>Gross earnings</span><strong>{money(w.earned)}</strong></div>
        {w.components.map(c => <div key={c.label}><span>{c.label}</span><strong>− {money(c.amount)}</strong></div>)}
        <div className="breakdown-total"><span>Payable after deductions</span><strong>{money(w.payable)}</strong></div>
        <div><span>Recorded payments</span><strong>− {money(w.paid)}</strong></div>
        <div className="breakdown-total"><span>Balance due</span><strong>{money(w.due)}</strong></div>
        <button className="primary" onClick={recordPayment}><Icon name="plus" size={17} /> Record payment</button>
      </div>
      {w.excelColumns && <details className="card worker-section worker-detail-disclosure"><summary>Full Excel pay columns</summary>
        <p>Values copied from this worker’s saved Excel payroll row.</p>
        {w.excelColumns.map(item => <div className="worker-list-line" key={item.column}>
          <span>{item.label || `Column ${item.column}`} · {item.column}</span><strong>{item.value || "—"}</strong></div>)}
      </details>}
      <h3>Attendance · {monthLabel(month)}</h3>
      <div className="mini-calendar">{Array.from({ length: days }, (_, i) => {
        const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
        return <div key={i} className={`mini-day ${a?.status.toLowerCase() ?? "not_recorded"}`}
          title={a ? `${a.status} · ${a.hours ?? "—"} hours · ${a.overtimeHours ?? "0"} overtime hours` : "Not recorded"}>
          <strong>{i + 1}</strong><small>{a?.status === "PRESENT" ? `${a.hours}h${Number(a.overtimeHours ?? 0) > 0 ? ` +${a.overtimeHours} OT` : ""}` : a?.status === "ABSENT" ? "Absent" : a?.status === "WEEKLY_REST" ? "Rest" : a?.status === "HOLIDAY" ? "Holiday" : "—"}</small>
        </div>;
      })}</div>
      <p className="detail-note">{w.paySource === "EXCEL_SNAPSHOT" ? "Deductions and payable are from the saved Excel result." : "Review the calculation and applicable rules."}</p>
    </section>
  </div>;
}
function ShiftReview({ worker, shift, save }: { worker: Worker; shift: { day: string; hours: string }; save: (hours: string) => Promise<void> }) {
  const [hours, setHours] = useState(shift.hours);
  const [busy, setBusy] = useState(false);
  return <form className="setting-line" onSubmit={e => { e.preventDefault(); setBusy(true); void save(hours).finally(() => setBusy(false)); }}>
    <span><strong>{worker.name}</strong> · {shift.day} · Timer estimate {shift.hours}h</span>
    <label>Confirmed hours<input type="number" min="0" max="24" step=".01" required value={hours} onChange={e => setHours(e.target.value)} /></label>
    <button className="primary" disabled={busy}>Save attendance</button>
  </form>;
}
function AttendanceChart({ data }: { data: Dashboard }) {
  const max = Math.max(data.workers.length, 1);
  return <div className="chart">
    <div className="axis">{[max, Math.round(max * .75), Math.round(max * .5), Math.round(max * .25), 0].map((n, i) => <span key={i}>{n}</span>)}</div>
    <div className="plot"><div className="gridlines">{Array.from({ length: 5 }, (_, i) => <i key={i} />)}</div>
      <div className="columns">{data.chart.map(p => <div className="column" key={p.day} title={`Day ${p.day}: ${p.present} present, ${p.absent} absent`}>
        <div className="stack" style={{ height: `${(p.present + p.absent) / max * 100}%` }}>
          <i className="absent-bar" style={{ flex: p.absent }} /><i className="present-bar" style={{ flex: p.present }} />
        </div></div>)}</div>
      <div className="xaxis">{data.chart.filter(p => p.day === 1 || p.day % 5 === 0).map(p =>
        <span key={p.day} style={{ left: `${(p.day - 1) / (data.chart.length - 1) * 100}%` }}>{p.day}</span>)}</div>
    </div>
  </div>;
}
type ArchivePage = {
  name: string; sheets: { name: string; rows: number; columns: number }[];
  rowCount: number; columnCount: number; rowStart: number; rowEnd: number;
  columnStart: number; columnEnd: number;
  columns: { number: number; name: string; label: string }[]; headerRow: number;
  rows: { row: number; cells: { column: number; text: string; formula?: string; value: unknown }[] }[];
};
function WorkbookView() {
  const [sheet, setSheet] = useState(0);
  const [row, setRow] = useState(1);
  const [col, setCol] = useState(1);
  const [formulas, setFormulas] = useState(false);
  const [raw, setRaw] = useState(false);
  const [view, setView] = useState<ArchivePage | null>(null);
  const [error, setError] = useState("");
  const [cellDetail, setCellDetail] = useState<{ address: string; text: string; formula?: string; value: unknown } | null>(null);
  function selectSheet(i: number) { setSheet(i); setRow(1); setCol(1); setCellDetail(null); }
  useEffect(() => {
    let cancelled = false;
    api(`/api/workbook?sheet=${sheet}&row=${row}&column=${col}`).then((p: ArchivePage) => {
      if (!cancelled) { setView(p); setError(""); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [sheet, row, col]);
  return <section className="card roster">
    <div className="card-head"><div><h2>Source workbook</h2>
      <p>Browse the original Excel sheets and inspect individual cells.</p></div></div>
    {error && <div className="alert error">{error}</div>}
    <div className="sheet-tabs" role="tablist" aria-label="Workbook sheets">
      {view?.sheets.map((s, i) => <button key={s.name} role="tab" aria-selected={sheet === i} onClick={() => selectSheet(i)}>{s.name}</button>)}
    </div>
    {view && <>
      <div className="archive-tools">
        <button className="outline" onClick={() => setRaw(!raw)}>{raw ? "Readable view" : "Show original grid"}</button>
        <label><input type="checkbox" checked={formulas} onChange={e => setFormulas(e.target.checked)} /> Show formulas</label>
        <button className="outline" disabled={row === 1} onClick={() => setRow(Math.max(1, row - 25))}>← Rows</button>
        <span>Rows {view.rowStart}–{view.rowEnd} of {view.rowCount}</span>
        <button className="outline" disabled={view.rowEnd >= view.rowCount} onClick={() => setRow(row + 25)}>Rows →</button>
        <button className="outline" disabled={col === 1} onClick={() => setCol(Math.max(1, col - 12))}>← Columns</button>
        <span>Columns {view.columns[0]?.name}–{view.columns.at(-1)?.name} of {view.columnCount}</span>
        <button className="outline" disabled={view.columnEnd >= view.columnCount} onClick={() => setCol(col + 12)}>Columns →</button>
      </div>
      <div className="table-wrap archive-grid"><table><thead><tr><th>Row</th>
        {view.columns.map(c => <th key={c.number}>{!raw && c.label ? <>{c.label}<small>{c.name}</small></> : c.name}</th>)}</tr></thead><tbody>
        {view.rows.filter(r => raw || r.row > view.headerRow).map(r => <tr key={r.row}><th>{r.row}</th>{view.columns.map(c => {
          const cell = r.cells.find(x => x.column === c.number);
          const text = formulas && cell?.formula ? "=" + cell.formula : cell?.text ?? "";
          return <td key={c.number} title={text} onClick={() => setCellDetail({
            address: c.name + r.row, text: cell?.text ?? "", formula: cell?.formula, value: cell?.value ?? null,
          })}><span>{text}</span></td>;
        })}</tr>)}
      </tbody></table></div>
      {cellDetail && <div className="cell-detail"><strong>{cellDetail.address}</strong>
        <pre>{cellDetail.formula ? "=" + cellDetail.formula : cellDetail.text || "(blank)"}</pre>
        <button className="outline" onClick={() => setCellDetail(null)}>Close cell</button></div>}
    </>}
  </section>;
}
function App({ initialMonth, openWorker, session, logout }: { initialMonth: string; openWorker: (month: string) => void; session: Session; logout: () => void }) {
  const [page, setPage] = useState<Page>(session.role === "ADMIN" && !sessionStorage.getItem("workspaceContractor") ? "Company" : "Overview");
  const [month, setMonth] = useState(initialMonth);
  const [day, setDay] = useState(initialMonth === todayIndia().slice(0, 7) ? todayIndia() : initialMonth + "-01");
  const [data, setData] = useState<Dashboard | null>(null);
  const [setupComplete, setSetupComplete] = useState<boolean | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [workerTypeFilter, setWorkerTypeFilter] = useState("ALL");
  const [workerAttendanceFilter, setWorkerAttendanceFilter] = useState("ALL");
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<Set<string>>(() => new Set());
  const [classificationType, setClassificationType] = useState<"PERMANENT" | "TEMPORARY">("PERMANENT");
  const [classificationTemporaryType, setClassificationTemporaryType] = useState<"REUSABLE" | "ONE_DAY">("REUSABLE");
  const [attendanceTypeFilter, setAttendanceTypeFilter] = useState("ALL");
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState("ALL");
  const [entries, setEntries] = useState<Record<string, AttendanceDraft>>({});
  const [busy, setBusy] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState<Worker | null>(null);
  const [paymentWorker, setPaymentWorker] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [queries, setQueries] = useState<{ id: string; message: string; kind: string; status: string; response: string | null; queriedOn: string; eligibleRunId?: string | null; worker: { name: string; workerCode: string } }[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftScope, setDraftScope] = useState("");
  const [offlineEnabled, setOfflineEnabled] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [attendanceImport, setAttendanceImport] = useState(false);
  function openWorkerAccess() {
    setPage("Workers");
    window.setTimeout(() => {
      const panel = document.getElementById("worker-access") as HTMLDetailsElement | null;
      if (panel) { panel.open = true; panel.scrollIntoView({ behavior: "smooth", block: "start" }); }
    }, 50);
  }
  useEffect(() => {
    void api("/api/workspace").then(r => {
      setSetupComplete(Boolean(r.setupComplete));
      const scope = `${session.companyId}:${r.contractorId}:${session.id}`;
      setDraftScope(scope); setDrafts(loadDrafts(scope));
      setOfflineEnabled(readOfflineRoster()?.scope === scope);
    }).catch(() => setSetupComplete(null));
  }, []);
  useEffect(() => {
    if (!offlineEnabled || !draftScope || !data || data.month !== month) return;
    try { saveOfflineRoster({ scope: draftScope, month, normalHours: data.contractor.normalHours, savedAt: new Date().toISOString(),
      workers: data.workers.map(w => ({ id: w.id, name: w.name, code: w.code, attendance: w.attendance })) }); }
    catch { setError("Could not save the offline roster. Check browser storage."); }
  }, [offlineEnabled, draftScope, data, month]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  function persist(next: Draft[]) {
    if (!draftScope) throw new Error("Workspace is still loading.");
    storeDrafts(draftScope, next); setDrafts(next);
  }
  async function syncDrafts(pending = drafts, all = drafts) {
    setBusy(true); setError(""); setMessage("");
    let remaining = [...all];
    try {
      for (const draft of pending) {
        await api("/api/attendance", { day: draft.day, entries: draft.entries });
        remaining = remaining.filter(d => d.id !== draft.id); persist(remaining);
      }
      await refresh(); setMessage("Attendance synced.");
    } catch (e) { setError(`Sync stopped. Remaining drafts are kept on this device. ${String(e)}`); }
    finally { setBusy(false); }
  }
  function saveDraft() {
    if (!data) return;
    if (drafts.some(d => d.day === day)) { setError("Sync or discard the existing draft for this date first."); return; }
    const changed = data.workers.flatMap(w => {
      const v = entries[w.id], a = w.attendance.find(x => x.day === day);
      if (!v || v.status === "NOT_RECORDED") return [];
      const expected = version(a?.status, a?.hours, a?.overtimeHours, a?.checkIn, a?.checkOut, a?.remarks);
      const next = version(v.status, v.status === "PRESENT" ? String(v.hours) : "0",
        v.status === "PRESENT" ? String(v.overtimeHours) : "0", v.status === "PRESENT" ? v.checkIn : "",
        v.status === "PRESENT" ? v.checkOut : "", v.remarks);
      return next === expected ? [] : [{ workerId: w.id, ...v, expected }];
    });
    if (!changed.length) { setMessage("No attendance changes to save."); return; }
    const draft = { id: crypto.randomUUID(), day, entries: changed };
    const next = [...drafts, draft];
    try { persist(next); setError(""); setMessage("Draft saved on this device."); if (online) void syncDrafts([draft], next); }
    catch { setError("Could not save locally. Check browser storage."); }
  }
  useEffect(() => {
    if (page === "Queries") api("/api/query-inbox").then(setQueries).catch(e => setError(e.message));
  }, [page]);
  async function refresh(m = month) {
    const next: Dashboard = await api(`/api/dashboard?month=${m}`);
    setData(next); setError("");
    return next;
  }
  async function shiftAction(workerId: string, stop: boolean) {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api(`/api/work-shifts/${stop ? "stop" : "start"}`, { workerId });
      await refresh();
      setMessage(stop ? `Shift stopped. Estimated ${result.hours} hours on ${result.day}. Confirm actual hours in attendance.` : "Running shift estimate started.");
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function confirmShift(workerId: string, day: string, hours: string) {
    setError(""); setMessage("");
    try {
      await api("/api/attendance", { day, entries: [{ workerId, status: "PRESENT", hours: Number(hours), overtimeHours: 0, expected: version() }] });
      await refresh(); setMessage("Confirmed hours saved to attendance.");
    } catch (e) { setError(String(e)); }
  }
  useEffect(() => {
    let cancelled = false;
    api(`/api/dashboard?month=${month}`).then((next: Dashboard) => {
      if (!cancelled) { setData(next); setError(""); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [month]);
  useEffect(() => {
    if (!data) return;
    const next: typeof entries = {};
    for (const w of data.workers) {
      const a = w.attendance.find(x => x.day === day);
      next[w.id] = { status: a?.status ?? "NOT_RECORDED", hours: Number(a?.hours ?? data.contractor.normalHours),
        overtimeHours: Number(a?.overtimeHours ?? 0), checkIn: a?.checkIn ?? "", checkOut: a?.checkOut ?? "", remarks: a?.remarks ?? "" };
    }
    setEntries(next);
  }, [data, day]);
  function changeMonth(m: string) {
    if (!m) return;
    setMonth(m); setDay(m === todayIndia().slice(0, 7) ? todayIndia() : m + "-01");
  }
  async function action(fn: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await fn(); await refresh(); setModal(null); setMessage(success); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    if (modal === "payment") void action(() => api("/api/payments", { ...form, month }), "Payment recorded.");
    if (modal === "budget") void action(() => api("/api/budget", form), "Budget updated.");
  }
  function openModal(m: Modal, workerId = "") { setError(""); setMessage(""); setPaymentWorker(workerId); setPaymentAmount(""); setModal(m); }
  const filtered = data?.workers.filter(w => `${w.name} ${w.code} ${w.category}`.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const filteredWorkers = filtered.filter(w => {
    const status = w.attendance.find(a => a.day === day)?.status ?? "NOT_RECORDED";
    return (workerTypeFilter === "ALL" || w.employmentType === workerTypeFilter) &&
      (workerAttendanceFilter === "ALL" || status === workerAttendanceFilter);
  });
  const unsetShownWorkers = filteredWorkers.filter(worker => worker.employmentType === "UNSPECIFIED");
  const allUnsetShownSelected = unsetShownWorkers.length > 0 && unsetShownWorkers.every(worker => selectedWorkerIds.has(worker.id));
  function toggleWorkerSelection(id: string, selected: boolean) {
    setSelectedWorkerIds(previous => {
      const next = new Set(previous);
      if (selected) next.add(id); else next.delete(id);
      return next;
    });
  }
  function toggleShownUnsetWorkers() {
    setSelectedWorkerIds(previous => {
      const next = new Set(previous);
      for (const worker of unsetShownWorkers) {
        if (allUnsetShownSelected) next.delete(worker.id); else next.add(worker.id);
      }
      return next;
    });
  }
  async function classifyImportedWorkers() {
    const ids = [...selectedWorkerIds];
    if (!ids.length || busy) return;
    const typeLabel = classificationType === "PERMANENT" ? "Permanent" :
      classificationTemporaryType === "ONE_DAY" ? "Temporary · one day" : "Temporary · reusable";
    if (!window.confirm(`Set ${ids.length} imported worker${ids.length === 1 ? "" : "s"} to ${typeLabel}? Their imported attendance and pay values will stay as they are.`)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api("/api/workers/classify", { workerIds: ids, employmentType: classificationType,
        temporaryType: classificationType === "TEMPORARY" ? classificationTemporaryType : null });
      await refresh(); setSelectedWorkerIds(new Set());
      setMessage(`${result.updated} imported worker${result.updated === 1 ? "" : "s"} set to ${typeLabel}.`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const attendanceFiltered = filtered.filter(w => {
    const hasEmploymentHistory = w.employmentPeriods.length > 0;
    const activePeriod = w.employmentPeriods.find(period => isEmploymentDateWithin(period, day));
    if (hasEmploymentHistory && !activePeriod) return false;
    const status = entries[w.id]?.status ?? w.attendance.find(a => a.day === day)?.status ?? "NOT_RECORDED";
    return (attendanceTypeFilter === "ALL" || w.category === attendanceTypeFilter) &&
      (attendanceStatusFilter === "ALL" || status === attendanceStatusFilter);
  });
  const daySummary = Object.values(entries).reduce((sum, entry) => {
    if (entry.status === "PRESENT") { sum.present++; sum.hours += entry.hours; sum.overtime += entry.overtimeHours; if (entry.hours > 0 && entry.hours < data?.contractor.normalHours!) sum.half++; }
    else if (entry.status === "ABSENT") sum.absent++;
    else if (["LEAVE", "WEEKLY_REST", "HOLIDAY"].includes(entry.status)) sum.off++;
    return sum;
  }, { present: 0, absent: 0, half: 0, off: 0, hours: 0, overtime: 0 });
  const budget = Number(data?.contractor.budget ?? 0);
  const spent = Number(data?.totals.earned ?? 0);
  const percent = budget ? Math.round(spent / budget * 100) : 0;
  const total = data?.workers.length ?? 0;
  const selectedContractor = sessionStorage.getItem("workspaceContractor") || "";
  const tablePreferencesKey = `workforce-table-columns:${session.companyId}:${selectedContractor || "default"}:${session.id}`;
  const exportUrl = `/api/export?month=${month}${selectedContractor ? "&contractorId=" + encodeURIComponent(selectedContractor) : ""}`;
  function exportAttendanceCsv() {
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const rows = [["Worker", "Worker ID", "Category", "Status", "In time", "Out time", "Working hours", "Overtime hours", "Remarks"],
      ...attendanceFiltered.map(w => {
        const saved = w.attendance.find(a => a.day === day), entry = entries[w.id];
        return [w.name, w.code, w.category, entry?.status ?? saved?.status ?? "NOT_RECORDED", entry?.checkIn ?? saved?.checkIn ?? "",
          entry?.checkOut ?? saved?.checkOut ?? "", String(entry?.hours ?? saved?.hours ?? ""),
          String(entry?.overtimeHours ?? saved?.overtimeHours ?? "0"), entry?.remarks ?? saved?.remarks ?? ""];
      })];
    const blob = new Blob([rows.map(row => row.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `attendance-${day}.csv`; link.click(); URL.revokeObjectURL(url);
  }
  return <div className="app">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Icon name="building" size={25} /></div>
        <div><strong>Workforce</strong><small>Contractor workspace</small></div></div>
      <nav aria-label="Workspace navigation">{navigation.map(group => {
        const items = group.items.filter(p => !["Company", "Accounts", "Billing", "Activity"].includes(p) || session.role === "ADMIN");
        return <div className="nav-group" key={group.label}><div className="side-label">{group.label}</div>
          {items.map(p => <button key={p} aria-current={page === p ? "page" : undefined} className={page === p ? "nav-active" : ""} onClick={() => {
            setPage(p); setMessage(""); setError(""); setSearch("");
          }}><Icon name={p} /><span>{p}</span></button>)}</div>;
      })}</nav>
      <div className="side-bottom"><div className="contractor-icon"><Icon name="building" /></div>
        <div><strong>{data?.contractor.name ?? "Contractor"}</strong><small>Contractor workspace</small></div></div>
    </aside>
    <div className="content">
      <header className="topbar"><div className="crumb">Workspace <span aria-hidden="true">/</span> <strong>{page}</strong></div>
        <div className="top-right"><button className="outline" onClick={() => openWorker(month)}>Preview worker portal →</button>
          <RecoverySettings />
          <button className="outline" onClick={logout}>Sign out</button>
          <span className="demo-pill"><i /> Workspace active</span></div></header>
      <main>
        {(["Company setup", "Accounts", "Pay rules", "Workbook", "AI assistant", "Notifications"] as Page[]).includes(page) &&
          <button className="settings-back" onClick={() => setPage("Settings")}>← Workspace settings</button>}
        {page === "Overview" && setupComplete === false && <section className="setup-banner">
          <div><strong>Set up your company from Excel</strong><p>Import your existing workers and payroll formulas when you’re ready.</p></div>
          <button className="primary" onClick={() => setPage("Company setup")}>Start setup →</button>
        </section>}
        <div className="page-head"><div><div className="eyebrow">CONTRACTOR WORKSPACE</div>
          <h1>{page === "Overview" ? "Overview" : page}</h1>
          <p>{page === "Overview" ? "Your workforce and payroll at a glance." :
            { Workers: "Manage your contractor's worker roster.", Attendance: "Record daily attendance and working hours.",
              Payroll: "Review monthly base earnings and balances.", Payments: "Track payments for the selected wage month.",
              Queries: "Review questions submitted by workers.",
              "Import history": "Review previous Excel imports and restore attendance safely.",
              Reports: "Download monthly payroll and attendance reports.",
              Workbook: "Every source row and column, including formulas and saved values.",
              Notifications: "Manage WhatsApp consent and review queued updates.",
              "Pay rules": "Review and test this company’s per-day pay formula.",
              "AI assistant": "Manage approved policies and review AI suggestions.",
              Accounts: "Manage local account access.",
              Billing: "Manage your company subscription and usage.",
              Company: "Review all contractor workspaces in your company.",
              Activity: "See who changed company records and when.",
              "Company setup": "Set up payroll using your company’s Excel workbook.",
              Settings: "Manage the contractor's monthly budget." }[page]}</p></div>
          <div className="head-actions"><label className="month-picker"><Icon name="calendar" size={17} />
            <input aria-label="Wage month" type="month" value={month} onChange={e => changeMonth(e.target.value)} /></label>
              {page === "Payments" && <button className="primary" onClick={() => openModal("payment")}><Icon name="plus" size={17} /> Record payment</button>}
              {page === "Payroll" && <a className="outline" href={exportUrl}><Icon name="download" size={17} /> Export Excel</a>}
          </div>
        </div>
        {error && <div className="alert error">{error}</div>}{message && <div className="alert success">{message}</div>}
        {!data ? <div className="card empty">{error ? <>
          <p>Dashboard could not be loaded.</p><button className="outline" onClick={() => void refresh().catch(e => setError(String(e)))}>Retry</button>
        </> : "Loading dashboard…"}</div> : <>
          {page === "Company setup" && <CompanySetup api={api} month={month} />}
          {page === "Overview" && <>
            <div className="metrics">
              {([
                ["Total workers", String(total), "Contractor roster", "people", "blue"],
                ["Gross earnings", money(data.totals.earned), monthLabel(month), "money", "violet"],
                ["Payments made", money(data.totals.paid), "Recorded this wage period", "Payments", "green"],
                ["Recorded balance", money(data.totals.due), "Known payroll less recorded payments", "Payroll", "amber"],
              ] as const).map(([label, value, sub, icon, tone]) => <div className="metric card" key={label}>
                <div className={`metric-icon ${tone}`}><Icon name={icon} size={21} /></div>
                <small>{label}</small><strong>{value}</strong><span>{sub}</span></div>)}
            </div>
            {data.missingPayroll > 0 && <div className="alert">Payroll results are missing for {data.missingPayroll} workers. Totals include known amounts only.</div>}
            <div className="analytics">
              <section className="card chart-card"><div className="card-head"><div><h2>Attendance overview</h2>
                <p>Daily attendance · {monthLabel(month)}</p></div></div>
                <AttendanceChart data={data} />
                <div className="legend"><span><i className="present-bar" /> Present</span><span><i className="absent-bar" /> Absent</span></div>
              </section>
              <section className="card budget-card"><h2>Budget utilization</h2><p>Gross earnings against monthly budget</p>
                <div className="budget-visual" style={{ "--budget-progress": Math.min(100, Math.max(0, percent)) + "%" } as React.CSSProperties}>
                  <div className="budget-ring"><div className="budget-value">{budget ? percent + "%" : "—"}<small>utilized</small></div></div>
                </div>
                <div className="budget-lines"><div><span>Base earnings</span><strong>{money(spent)}</strong></div>
                  <div><span>Monthly budget</span><strong>{money(data.contractor.budget)}</strong></div></div>
                <div className="today-strip"><Icon name="clock" size={17} /><span>{data.contractor.normalHours} hours per normal day</span></div>
              </section>
            </div>
          </>}
          {page === "Workers" && <WorkerOnboarding workers={data.workers} api={api} onSaved={() => refresh()} />}
          {page === "Workers" && <section className="card roster"><div className="worker-roster-filter"><strong>Employees Search Filter</strong>
            <div><input type="search" aria-label="Search workers by name, ID or father or husband name" placeholder="Search name, code, or father / husband name…" value={search} onChange={e => setSearch(e.target.value)} />
              <select aria-label="Filter by employee type" value={workerTypeFilter} onChange={e => setWorkerTypeFilter(e.target.value)}>
                <option value="ALL">All Employee Types</option><option value="PERMANENT">Permanent</option><option value="TEMPORARY">Temporary</option><option value="UNSPECIFIED">Not set</option></select>
              <select aria-label="Filter by attendance status" value={workerAttendanceFilter} onChange={e => setWorkerAttendanceFilter(e.target.value)}>
                <option value="ALL">All Attendance Status</option>{["NOT_RECORDED", "PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"].map(status =>
                  <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></div>
            <small>Attendance status is based on {day}. Showing {filteredWorkers.length} of {total} employees.</small></div>
            {unsetShownWorkers.length > 0 && <div className="worker-classify-toolbar">
              <label className="worker-classify-select-all"><input type="checkbox" checked={allUnsetShownSelected} onChange={toggleShownUnsetWorkers} />
                Select all {unsetShownWorkers.length} “Not set” workers shown</label>
              {selectedWorkerIds.size > 0 && <>
                <span className="worker-classify-count">{selectedWorkerIds.size} selected</span>
                <label>Set as<select value={classificationType} onChange={event => setClassificationType(event.target.value as "PERMANENT" | "TEMPORARY")}>
                  <option value="PERMANENT">Permanent</option><option value="TEMPORARY">Temporary</option></select></label>
                {classificationType === "TEMPORARY" && <label>Temporary type<select value={classificationTemporaryType}
                  onChange={event => setClassificationTemporaryType(event.target.value as "REUSABLE" | "ONE_DAY")}>
                  <option value="REUSABLE">Reusable worker</option><option value="ONE_DAY">One day only</option></select></label>}
                <button className="primary" disabled={busy} onClick={() => void classifyImportedWorkers()}>
                  {busy ? "Saving…" : `Assign type to ${selectedWorkerIds.size}`}</button>
                <button className="outline" disabled={busy} onClick={() => setSelectedWorkerIds(new Set())}>Clear selection</button>
              </>}
            </div>}
            <WorkerTable workers={filteredWorkers} onSelect={setSelectedWorker} preferencesKey={tablePreferencesKey}
              selectedWorkerIds={selectedWorkerIds} onToggleWorker={toggleWorkerSelection} /></section>}
          {page === "Workers" && <WorkerAccess workers={data.workers} search={search} />}
          {page === "Attendance" && <><section className="card roster"><div className="card-head"><div><h2>Daily attendance</h2><p>1. Choose a date · 2. Mark workers · 3. Save</p></div>
            <input type="date" aria-label="Attendance date" value={day} min={month + "-01"}
              max={month + "-" + String(data.chart.length).padStart(2, "0")} onChange={e => e.target.value && setDay(e.target.value)} /></div>
            <div className="attendance-search"><input type="search" aria-label="Search attendance by worker name, ID or category"
              placeholder="Search worker name or ID…" value={search} onChange={e => setSearch(e.target.value)} />
              <select aria-label="Filter by worker category" value={attendanceTypeFilter} onChange={e => setAttendanceTypeFilter(e.target.value)}>
                <option value="ALL">All worker types</option>{[...new Set(data.workers.map(w => w.category))].filter(Boolean).map(category =>
                  <option key={category} value={category}>{category}</option>)}</select>
              <select aria-label="Filter by attendance status" value={attendanceStatusFilter} onChange={e => setAttendanceStatusFilter(e.target.value)}>
                <option value="ALL">All attendance statuses</option>{["NOT_RECORDED", "PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"].map(status =>
                  <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select>
              <button className="outline attendance-export" onClick={exportAttendanceCsv}>Export CSV</button>
              <small>Showing {attendanceFiltered.length} of {total} workers</small></div>
            <p className="attendance-help">Enter working hours and overtime separately. Overtime is sent to this company’s Excel payroll formula.</p>
            <div className="attendance-day-summary" aria-label="Daily attendance summary">
              <div><small>Present</small><strong>{daySummary.present}</strong></div><div><small>Absent</small><strong>{daySummary.absent}</strong></div>
              <div><small>Partial shifts</small><strong>{daySummary.half}</strong></div><div><small>Leave / off</small><strong>{daySummary.off}</strong></div>
              <div><small>Working hours</small><strong>{daySummary.hours.toFixed(2)}</strong></div><div><small>Overtime hours</small><strong>{daySummary.overtime.toFixed(2)}</strong></div>
            </div>
            <div className="toolbar"><button className="outline" disabled={!attendanceFiltered.length} onClick={() => setEntries(old => ({
              ...old, ...Object.fromEntries(attendanceFiltered.map(w => {
                const saved = w.attendance.find(a => a.day === day), previous = old[w.id];
                return [w.id, { status: "PRESENT", hours: previous?.hours ?? Number(saved?.hours ?? data.contractor.normalHours),
                  overtimeHours: previous?.overtimeHours ?? Number(saved?.overtimeHours ?? 0),
                  checkIn: previous?.checkIn ?? saved?.checkIn ?? "", checkOut: previous?.checkOut ?? saved?.checkOut ?? "",
                  remarks: previous?.remarks ?? saved?.remarks ?? "" }];
              }))
            }))}>{search.trim() || attendanceTypeFilter !== "ALL" || attendanceStatusFilter !== "ALL" ? "Mark shown present" : "Bulk all present"}</button>
              <button className="primary" disabled={busy} onClick={saveDraft}>Save attendance</button>
              <button className="outline" onClick={() => setAttendanceImport(!attendanceImport)}>{attendanceImport ? "Hide Excel import" : "Import Excel"}</button>
              {drafts.length > 0 && <button className="outline" disabled={busy || !online} onClick={() => void syncDrafts()}>Sync {drafts.length} draft(s)</button>}</div>
            <details><summary>Offline attendance on this device</summary>
              <p>Save this month’s worker names and attendance locally only on a trusted device. Sign out to remove the saved roster.</p>
              {!import.meta.env.PROD && <p>Offline startup requires the production build. In development, the offline page must already be open.</p>}
              <button className="outline" onClick={() => {
                if (offlineEnabled) { clearOfflineRoster(); setOfflineEnabled(false); }
                else if (window.confirm("Save this worker roster on this trusted device for offline attendance?")) setOfflineEnabled(true);
              }}>{offlineEnabled ? "Remove offline roster" : "Enable offline roster"}</button>
              {offlineEnabled && <a className="outline" href="/?offline=attendance">Open offline attendance</a>}
            </details>
            {drafts.map(d => <div className="setting-line" key={d.id}><span>{d.day} · {d.entries.length} pending changes</span>
              <DraftReview draft={d} api={api} save={entries => {
                persist(drafts.flatMap(x => x.id !== d.id ? [x] : entries.length ? [{ ...x, entries }] : []));
                setMessage("Draft reviewed. Sync when ready.");
              }} />
              <button className="outline" onClick={() => { if (window.confirm("Discard this local draft?")) {
                persist(drafts.filter(x => x.id !== d.id)); setMessage("Draft discarded.");
              } }}>Discard</button></div>)}
            {data.workers.some(w => w.pendingShifts?.length) && <div className="card settings"><h3>Confirm stopped shifts</h3>
              <p>Review actual hours before saving them to attendance.</p>{data.workers.flatMap(w => (w.pendingShifts ?? []).map(s =>
                <ShiftReview key={w.id + s.day} worker={w} shift={s} save={hours => confirmShift(w.id, s.day, hours)} />))}</div>}
            <div className="table-wrap attendance-table"><table><thead><tr><th>Worker</th><th>Category</th><th>Status</th><th>In time</th><th>Out time</th><th>Working hrs</th><th>Overtime hrs</th><th>Remarks</th><th>Shift</th></tr></thead><tbody>
              {attendanceFiltered.map(w => <tr key={w.id}><td><strong>{w.name}</strong><small>{w.code}</small></td>
                <td>{w.category}</td>
                <td><select aria-label={"Attendance for " + w.name} value={entries[w.id]?.status ?? "NOT_RECORDED"} onChange={e => setEntries(old => ({
                  ...old, [w.id]: { ...(old[w.id] ?? { status: "NOT_RECORDED", hours: data.contractor.normalHours,
                    overtimeHours: 0, checkIn: "", checkOut: "", remarks: "" }), status: e.target.value },
                }))}>{["NOT_RECORDED", "PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"].map(s =>
                  <option key={s} value={s}>{({ NOT_RECORDED: "Not recorded", PRESENT: "Present", ABSENT: "Absent", WEEKLY_REST: "Weekly rest", HOLIDAY: "Holiday", LEAVE: "Leave" } as Record<string, string>)[s]}</option>)}</select></td><td>
                  <input aria-label={"In time for " + w.name} type="time" className="attendance-time" disabled={entries[w.id]?.status !== "PRESENT"} value={entries[w.id]?.checkIn ?? ""}
                    onChange={e => setEntries(old => { const entry = { ...old[w.id], checkIn: e.target.value };
                      const span = workedHours(entry.checkIn, entry.checkOut); if (span !== null) entry.hours = span;
                      return { ...old, [w.id]: entry }; })} /></td><td>
                  <input aria-label={"Out time for " + w.name} type="time" className="attendance-time" disabled={entries[w.id]?.status !== "PRESENT"} value={entries[w.id]?.checkOut ?? ""}
                    onChange={e => setEntries(old => { const entry = { ...old[w.id], checkOut: e.target.value };
                      const span = workedHours(entry.checkIn, entry.checkOut); if (span !== null) entry.hours = span;
                      return { ...old, [w.id]: entry }; })} /></td><td>
                  <input aria-label={"Working hours for " + w.name} className="hours-input" type="number" min="0" max="24" step=".25"
                  disabled={entries[w.id]?.status !== "PRESENT"} value={entries[w.id]?.hours ?? 8} onChange={e => setEntries(old => ({
                    ...old, [w.id]: { ...old[w.id], hours: Number(e.target.value) },
                  }))} /></td><td><input aria-label={"Overtime hours for " + w.name} className="hours-input overtime-input" type="number" min="0" max="24" step=".25"
                    disabled={entries[w.id]?.status !== "PRESENT"} value={entries[w.id]?.overtimeHours ?? 0} onChange={e => setEntries(old => ({
                      ...old, [w.id]: { ...old[w.id], overtimeHours: Number(e.target.value) },
                    }))} /></td><td><input aria-label={"Remarks for " + w.name} className="attendance-remarks" maxLength={500} placeholder="Optional note"
                    value={entries[w.id]?.remarks ?? ""} onChange={e => setEntries(old => ({ ...old, [w.id]: { ...old[w.id], remarks: e.target.value } }))} /></td><td>{w.activeShift ? <button className="outline" disabled={busy} onClick={() => void shiftAction(w.id, true)}>Stop shift</button> :
                    day === todayIndia() && !w.attendance.some(a => a.day === day) && !w.pendingShifts?.some(s => s.day === day) && <button className="outline" disabled={busy} onClick={() => void shiftAction(w.id, false)}>Start shift</button>}</td>
                </tr>)}</tbody></table>{!attendanceFiltered.length && <p className="empty">No workers match these filters.</p>}</div></section>
            {attendanceImport && <AttendanceImport key={month} month={month} api={api} onSaved={() => refresh()} />}</>}
          {page === "Payroll" && <>
            <PayRules compact month={month} api={api} onApproved={() => refresh()} onSetup={() => setPage("Company setup")} />
            {data.workers.some(w => w.payrollStale) && <div className="alert">Attendance, rates or rules changed after approval. Recalculate and review this month before relying on its payroll amounts.</div>}
            <section className="card roster"><div className="card-head"><div><h2>Worker payroll</h2>
            <p>Amounts for {monthLabel(month)} · Showing {filtered.length} of {total} workers</p></div>
            <input type="search" aria-label="Search payroll by worker name, ID or category" placeholder="Search workers…" value={search} onChange={e => setSearch(e.target.value)} /></div>
            {data.missingPayroll > 0 && <div className="alert">Payroll is unavailable for {data.missingPayroll} workers. Totals include known amounts only.</div>}
            <WorkerTable workers={filtered} onSelect={setSelectedWorker} preferencesKey={tablePreferencesKey} /></section></>}
          {page === "Payments" && <><section className="card roster"><div className="card-head"><div><h2>Payment history</h2>
            <p>Payments allocated to {monthLabel(month)}</p></div></div><div className="table-wrap"><table><thead>
              <tr><th>Worker</th><th>Date</th><th>Method</th><th>Amount</th></tr></thead><tbody>
              {data.workers.flatMap(w => w.payments.map(p => <tr key={p.id}><td><strong>{w.name}</strong><small>{w.code}</small></td>
                <td>{dateLabel(p.day)}</td><td>{p.method ?? "—"}</td><td>{money(p.amount)}</td></tr>))}
            </tbody></table>{!data.workers.some(w => w.payments.length) && <p className="empty">No payments recorded.</p>}</div></section>
            <Reconciliation api={api} workers={data.workers} month={month} refresh={() => void refresh()} /></>}
          {page === "Import history" && <ImportHistory api={api} refresh={() => void refresh()} />}
          {page === "Reports" && <Reports month={month} />}
          {page === "Workbook" && <section className="card settings"><h2>Archived source workbook</h2>
            <p>This is a read-only copy kept for payroll review. Upload attendance from the Attendance page.</p>
            <WorkbookView /></section>}
          {page === "Notifications" && <NotificationsPanel workers={data.workers} api={api} />}
          {page === "Pay rules" && <PayRules month={month} api={api} onApproved={() => refresh()} />}
          {page === "AI assistant" && <AssistantPanel month={month} api={api} openPage={p => setPage(p)} review={(gross, net) => {
            if (gross && net) sessionStorage.setItem("pay-rule-draft", JSON.stringify({ gross, net }));
            setPage("Pay rules"); setMessage(""); setError("");
          }} />}
          {page === "Accounts" && session.role === "ADMIN" && <>
            <ContractorWorkspaces onSelect={id => { sessionStorage.setItem("workspaceContractor", id); window.location.reload(); }} />
            <AccountsPanel api={api} openWorkers={openWorkerAccess} /></>}
          {page === "Billing" && session.role === "ADMIN" && <CompanyBilling />}
          {page === "Activity" && session.role === "ADMIN" && <ActivityLog api={api} />}
          {page === "Company" && session.role === "ADMIN" && <CompanyOverview month={month} onSelect={id => {
            sessionStorage.setItem("workspaceContractor", id); window.location.reload();
          }} />}
          {page === "Queries" && <section className="card settings"><h2>Worker queries</h2>
            {!queries.length ? <p className="empty">No worker queries yet.</p> : queries.map(q =>
              <div className="setting-line" key={q.id}><div><strong>{q.worker.name} · {q.worker.workerCode}</strong>
                <p>{q.kind === "WAGE_DISPUTE" ? "Wage dispute" : "Query"} · {q.queriedOn.slice(0, 10)} · {q.message}</p>
                {q.response && <p>Response · {q.response}</p>}
                {q.status !== "RESOLVED" && <form onSubmit={e => {
                  e.preventDefault(); const form = new FormData(e.currentTarget); const response = String(form.get("response") || "");
                  const status = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "RESOLVED";
                  const resolutionType = String(form.get("resolutionType") || "");
                  void action(async () => { await api(`/api/query-inbox/${q.id}/resolve`, { response, status, resolutionType,
                    correctionRunId: resolutionType === "CORRECTED" ? q.eligibleRunId : undefined });
                    setQueries(await api("/api/query-inbox")); }, status === "RESOLVED" ? "Query resolved." : "Review updated.");
                }}><input name="response" placeholder="Explain the resolution" required maxLength={1000} />
                  {q.kind === "WAGE_DISPUTE" && <select name="resolutionType" defaultValue="EXPLAINED">
                    <option value="EXPLAINED">Explanation provided</option><option value="NO_CHANGE">Reviewed, no change</option>
                    <option value="CORRECTED" disabled={!q.eligibleRunId}>Corrected in a new payroll run</option></select>}
                  <button className="outline" value="IN_REVIEW">Mark in review</button>
                  <button className="outline" value="RESOLVED">Resolve</button></form>}
              </div><Badge status={q.status} /></div>)}</section>}
          {page === "Settings" && <><section className="card settings"><h2>Contractor details</h2>
            <div className="setting-line"><span>Contractor</span><strong>{data.contractor.name}</strong></div>
            <div className="setting-line"><span>Monthly budget</span><strong>{money(data.contractor.budget)}</strong></div>
            <div className="setting-line"><span>Normal working day</span><strong>{data.contractor.normalHours} hours</strong></div>
            <button className="primary" onClick={() => openModal("budget")}>Edit budget</button></section>
            <WageReview api={api} month={month} />
            <section className="card settings"><details className="tools-disclosure"><summary>Company setup and advanced tools</summary>
              <p>Open these for initial setup or when the company changes its workbook or pay formula.</p>
              <div className="settings-links">{([
                ["Company setup", "Import a company workbook or update its saved setup"],
                ["Pay rules", "Advanced formula settings and review history"], ["Workbook", "Inspect archived source sheets and formulas"],
                ["AI assistant", "Get help with workspace tasks"], ["Notifications", "Manage WhatsApp consent and updates"],
              ] as [Page, string][]).map(([target, description]) => <button key={target} onClick={() => setPage(target)}>
                <span><strong>{target}</strong><small>{description}</small></span><b>→</b></button>)}</div>
            </details></section></>}
        </>}
        <footer>Company payroll uses the formulas saved during setup. Payments are recorded separately.</footer>
      </main>
    </div>
    {selectedWorker && <WorkerDetail worker={selectedWorker} month={month} close={() => setSelectedWorker(null)} saveRate={async values => {
      await api("/api/worker-rates", values); const next = await refresh();
      setSelectedWorker(next.workers.find(w => w.id === values.workerId) ?? null);
    }} recordPayment={() => {
      const id = selectedWorker.id; setSelectedWorker(null); openModal("payment", id);
    }} convertWorker={async values => {
      const id = selectedWorker.id; await api(`/api/workers/${id}/convert-to-permanent`, values);
      const next = await refresh(); setSelectedWorker(next.workers.find(w => w.id === id) ?? null);
    }} />}
    {modal && <div className="overlay"><div className="dialog" role="dialog" aria-modal="true">
      <div className="card-head"><h2>{modal === "payment" ? "Record payment" : "Edit monthly budget"}</h2>
        <button className="close" onClick={() => setModal(null)}>×</button></div>
      <form onSubmit={submit}>
        {modal === "payment" && <>
          <label>Worker<select name="workerId" value={paymentWorker} onChange={e => { setPaymentWorker(e.target.value); setPaymentAmount(""); }} required><option value="" disabled>Select worker</option>{data?.workers.map(w => <option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select></label>
          {paymentWorker && <div className="payment-summary"><span>Balance due <strong>{money(data?.workers.find(w => w.id === paymentWorker)?.due ?? null)}</strong></span>
            {Number(data?.workers.find(w => w.id === paymentWorker)?.due ?? 0) > 0 && <button type="button" className="outline" onClick={() =>
              setPaymentAmount(data?.workers.find(w => w.id === paymentWorker)?.due ?? "")}>Use balance</button>}</div>}
          {data?.workers.find(w => w.id === paymentWorker)?.components.some(c => /adv|a\.chgrs/i.test(c.label) && Number(c.amount) > 0) &&
            <p className="payment-warning">The saved Excel advance is already deducted. Avoid recording that same advance again as a payment.</p>}
          <label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} required /></label>
          <label>Payment date<input name="day" type="date" defaultValue={todayIndia()} required /></label>
          <label>Method<select name="method"><option>Bank transfer</option><option>Cash</option><option>Other</option></select></label>
          <details><summary>Separate payment with matching details</summary>
            <label>Reason for recording a duplicate match<input name="duplicateReason" maxLength={1000} /></label>
          </details>
          <p>Records a payment already made for {monthLabel(month)}. The app does not transfer money.</p>
        </>}
        {modal === "budget" && <label>Monthly budget (₹)<input name="amount" type="number" min="0" step=".01"
          defaultValue={data?.contractor.budget ?? ""} required /></label>}
        {error && <div className="alert error">{error}</div>}
        <button className="primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save"}</button>
      </form>
    </div></div>}
  </div>;
}
function Root({ session, logout }: { session: Session; logout: () => void }) {
  const [month, setMonth] = useState("");
  const [error, setError] = useState("");
  const [workerMonth, setWorkerMonth] = useState<string | null>(null);
  const [billingStatus, setBillingStatus] = useState("");
  useEffect(() => { api("/api/workspace").then(r => { setMonth(r.month); setBillingStatus(r.subscriptionStatus); }).catch(e => setError(e.message)); }, []);
  if (["EXPIRED", "SUSPENDED", "UNASSIGNED"].includes(billingStatus)) return <main className="card settings">
    <h1>Subscription renewal required</h1>{session.role === "ADMIN" ? <CompanyBilling /> : <p>Contact your company administrator to renew access.</p>}
    <button className="outline" onClick={() => { clearOfflineRoster(); logout(); }}>Sign out</button></main>;
  const signOut = () => { clearOfflineRoster(); logout(); };
  return month ? session.role === "WORKER" ? <WorkerPortal month={month} close={signOut} authenticatedWorker workerId={session.workerId ?? ""} /> :
    workerMonth ? <WorkerPortal month={workerMonth} close={() => setWorkerMonth(null)} /> :
    <App initialMonth={month} openWorker={setWorkerMonth} session={session} logout={signOut} /> : <div className="card empty">{error || "Loading workspace…"}</div>;
}
const portal = new URLSearchParams(window.location.search).get("portal");
const offlinePage = new URLSearchParams(window.location.search).get("offline") === "attendance" || (!navigator.onLine && !portal);
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
createRoot(document.getElementById("root")!).render(offlinePage ? <OfflineAttendance /> : portal === "platform" ? <PlatformConsole /> :
  portal === "plans" ? <PublicPlans /> : <AuthGate>{(session, logout) => <Root session={session} logout={logout} />}</AuthGate>);
