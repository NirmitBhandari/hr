import { useEffect, useState } from "react";
type Account = { id: string; username: string; role: string; mustChange: boolean };
type Api = (path: string, body?: unknown) => Promise<any>;
export function AccountsPanel({ api, openWorkers }: { api: Api; openWorkers: () => void }) {
  const [list, setList] = useState<Account[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  async function refresh() { setList(await api("/api/accounts")); }
  useEffect(() => {
    void refresh().catch(e => setError(String(e)));
    void api("/api/session").then(r => setCompanyId(r.companyId)).catch(e => setError(String(e)));
  }, []);
  function link(portal: "worker" | "contractor") {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set("portal", portal); url.searchParams.set("company", companyId); return url.toString();
  }
  async function copy(portal: "worker" | "contractor") {
    try { await navigator.clipboard.writeText(link(portal)); setNotice("Sign-in link copied."); }
    catch { setError("Could not copy. Open the link field below and copy it manually."); }
  }
  async function reset(a: Account) {
    if (!window.confirm("Reset this account's password and end its active sessions?")) return;
    setNotice(""); setError("");
    try {
      const r = await api("/api/accounts/" + a.id + "/reset", {});
      setNotice(a.username + " · Temporary password: " + r.temporary); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  const staff = list.filter(a => a.role !== "WORKER");
  return <div className="account-hub">
    <section className="card settings"><div className="eyebrow">ACCESS</div><h2>People and sign-in</h2>
      <p>Manage workspace access and share the correct portal with your team.</p>
      <div className="settings-links"><button onClick={openWorkers}><span><strong>Worker logins</strong>
        <small>Create or reset a worker PIN from the worker roster.</small></span><b>→</b></button></div>
    </section>
    <section className="card settings"><div className="card-head"><div><h2>Company access</h2><p>Administrators and contractors</p></div></div>
      {staff.map(a => <div className="setting-line" key={a.id}><span><strong>{a.username}</strong><small> · {a.role.toLowerCase()}{a.mustChange ? " · First sign-in pending" : ""}</small></span>
        <button className="outline" onClick={() => void reset(a)}>Reset password</button></div>)}
      {notice && <p className="alert success" role="status">{notice} <button onClick={() => setNotice("")}>Dismiss</button></p>}
      {error && <p className="alert error" role="alert">{error}</p>}
      <small>Share temporary passwords privately. The recipient changes the password on first sign-in.</small>
    </section>
    {companyId && <section className="card settings"><h2>Portal links</h2><p>Copy a link to share the correct sign-in page.</p>
      {(["worker", "contractor"] as const).map(p => <div className="setting-line" key={p}>
        <span>{p === "worker" ? "Worker portal" : "Contractor portal"}</span><button className="outline" onClick={() => void copy(p)}>Copy link</button>
        <details><summary>Show link</summary><input readOnly value={link(p)} onFocus={e => e.target.select()} /></details></div>)}
    </section>}
  </div>;
}
