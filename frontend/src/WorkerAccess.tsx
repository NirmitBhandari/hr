import { useEffect, useState } from "react";
import { requestJson } from "./http.js";
import { workerAccessView, type AccessFilter, type WorkerAccessStatus } from "./worker-access-view.js";

type Worker = { id: string; code: string; name: string };
type Issued = { name: string; code: string; username: string; temporary: string };

export function WorkerAccess({ workers, search }: { workers: Worker[]; search: string }) {
  const [list, setList] = useState<WorkerAccessStatus[] | null>(null);
  const [filter, setFilter] = useState<AccessFilter>("all");
  const [selected, setSelected] = useState("");
  const [username, setUsername] = useState("");
  const [issued, setIssued] = useState<Issued[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(25);
  async function refresh() { setList(await requestJson("/api/worker-access")); }
  useEffect(() => { void refresh().catch(e => setError(String(e))); }, [workers.length]);
  const { accounts, missing, pending, visible } = workerAccessView(workers, list ?? [], search, filter);
  const worker = workers.find(w => w.id === selected);
  const account = accounts.get(selected);
  function choose(w: Worker) {
    setSelected(w.id); setUsername(w.code); setIssued([]); setError("");
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!worker || busy) return;
    if (account && !window.confirm("Reset this worker's PIN? Their active sessions will end.")) return;
    setBusy(true); setError(""); setIssued([]);
    try {
      const r = await requestJson("/api/worker-access/" + worker.id, account ? {} : { username });
      setIssued([{ name: worker.name, code: worker.code, username: r.username, temporary: r.temporary }]);
      setSelected(""); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function bulk() {
    if (!missing || !window.confirm(`Create logins for ${missing} workers who do not have one?`)) return;
    setBusy(true); setError(""); setIssued([]); setSelected("");
    try { setIssued(await requestJson("/api/worker-access/bulk", {})); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function download() {
    const csv = (v: string) => '"' + (/^[=+@\-\t\r]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"';
    const text = [["Worker", "Code", "Username", "Temporary PIN"], ...issued.map(w => [w.name, w.code, w.username, w.temporary])]
      .map(row => row.map(csv).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "worker-login-details.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <details id="worker-access" className="card settings worker-access" open>
    <summary>Worker portal access</summary>
    <p>Create logins for your roster in one step, or manage one worker at a time.</p>
    <div className="access-summary">
      <span><strong>{workers.length}</strong> Workers</span>
      <span><strong>{list ? missing : "—"}</strong> Need login</span>
      <span><strong>{list ? pending : "—"}</strong> First sign-in pending</span>
    </div>
    <button className="primary" disabled={busy || !list || !missing} onClick={() => void bulk()}>
      {busy ? "Working…" : `Create missing logins (${missing})`}</button>
    {!!issued.length && <div className="alert success" role="status">
      <strong>Temporary login details</strong><p>Share privately with each worker. Details are available here until dismissed.</p>
      {issued.length === 1 ? <p>{issued[0].name} · {issued[0].username} · PIN {issued[0].temporary}</p> :
        <><p>{issued.length} logins created.</p><button className="outline" onClick={download}>Download login details</button></>}
      <button className="outline" onClick={() => setIssued([])}>Dismiss</button>
    </div>}
    <div className="access-filters">
      <label>Status<select value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setLimit(25); }}>
        <option value="all">All workers</option><option value="missing">Needs login</option>
        <option value="pending">First sign-in pending</option><option value="ready">Ready</option>
      </select></label>
    </div>
    {selected && worker && <form className="worker-form access-edit" onSubmit={e => void submit(e)}>
      <strong>{account ? "Reset PIN" : "Create login"} · {worker.name}</strong>
      {!account && <label>Login ID<input required value={username} onChange={e => setUsername(e.target.value)} /></label>}
      <div><button className="primary" disabled={busy}>{account ? "Reset PIN" : "Create login"}</button>
        <button type="button" className="outline" onClick={() => setSelected("")}>Cancel</button></div>
    </form>}
    {!list ? <p>Loading portal access…</p> : !visible.length ? <p>No matching workers.</p> :
      <div className="access-list">{visible.slice(0, limit).map(w => {
        const a = accounts.get(w.id);
        return <div className="access-row" key={w.id}><div><strong>{w.name}</strong><small>{w.code} {a ? "· " + a.username : ""}</small></div>
          <span className={"access-status " + (!a ? "missing" : a.mustChange ? "pending" : "ready")}>
            {!a ? "Needs login" : a.mustChange ? "First sign-in pending" : "Ready"}</span>
          <button className="outline" disabled={busy} onClick={() => choose(w)}>{a ? "Reset PIN" : "Create login"}</button>
        </div>;
      })}</div>}
    {visible.length > limit && <button className="outline" onClick={() => setLimit(n => n + 25)}>Show more</button>}
    {error && <p className="alert error" role="alert">{error}</p>}
  </details>;
}
