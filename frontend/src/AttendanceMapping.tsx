import React, { useEffect, useState } from "react";
type Mapping = { sheet: string; firstRow: number; codeColumn: string; firstDayColumn: string; restLabel: string; holidayLabel: string };
export function AttendanceMapping({ api, onSaved }: {
  api: (path: string, body?: unknown) => Promise<any>; onSaved: () => void;
}) {
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => { api("/api/attendance-mapping").then(setMapping).catch(e => setMessage(String(e))); }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try { setMapping(await api("/api/attendance-mapping", mapping)); onSaved(); setMessage("Company mapping saved."); }
    catch (err) { setMessage(String(err)); }
  }
  return <details className="card settings"><summary>Company attendance mapping</summary>
    <p>Set the layout for this company’s sample. Daily columns must be consecutive, starting with day 1.</p>
    {mapping && <form className="worker-form" onSubmit={save}>
      {([["sheet", "Sheet name"], ["firstRow", "First worker row"], ["codeColumn", "Worker code column"],
        ["firstDayColumn", "Day 1 column"], ["restLabel", "Weekly rest label"], ["holidayLabel", "Holiday label"]] as const)
        .map(([key, label]) => <label key={key}>{label}<input required type={key === "firstRow" ? "number" : "text"}
          value={mapping[key]} onChange={e => setMapping({ ...mapping, [key]: key === "firstRow" ? Number(e.target.value) : e.target.value })} /></label>)}
      <button className="primary">Save mapping</button>
    </form>}
    {message && <p>{message}</p>}
  </details>;
}
