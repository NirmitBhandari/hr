import { useEffect, useState } from "react";
type Api = (path: string, body?: unknown) => Promise<any>;
type Link = { id: string; file: string; name: string };
export function LinkedWorkbooks({ api }: { api: Api }) {
  const [available, setAvailable] = useState(false);
  const [links, setLinks] = useState<Link[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api("/api/pay-rules/excel-links").then(r => {
    setAvailable(r.available); setLinks((r.ids || []).slice(0, 3).map((id: string) => ({ id, file: "", name: "" })));
  }).catch(() => {}); }, []);
  function update(i: number, patch: Partial<Link>) {
    setLinks(old => old.map((l, n) => n === i ? { ...l, ...patch } : l)); setReviewed(false);
  }
  function select(i: number, f?: File) {
    update(i, { file: "", name: "" });
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".xlsx") || f.size > 6_000_000) { setMessage("Choose an .xlsx file under 6 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => update(i, { file: String(reader.result).split(",")[1] || "", name: f.name });
    reader.onerror = () => setMessage("Could not read the linked file.");
    reader.readAsDataURL(f);
  }
  async function attach() {
    setBusy(true); setMessage("");
    try {
      await api("/api/pay-rules/excel-links", { links: links.filter(l => l.file).map(({ id, file }) => ({ id, file })), reviewed });
      setMessage("Linked workbooks saved. Preview Excel formulas again."); setReviewed(false);
    } catch (e) { setMessage(String(e)); } finally { setBusy(false); }
  }
  if (!available) return null;
  return <details className="tools-disclosure"><summary>Connect linked Excel workbooks</summary>
    <p>Provide the source files referenced by the payroll formulas. Include all required links each time. The app checks results before saving a new source copy.</p>
    {links.map((l, i) => <div className="setup-step" key={i}>
      <label>Excel link ID<input value={l.id} onChange={e => update(i, { id: e.target.value })} /></label>
      <input type="file" accept=".xlsx" onChange={e => select(i, e.target.files?.[0])} />
      {l.name && <small>{l.name}</small>}
    </div>)}
    {links.length < 3 && <button className="outline" onClick={() => setLinks(old => [...old, { id: "", file: "", name: "" }])}>Add link</button>}
    <label><span><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> These files match the Excel link IDs</span></label>
    <button className="primary" disabled={busy || !reviewed || !links.some(l => l.file)} onClick={() => void attach()}>Check and connect</button>
    {message && <p className="alert">{message}</p>}
  </details>;
}
