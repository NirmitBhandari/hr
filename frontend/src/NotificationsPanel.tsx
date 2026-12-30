import React, { useEffect, useState } from "react";

type Worker = { id: string; name: string; code: string };
type Notice = { id: string; kind: string; status: string; createdAt: string; worker: { name: string; workerCode: string } };
type Api = (path: string, body?: unknown) => Promise<any>;
export function NotificationsPanel({ workers, api }: { workers: Worker[]; api: Api }) {
  const [items, setItems] = useState<Notice[]>([]);
  const [workerId, setWorkerId] = useState(workers[0]?.id ?? "");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { api("/api/notifications").then(setItems).catch(e => setError(e.message)); }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(""); setMessage("");
    try {
      await api(`/api/worker-preview/${workerId}/whatsapp-consent`, { phone, consent });
      setMessage(consent ? "WhatsApp consent saved." : "WhatsApp consent removed.");
      setPhone(""); setConsent(false);
    } catch (err) { setError(String(err)); }
  }
  return <section className="card settings"><h2>WhatsApp updates</h2>
    <p>Record the worker’s permission for payment, attendance and query updates. Sending requires a configured WhatsApp Business account and an operator command.</p>
    {error && <div className="alert error">{error}</div>}{message && <div className="alert success">{message}</div>}
    <form className="worker-form" onSubmit={save}>
      <label>Worker<select value={workerId} onChange={e => setWorkerId(e.target.value)}>
        {workers.map(w => <option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}
      </select></label>
      <label>Phone with country code<input type="tel" placeholder="+91…" value={phone} required={consent} onChange={e => setPhone(e.target.value)} /></label>
      <label><span><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Worker has agreed to receive WhatsApp updates</span></label>
      <p>Saving without consent removes the worker’s WhatsApp number and permission.</p>
      <button className="primary" disabled={!workerId}>Save consent settings</button>
    </form>
    <h2>Notification queue</h2>
    {!items.length && <p>No queued updates yet.</p>}
    {items.map(n => <div className="setting-line" key={n.id}><div><strong>{n.worker.name} · {n.worker.workerCode}</strong>
      <p>{n.kind.replaceAll("_", " ")} · {n.createdAt.slice(0, 10)}</p></div><span className="badge">{n.status}</span></div>)}
  </section>;
}
