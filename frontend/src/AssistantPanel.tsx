import React, { useEffect, useState } from "react";
import { ContractorAssistant, type WorkspacePage } from "./ContractorAssistant.js";
type Api = (path: string, body?: unknown) => Promise<any>;
type Source = { title: string; source: string; text: string };
type Reply = { answer: string; sources: Source[]; facts?: unknown; mode: string };
type Doc = { id: string; title: string; source: string; approved: boolean; _count: { chunks: number } };
export function AssistantChat({ api, month, worker = false }: { api: Api; month: string; worker?: boolean }) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<Reply | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function ask(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setReply(null);
    try { setReply(await api("/api/assistant/policy", { question, month })); }
    catch (err) { setError(String(err)); } finally { setBusy(false); }
  }
  return <section className="card settings"><h2>{worker ? "Ask about your pay" : "Policy assistant"}</h2>
    <form className="worker-form" onSubmit={ask}><label>Question / सवाल / ਸਵਾਲ
      <textarea value={question} onChange={e => setQuestion(e.target.value)} required maxLength={1000}
        placeholder="Why was my pay lower this month?" /></label>
      <button className="primary" disabled={busy}>{busy ? "Searching…" : "Ask"}</button></form>
    {error && <p className="alert error">{error}</p>}
    {reply && <div><small>{reply.mode}</small><p style={{ whiteSpace: "pre-wrap" }}>{reply.answer}</p>
      {reply.facts != null && <details><summary>Recorded figures used</summary><pre style={{ overflow: "auto" }}>{JSON.stringify(reply.facts, null, 2)}</pre></details>}
      {reply.sources.map((s, i) => <details key={i}><summary>{s.title} · {s.source}</summary><p>{s.text}</p></details>)}</div>}
  </section>;
}
export function AssistantPanel({ api, month, review, openPage }: { api: Api; month: string;
  review: (gross?: string, net?: string) => void; openPage: (page: WorkspacePage) => void }) {
  const [tab, setTab] = useState<"workspace" | "setup" | "policies">("workspace");
  return <><div className="assistant-tabs" role="tablist" aria-label="Contractor assistant">
    {([["workspace", "Workspace help"], ["setup", "Payroll setup"], ["policies", "Policy library"]] as const).map(([id, label]) =>
      <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === "workspace" && <ContractorAssistant api={api} month={month} openPage={openPage} />}
    {tab === "setup" && <section className="card settings"><h2>Payroll formulas</h2>
      <p>Enter and review the company's formulas directly. Payroll uses the saved formulas without AI changes.</p>
      <button className="primary" onClick={() => review()}>Open formula settings</button></section>}
    {tab === "policies" && <AdvancedAssistantPanel api={api} month={month} />}</>;
}
function AdvancedAssistantPanel({ api, month }: { api: Api; month: string }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [title, setTitle] = useState("");
  const [source, setSource] = useState("");
  const [content, setContent] = useState("");
  const [state, setState] = useState("");
  const [sector, setSector] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() { const r = await api("/api/knowledge"); setDocs(r.documents); setEnabled(r.aiEnabled); }
  useEffect(() => { void refresh().catch(e => setMessage(String(e))); }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await fn(); } catch (e) { setMessage(String(e)); } finally { setBusy(false); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => { await api("/api/knowledge", { title, source, content, state, sector, effectiveFrom: from, effectiveTo: to });
      setTitle(""); setSource(""); setContent(""); setState(""); setSector(""); setFrom(""); setTo(""); await refresh(); setMessage("Draft policy saved. Review and approve it below."); });
  }
  return <><section className="card settings"><h2>Company knowledge</h2>
    <p>{enabled ? "AI enabled. Policy text and questions are sent to the configured AI provider." :
      "Local keyword search is available. Enable the AI provider in .env for semantic search and generated answers."}</p>
    {message && <p className="alert">{message}</p>}
    <form className="worker-form" onSubmit={e => void add(e)}>
      <label>Policy title<input value={title} onChange={e => setTitle(e.target.value)} required maxLength={150} /></label>
      <label>Source and effective date<input value={source} onChange={e => setSource(e.target.value)} required maxLength={200}
        placeholder="Attendance policy, effective 2026-01-01" /></label>
      <label>Policy text<textarea value={content} onChange={e => setContent(e.target.value)} required maxLength={30000} /></label>
      <label>State (blank for all)<input value={state} onChange={e => setState(e.target.value)} /></label>
      <label>Sector (blank for all)<input value={sector} onChange={e => setSector(e.target.value)} /></label>
      <label>Effective from<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>Effective to<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
      <p>Use policy text without worker names, bank details or other personal data.</p>
      <button className="primary" disabled={busy}>Save draft policy</button>
    </form>
    {docs.map(d => <div className="setting-line" key={d.id}><div><strong>{d.title}</strong><p>{d.source} · {d.approved ? "Approved" : "Draft"}</p></div>
      <button className="outline" disabled={busy} onClick={() => void run(async () => {
        await api(`/api/knowledge/${d.id}/approval`, { approved: !d.approved }); await refresh();
      })}>{d.approved ? "Withdraw" : "Approve"}</button>
      {enabled && <button className="outline" disabled={busy} onClick={() => void run(async () => {
        await api(`/api/knowledge/${d.id}/reindex`, {}); setMessage("Embeddings updated.");
      })}>Reindex</button>}</div>)}
    <button className="outline" disabled={busy} onClick={() => {
      if (window.confirm("Index reviewed pay rules for assistant retrieval? With AI enabled, rule text is sent for embedding."))
        void run(async () => { const r = await api("/api/knowledge/index-rules", {}); await refresh(); setMessage(`Indexed ${r.indexed} reviewed rules.`); });
    }}>Index reviewed pay rules</button>
  </section>
  <AssistantChat api={api} month={month} /></>;
}
