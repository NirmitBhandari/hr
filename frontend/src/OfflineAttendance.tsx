import { useState } from "react";
import { readOfflineRoster } from "./offline-roster.js";
import { loadDrafts, storeDrafts, version, type Draft } from "./offline.js";
export function OfflineAttendance() {
  const [roster] = useState(readOfflineRoster);
  const [day, setDay] = useState(() => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
    return today.startsWith(roster?.month ?? "never") ? today : (roster?.month ?? "") + "-01";
  });
  const [edits, setEdits] = useState<Record<string, { status: string; hours: number; overtimeHours: number }>>({});
  const [message, setMessage] = useState("");
  const lastDay = roster ? new Date(Date.UTC(Number(roster.month.slice(0, 4)), Number(roster.month.slice(5)), 0)).getUTCDate() : 31;
  function initial(id: string): { status: string; hours: number; overtimeHours: number } {
    const worker = roster?.workers.find(w => w.id === id), attendance = worker?.attendance.find(a => a.day === day);
    const draft = roster && loadDrafts(roster.scope).find(d => d.day === day)?.entries.find(e => e.workerId === id);
    return draft ? { status: draft.status, hours: draft.hours, overtimeHours: Number(draft.overtimeHours ?? 0) } :
      { status: attendance?.status ?? "NOT_RECORDED", hours: Number(attendance?.hours ?? roster?.normalHours ?? 8),
        overtimeHours: Number(attendance?.overtimeHours ?? 0) };
  }
  function save() {
    if (!roster) return;
    const drafts = loadDrafts(roster.scope), existing = drafts.find(d => d.day === day);
    const entries = new Map((existing?.entries ?? []).map(e => [e.workerId, e]));
    for (const worker of roster.workers) {
      const edit = edits[worker.id]; if (!edit || edit.status === "NOT_RECORDED") continue;
      const attendance = worker.attendance.find(a => a.day === day);
      const expected = entries.get(worker.id)?.expected ?? version(attendance?.status, attendance?.hours, attendance?.overtimeHours,
        attendance?.checkIn, attendance?.checkOut, attendance?.remarks);
      entries.set(worker.id, { workerId: worker.id, status: edit.status, hours: edit.status === "PRESENT" ? edit.hours : 0,
        overtimeHours: edit.status === "PRESENT" ? edit.overtimeHours : 0, expected });
    }
    const draft: Draft = { id: existing?.id ?? crypto.randomUUID(), day, entries: [...entries.values()] };
    storeDrafts(roster.scope, [...drafts.filter(d => d.day !== day), draft]);
    setEdits({}); setMessage("Draft saved on this device. Sign in online to review and sync.");
  }
  return <main className="card settings" style={{ maxWidth: 900, margin: "24px auto", padding: 20 }}>
    <h1>Offline attendance</h1><p>This device’s saved roster is available for drafting attendance.</p>
    {!roster ? <p>No roster is saved. Enable offline attendance from the online workspace first.</p> : <>
      <p>Roster month {roster.month} · Saved {new Date(roster.savedAt).toLocaleString()}</p>
      <label>Date<input type="date" value={day} min={roster.month + "-01"} max={roster.month + "-" + lastDay} onChange={e => {
        if (e.target.value) { setDay(e.target.value); setEdits({}); setMessage(""); }
      }} /></label>
      <button className="outline" onClick={() => setEdits(old => ({ ...old, ...Object.fromEntries(roster.workers.map(w => [w.id,
        { ...initial(w.id), status: "PRESENT" }])) }))}>Mark all present</button>
      <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Status</th><th>Working hours</th><th>Overtime hours</th></tr></thead><tbody>
        {roster.workers.map(w => { const value = edits[w.id] ?? initial(w.id); return <tr key={w.id}><td>{w.name} · {w.code}</td>
          <td><select value={value.status} onChange={e => setEdits(old => ({ ...old, [w.id]: { ...value, status: e.target.value } }))}>
            {["NOT_RECORDED", "PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"].map(s => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select></td>
          <td><input type="number" min="0" max="24" step=".01" disabled={value.status !== "PRESENT"} value={value.hours}
            onChange={e => setEdits(old => ({ ...old, [w.id]: { ...value, hours: Math.max(0, Math.min(24, Number(e.target.value))) } }))} /></td>
          <td><input type="number" min="0" max="24" step=".25" disabled={value.status !== "PRESENT"} value={value.overtimeHours}
            onChange={e => setEdits(old => ({ ...old, [w.id]: { ...value, overtimeHours: Math.max(0, Math.min(24, Number(e.target.value))) } }))} /></td></tr>; })}
      </tbody></table></div><button className="primary" disabled={!Object.keys(edits).length} onClick={save}>Save offline draft</button>
    </>}
    {message && <p className="alert success">{message}</p>}<p><a href="/">Return to online sign-in</a></p>
  </main>;
}
