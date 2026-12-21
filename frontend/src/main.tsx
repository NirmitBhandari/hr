import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { WorkerPortal } from "./WorkerPortal.js";

type Attendance = { day: string; status: string; hours: string | null };
type Payment = { id: string; day: string; amount: string; method: string | null };
type Worker = {
  id: string; code: string; name: string; category: string; rate: string | null; basis: string | null;
  hours: string; earned: string | null; paid: string; due: string | null; paySource: string;
  attendance: Attendance[]; payments: Payment[];
};
type Dashboard = {
  month: string; today: string; contractor: { name: string; budget: string | null; normalHours: number };
  missingPayroll: number;
  workers: Worker[]; todayPresent: number;
  totals: { earned: string; paid: string; due: string; hours: string };
  chart: { day: number; present: number; absent: number; hours: number }[];
};
type Page = "Overview" | "Workers" | "Attendance" | "Payroll" | "Payments" | "Queries" | "Workbook" | "Settings";
type Modal = "worker" | "payment" | "budget" | null;
const pages: Page[] = ["Overview", "Workers", "Attendance", "Payroll", "Payments", "Queries", "Workbook", "Settings"];
const paths: Record<Page | "calendar" | "money" | "clock" | "people" | "download" | "plus" | "check" | "building", string> = {
  Overview: "M3 3h8v8H3z M13 3h8v5h-8z M13 10h8v11h-8z M3 13h8v8H3z",
  Workers: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 21v-2a4 4 0 0 0-3-3.9 M16 3.2a4 4 0 0 1 0 7.6",
  Attendance: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M14 14h2",
  Payroll: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6",
  Payments: "M3 6h18v13H3z M3 10h18 M7 15h4",
  Settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2",
  Workbook: "M4 3h16v18H4z M4 9h16 M4 15h16 M10 3v18",
  Queries: "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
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
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(n));
const todayIndia = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const monthLabel = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dateLabel = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
async function api(path: string, body?: unknown) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}
function Badge({ status }: { status: string }) {
  return <span className={`badge ${status.toLowerCase()}`}>{status.replaceAll("_", " ")}</span>;
}
function WorkerTable({ workers, onSelect }: { workers: Worker[]; onSelect?: (w: Worker) => void }) {
  return <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Category</th><th>Hours</th>
    <th>Gross earned</th><th>Recorded paid</th><th>Balance</th></tr></thead><tbody>
    {workers.map((w, i) => <tr key={w.id} className={onSelect ? "clickable" : ""}>
      <td><div className="person"><span className={`avatar color-${i % 5}`}>{w.name.trim().slice(0, 1).toUpperCase()}</span>
        <span>{onSelect ? <button className="text-link" onClick={() => onSelect(w)}>{w.name}</button> : <strong>{w.name}</strong>}
          <small>{w.code}</small></span></div></td>
      <td><span className="category-tag">{w.category}</span></td><td>{w.hours}</td><td>{money(w.earned)}</td><td>{money(w.paid)}</td>
      <td><strong>{money(w.due)}</strong></td></tr>)}
    </tbody></table>{!workers.length && <p className="empty">No workers in this view.</p>}</div>;
}
function WorkerDetail({ worker: w, month, close }: { worker: Worker; month: string; close: () => void }) {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [close]);
  return <div className="overlay drawer-overlay" onMouseDown={close}>
    <section className="drawer" role="dialog" aria-modal="true" aria-label="Worker details" onMouseDown={e => e.stopPropagation()}>
      <div className="drawer-head"><span className="eyebrow">WORKER PROFILE</span><button className="close" onClick={close} aria-label="Close worker details" autoFocus>×</button></div>
      <div className="profile-heading"><span className="avatar color-0">{w.name.slice(0, 1)}</span>
        <div><h2>{w.name}</h2><p>{w.code} · {w.category}</p></div></div>
      <div className="detail-stats">
        <div><small>Rate</small><strong>{money(w.rate)} {w.basis ? `/ ${w.basis.toLowerCase()}` : ""}</strong></div>
        <div><small>Hours</small><strong>{w.hours}</strong></div>
        <div><small>Gross earned</small><strong>{money(w.earned)}</strong></div>
        <div><small>Recorded balance</small><strong>{money(w.due)}</strong></div>
      </div>
      <h3>Attendance · {monthLabel(month)}</h3>
      <div className="mini-calendar">{Array.from({ length: days }, (_, i) => {
        const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
        return <div key={i} className={`mini-day ${a?.status.toLowerCase() ?? "not_recorded"}`}
          title={a ? `${a.status} · ${a.hours ?? "—"} hours` : "Not recorded"}>
          <strong>{i + 1}</strong><small>{a?.status === "PRESENT" ? `${a.hours}h` : a?.status === "ABSENT" ? "Absent" : a?.status === "WEEKLY_REST" ? "Rest" : a?.status === "HOLIDAY" ? "Holiday" : "—"}</small>
        </div>;
      })}</div>
      <p className="detail-note">{w.paySource === "EXCEL_SNAPSHOT" ? "Payroll uses the saved Excel result." : "Payroll may require review."}</p>
    </section>
  </div>;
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
  columns: { number: number; name: string }[];
  rows: { row: number; cells: { column: number; text: string; formula?: string; value: unknown }[] }[];
};
function WorkbookView() {
  const [sheet, setSheet] = useState(0);
  const [row, setRow] = useState(1);
  const [col, setCol] = useState(1);
  const [formulas, setFormulas] = useState(false);
  const [view, setView] = useState<ArchivePage | null>(null);
  const [error, setError] = useState("");
  const [cellDetail, setCellDetail] = useState<{ address: string; text: string; formula?: string; value: unknown } | null>(null);
  useEffect(() => {
    let cancelled = false;
    api(`/api/workbook?sheet=${sheet}&row=${row}&column=${col}`).then((p: ArchivePage) => {
      if (!cancelled) { setView(p); setError(""); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [sheet, row, col]);
  return <section className="card roster">
    <div className="card-head"><div><h2>Source workbook</h2>
      <p>All source rows and columns. Blank cells are preserved by position.</p></div></div>
    {error && <div className="alert error">{error}</div>}
    <div className="archive-tools">
      <label>Sheet <select value={sheet} onChange={e => { setSheet(Number(e.target.value)); setRow(1); setCol(1); }}>
        {view?.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
      </select></label>
      <label><input type="checkbox" checked={formulas} onChange={e => setFormulas(e.target.checked)} /> Show formulas</label>
    </div>
    {view && <>
      <div className="archive-tools">
        <button className="outline" disabled={row === 1} onClick={() => setRow(Math.max(1, row - 25))}>← Rows</button>
        <span>Rows {view.rowStart}–{view.rowEnd} of {view.rowCount}</span>
        <button className="outline" disabled={view.rowEnd >= view.rowCount} onClick={() => setRow(row + 25)}>Rows →</button>
        <button className="outline" disabled={col === 1} onClick={() => setCol(Math.max(1, col - 12))}>← Columns</button>
        <span>Columns {view.columns[0]?.name}–{view.columns.at(-1)?.name} of {view.columnCount}</span>
        <button className="outline" disabled={view.columnEnd >= view.columnCount} onClick={() => setCol(col + 12)}>Columns →</button>
      </div>
      <div className="table-wrap archive-grid"><table><thead><tr><th>Row</th>
        {view.columns.map(c => <th key={c.number}>{c.name}</th>)}</tr></thead><tbody>
        {view.rows.map(r => <tr key={r.row}><th>{r.row}</th>{view.columns.map(c => {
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
function App({ initialMonth, openWorker }: { initialMonth: string; openWorker: (month: string) => void }) {
  const [page, setPage] = useState<Page>("Overview");
  const [month, setMonth] = useState(initialMonth);
  const [day, setDay] = useState(initialMonth === todayIndia().slice(0, 7) ? todayIndia() : initialMonth + "-01");
  const [data, setData] = useState<Dashboard | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [entries, setEntries] = useState<Record<string, { status: string; hours: number }>>({});
  const [busy, setBusy] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState<Worker | null>(null);
  const [queries, setQueries] = useState<{ id: string; message: string; status: string; queriedOn: string; worker: { name: string; workerCode: string } }[]>([]);
  useEffect(() => {
    if (page === "Queries") api("/api/query-inbox").then(setQueries).catch(e => setError(e.message));
  }, [page]);
  async function refresh(m = month) {
    const next: Dashboard = await api(`/api/dashboard?month=${m}`);
    setData(next); setError("");
    return next;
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
      next[w.id] = { status: a?.status ?? "NOT_RECORDED", hours: Number(a?.hours ?? data.contractor.normalHours) };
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
    if (modal === "worker") void action(() => api("/api/workers", form), "Worker added.");
    if (modal === "payment") void action(() => api("/api/payments", { ...form, month }), "Payment recorded.");
    if (modal === "budget") void action(() => api("/api/budget", form), "Budget updated.");
  }
  function openModal(m: Modal) { setError(""); setMessage(""); setModal(m); }
  const filtered = data?.workers.filter(w => `${w.name} ${w.code} ${w.category}`.toLowerCase().includes(search.toLowerCase())) ?? [];
  const budget = Number(data?.contractor.budget ?? 0);
  const spent = Number(data?.totals.earned ?? 0);
  const percent = budget ? Math.round(spent / budget * 100) : 0;
  const present = data?.todayPresent ?? 0;
  const total = data?.workers.length ?? 0;
  const exportUrl = `/api/export?month=${month}`;
  return <div className="app">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Icon name="building" size={25} /></div>
        <div><strong>Workforce</strong><small>Contractor workspace</small></div></div>
      <div className="side-label">WORKSPACE</div>
      <nav>{pages.map(p => <button key={p} className={page === p ? "nav-active" : ""} onClick={() => {
        setPage(p); setMessage(""); setError(""); setSearch("");
      }}><Icon name={p} /><span>{p}</span></button>)}</nav>
      <div className="side-bottom"><div className="contractor-icon"><Icon name="building" /></div>
        <div><strong>{data?.contractor.name ?? "Contractor"}</strong><small>Local workbook workspace</small></div></div>
    </aside>
    <div className="content">
      <header className="topbar"><div className="crumb">Workspace <span>/</span> <strong>{page}</strong></div>
        <div className="top-right"><button className="outline" onClick={() => openWorker(month)}>Worker portal →</button>
          <span className="demo-pill"><i /> Local workspace</span></div></header>
      <main>
        <div className="page-head"><div><div className="eyebrow">CONTRACTOR DASHBOARD</div>
          <h1>{page === "Overview" ? "Overview" : page}</h1>
          <p>{page === "Overview" ? "Your workforce and payroll at a glance." :
            { Workers: "Manage your contractor's worker roster.", Attendance: "Record daily attendance and working hours.",
              Payroll: "Review monthly base earnings and balances.", Payments: "Track payments for the selected wage month.",
              Queries: "Review questions submitted by workers.",
              Workbook: "Every source row and column, including formulas and saved values.",
              Settings: "Manage the contractor's monthly budget." }[page]}</p></div>
          <div className="head-actions"><label className="month-picker"><Icon name="calendar" size={17} />
            <input aria-label="Wage month" type="month" value={month} onChange={e => changeMonth(e.target.value)} /></label>
            {page === "Workers" ? <button className="primary" onClick={() => openModal("worker")}><Icon name="plus" size={17} /> Add worker</button> :
              page === "Payments" ? <button className="primary" onClick={() => openModal("payment")}><Icon name="plus" size={17} /> Record payment</button> :
              page === "Payroll" || page === "Overview" ? <a className="outline" href={exportUrl}><Icon name="download" size={17} /> Export Excel</a> : null}
          </div>
        </div>
        {error && <div className="alert error">{error}</div>}{message && <div className="alert success">{message}</div>}
        {!data ? <div className="card empty">Loading dashboard…</div> : <>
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
                <div className="budget-value">{budget ? percent + "%" : "—"}</div><div className="progress"><i style={{ width: `${Math.min(100, percent)}%` }} /></div>
                <div className="budget-lines"><div><span>Base earnings</span><strong>{money(spent)}</strong></div>
                  <div><span>Monthly budget</span><strong>{money(data.contractor.budget)}</strong></div></div>
                <div className="today-strip"><Icon name="clock" size={17} /><span>{data.contractor.normalHours} hours per normal day</span></div>
              </section>
            </div>
            <section className="card roster"><div className="card-head"><div><h2>Worker summary</h2><p>Monthly hours and earnings</p></div>
              <button className="outline" onClick={() => setPage("Workers")}>View workers →</button></div>
              <WorkerTable workers={data.workers.slice(0, 6)} onSelect={setSelectedWorker} /></section>
          </>}
          {page === "Workers" && <section className="card roster"><div className="card-head"><div><h2>Worker roster</h2><p>{total} workers</p></div>
            <input placeholder="Search workers…" value={search} onChange={e => setSearch(e.target.value)} /></div>
            <WorkerTable workers={filtered} onSelect={setSelectedWorker} /></section>}
          {page === "Attendance" && <section className="card roster"><div className="card-head"><div><h2>Daily attendance</h2><p>Changes are saved to PostgreSQL.</p></div>
            <input type="date" aria-label="Attendance date" value={day} min={month + "-01"}
              max={month + "-" + String(data.chart.length).padStart(2, "0")} onChange={e => e.target.value && setDay(e.target.value)} /></div>
            <div className="toolbar"><button className="outline" onClick={() => setEntries(Object.fromEntries(data.workers.map(w =>
              [w.id, { status: "PRESENT", hours: data.contractor.normalHours }])))}>Mark all present</button>
              <button className="primary" disabled={busy} onClick={() => void action(() => api("/api/attendance", {
                day, entries: Object.entries(entries).filter(([, v]) => v.status !== "NOT_RECORDED").map(([workerId, v]) => ({ workerId, ...v })),
              }), "Attendance saved.")}>Save attendance</button></div>
            <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Status</th><th>Hours</th></tr></thead><tbody>
              {data.workers.map(w => <tr key={w.id}><td><strong>{w.name}</strong><small>{w.code}</small></td>
                <td><select value={entries[w.id]?.status ?? "NOT_RECORDED"} onChange={e => setEntries(old => ({
                  ...old, [w.id]: { status: e.target.value, hours: old[w.id]?.hours ?? 8 },
                }))}>{["NOT_RECORDED", "PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"].map(s =>
                  <option key={s}>{s}</option>)}</select></td><td><input className="hours-input" type="number" min="0" max="24" step=".25"
                  disabled={entries[w.id]?.status !== "PRESENT"} value={entries[w.id]?.hours ?? 8} onChange={e => setEntries(old => ({
                    ...old, [w.id]: { ...old[w.id], hours: Number(e.target.value) },
                  }))} /></td></tr>)}</tbody></table></div></section>}
          {page === "Payroll" && <section className="card roster"><div className="card-head"><div><h2>Monthly payroll estimate</h2>
            <p>Imported amounts are saved Excel results. Attendance edits do not recalculate these snapshots. Payments shown are those recorded in this app.</p></div></div>
            {data.missingPayroll > 0 && <div className="alert">Payroll is unavailable for {data.missingPayroll} workers. Totals include known amounts only.</div>}
            <WorkerTable workers={data.workers} onSelect={setSelectedWorker} /></section>}
          {page === "Payments" && <section className="card roster"><div className="card-head"><div><h2>Payment history</h2>
            <p>Payments allocated to {monthLabel(month)}</p></div></div><div className="table-wrap"><table><thead>
              <tr><th>Worker</th><th>Date</th><th>Method</th><th>Amount</th></tr></thead><tbody>
              {data.workers.flatMap(w => w.payments.map(p => <tr key={p.id}><td><strong>{w.name}</strong><small>{w.code}</small></td>
                <td>{dateLabel(p.day)}</td><td>{p.method ?? "—"}</td><td>{money(p.amount)}</td></tr>))}
            </tbody></table>{!data.workers.some(w => w.payments.length) && <p className="empty">No payments recorded.</p>}</div></section>}
          {page === "Workbook" && <WorkbookView />}
          {page === "Queries" && <section className="card settings"><h2>Worker queries</h2>
            {!queries.length ? <p className="empty">No worker queries yet.</p> : queries.map(q =>
              <div className="setting-line" key={q.id}><div><strong>{q.worker.name} · {q.worker.workerCode}</strong>
                <p>{q.queriedOn.slice(0, 10)} · {q.message}</p></div><Badge status={q.status} /></div>)}</section>}
          {page === "Settings" && <section className="card settings"><h2>Contractor details</h2>
            <div className="setting-line"><span>Contractor</span><strong>{data.contractor.name}</strong></div>
            <div className="setting-line"><span>Monthly budget</span><strong>{money(data.contractor.budget)}</strong></div>
            <div className="setting-line"><span>Normal working day</span><strong>{data.contractor.normalHours} hours</strong></div>
            <button className="primary" onClick={() => openModal("budget")}>Edit budget</button></section>}
        </>}
        <footer>Local workspace · Excel payroll snapshots require review</footer>
      </main>
    </div>
    {selectedWorker && <WorkerDetail worker={selectedWorker} month={month} close={() => setSelectedWorker(null)} />}
    {modal && <div className="overlay"><div className="dialog" role="dialog" aria-modal="true">
      <div className="card-head"><h2>{modal === "worker" ? "Add worker" : modal === "payment" ? "Record payment" : "Edit monthly budget"}</h2>
        <button className="close" onClick={() => setModal(null)}>×</button></div>
      <form onSubmit={submit}>
        {modal === "worker" && <>
          <label>Worker name<input name="name" required /></label>
          <label>Worker code<input name="code" placeholder="W-1009" pattern="W-[0-9]+" required /></label>
          <label>Category<input name="category" placeholder="Helper" required /></label>
          <label>Hourly rate (₹)<input name="rate" type="number" min=".01" step=".01" required /></label>
          <label>Start date<input name="startsOn" type="date" defaultValue={todayIndia()} required /></label>
        </>}
        {modal === "payment" && <>
          <label>Worker<select name="workerId" required>{data?.workers.map(w => <option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select></label>
          <label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required /></label>
          <label>Payment date<input name="day" type="date" defaultValue={todayIndia()} required /></label>
          <label>Method<select name="method"><option>Bank transfer</option><option>Cash</option><option>Other</option></select></label>
          <p>Allocated to {monthLabel(month)}.</p>
        </>}
        {modal === "budget" && <label>Monthly budget (₹)<input name="amount" type="number" min="0" step=".01"
          defaultValue={data?.contractor.budget ?? ""} required /></label>}
        {error && <div className="alert error">{error}</div>}
        <button className="primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save"}</button>
      </form>
    </div></div>}
  </div>;
}
function Root() {
  const [month, setMonth] = useState("");
  const [error, setError] = useState("");
  const [workerMonth, setWorkerMonth] = useState<string | null>(null);
  useEffect(() => { api("/api/workspace").then(r => setMonth(r.month)).catch(e => setError(e.message)); }, []);
  return month ? workerMonth ? <WorkerPortal month={workerMonth} close={() => setWorkerMonth(null)} /> :
    <App initialMonth={month} openWorker={setWorkerMonth} /> : <div className="card empty">{error || "Loading workspace…"}</div>;
}
createRoot(document.getElementById("root")!).render(<Root />);
