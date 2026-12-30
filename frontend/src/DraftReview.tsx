import { useState } from "react";
import { version, type Draft, type DraftEntry } from "./offline.js";
type Current = { workerId: string; name: string; status?: string; hours?: string | null; overtimeHours?: string | null;
  checkIn?: string | null; checkOut?: string | null; remarks?: string | null; expected: string };
export function DraftReview({ draft, api, save }: { draft: Draft; api: (path: string, body?: unknown) => Promise<any>;
  save: (entries: DraftEntry[]) => void }) {
  const [current, setCurrent] = useState<Current[] | null>(null);
  const [keep, setKeep] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function review() {
    setBusy(true); setError("");
    try {
      const data = await api("/api/dashboard?month=" + draft.day.slice(0, 7));
      const rows: Current[] = draft.entries.map(e => {
        const worker = data.workers.find((w: { id: string }) => w.id === e.workerId);
        const attendance = worker?.attendance.find((a: { day: string }) => a.day === draft.day);
        return { workerId: e.workerId, name: worker?.name ?? "Worker unavailable", status: attendance?.status,
          hours: attendance?.hours, overtimeHours: attendance?.overtimeHours, checkIn: attendance?.checkIn,
          checkOut: attendance?.checkOut, remarks: attendance?.remarks,
          expected: version(attendance?.status, attendance?.hours, attendance?.overtimeHours, attendance?.checkIn,
            attendance?.checkOut, attendance?.remarks) };
      });
      setCurrent(rows); setKeep(Object.fromEntries(rows.map(r => [r.workerId,
        draft.entries.find(e => e.workerId === r.workerId)?.expected === r.expected && r.name !== "Worker unavailable"])));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  return <div className="draft-review"><button className="outline" disabled={busy} onClick={() => void review()}>Review draft</button>
    {error && <p className="alert error">{error}</p>}
    {current && <div className="card settings"><h3>Review attendance changes</h3>
      <p>For changed records, choose whether to keep the draft. Unchecked records retain the server value.</p>
      {current.map(row => { const entry = draft.entries.find(e => e.workerId === row.workerId)!;
        const conflict = entry.expected !== row.expected;
        return <label className="setting-line" key={row.workerId}><input type="checkbox" checked={!!keep[row.workerId]}
          disabled={row.name === "Worker unavailable"} onChange={e => setKeep(old => ({ ...old, [row.workerId]: e.target.checked }))} />
          <span><strong>{row.name}{conflict ? " · Changed on server" : ""}</strong><small>Server {row.status ?? "Not recorded"} {row.hours ?? ""}h · OT {row.overtimeHours ?? "0"}h · Draft {entry.status} {entry.hours}h · OT {entry.overtimeHours ?? 0}h</small></span></label>;
      })}
      <button className="primary" onClick={() => { save(draft.entries.filter(e => keep[e.workerId]).map(e => ({ ...e,
        expected: current.find(r => r.workerId === e.workerId)!.expected }))); setCurrent(null); }}>Save reviewed draft</button>
    </div>}
  </div>;
}
