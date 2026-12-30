import { useEffect, useRef, useState } from "react";
type Api = (path: string, body?: unknown) => Promise<any>;
type Reply = { answer: string; mode: string; sources: { title: string; source: string; text: string }[];
  facts?: { workerCount: number; presentToday: number; missingPayroll: number; openWorkerQueries: number;
    totals: { earned: string; paid: string; due: string }; requestedWorkers: { code: string; payable: string | null; balance: string | null }[] } };
type Turn = { role: "user" | "assistant"; text: string; reply?: Reply };
export type WorkspacePage = "Attendance" | "Payroll" | "Payments" | "Queries";
const money = (v: string | null) => v == null ? "—" : new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(Number(v));
const examples = ["Summarize this month’s payroll", "How many workers are present today?", "How many queries are open?"];
export function ContractorAssistant({ api, month, openPage }: { api: Api; month: string; openPage: (page: WorkspacePage) => void }) {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => { if (thread.current) thread.current.scrollTop = thread.current.scrollHeight; }, [turns, busy, error]);
  async function ask(value: string) {
    const q = value.trim();
    if (!q || busy) return;
    const history = turns.slice(-10).map(t => ({ role: t.role, text: t.text }));
    setTurns(old => [...old, { role: "user", text: q }]); setDraft(""); setBusy(true); setError("");
    try {
      const reply: Reply = await api("/api/assistant/contractor", { month, question: q, history });
      const f = reply.facts;
      const text = reply.mode === "AI" || reply.mode === "verified" ? reply.answer : f
        ? "Here are the recorded workspace figures for " + month + ". You can expand the details below."
        : "Workspace figures are currently unavailable.";
      setTurns(old => [...old, { role: "assistant", text, reply }]);
    } catch { setError("Could not reach the assistant. Please send your question again."); }
    finally { setBusy(false); }
  }
  return <section className="workspace-chat">
    <header className="workspace-chat-header"><span className="workspace-chat-mark" aria-hidden="true">✦</span>
      <div><h2>Workspace assistant</h2><p>Attendance, payroll and payments</p></div>
      <span className="workspace-chat-period">{month}</span></header>
    <div className="workspace-chat-layout">
      <div className="workspace-chat-main">
        <div className="workspace-chat-thread" ref={thread} role="log" aria-live="polite">
          <div className="workspace-chat-row"><span className="workspace-chat-avatar" aria-hidden="true">✦</span>
            <div className="workspace-chat-bubble">Hi! What would you like to know about your workspace?</div></div>
          {turns.map((turn, i) => <div key={i} className={"workspace-chat-row " + (turn.role === "user" ? "workspace-chat-from-user" : "")}>
            {turn.role === "assistant" && <span className="workspace-chat-avatar" aria-hidden="true">✦</span>}
            <div className="workspace-chat-bubble">{turn.text}
              {turn.reply?.facts && <details className="workspace-chat-details"><summary>Recorded figures</summary>
                <div className="assistant-stats">{([["Workers", turn.reply.facts.workerCount], ["Present today", turn.reply.facts.presentToday],
                  ["Open queries", turn.reply.facts.openWorkerQueries], ["Gross", money(turn.reply.facts.totals.earned)],
                  ["Recorded paid", money(turn.reply.facts.totals.paid)], ["Balance", money(turn.reply.facts.totals.due)]] as const)
                  .map(([label, v]) => <div key={label}><small>{label}</small><strong>{v}</strong></div>)}</div>
                {turn.reply.facts.missingPayroll > 0 && <p className="alert">{turn.reply.facts.missingPayroll} workers have unavailable payroll results.</p>}
                {turn.reply.facts.requestedWorkers.map(w => <p key={w.code}>{w.code} · Payable {money(w.payable)} · Balance {money(w.balance)}</p>)}
              </details>}
              {turn.reply?.sources.map((s, j) => <details className="workspace-chat-details" key={j}><summary>{s.title} · {s.source}</summary><p>{s.text}</p></details>)}
            </div></div>)}
          {busy && <div className="workspace-chat-row"><span className="workspace-chat-avatar">✦</span><div className="workspace-chat-bubble">Checking records…</div></div>}
          {error && <p className="alert error" role="alert">{error}</p>}
        </div>
        {!turns.length && <div className="workspace-chat-prompts">{examples.map(q => <button key={q} onClick={() => void ask(q)}>{q}</button>)}</div>}
        <form className="workspace-chat-compose" onSubmit={e => { e.preventDefault(); void ask(draft); }}>
          <textarea aria-label="Message workspace assistant" placeholder="Ask about your workspace…" rows={1} maxLength={1000} value={draft}
            onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }} />
          <button className="primary" disabled={busy || !draft.trim()}>Send</button>
        </form>
      </div>
      <aside className="workspace-chat-tools"><h3>Workspace tools</h3><p>Open a dashboard to make changes.</p>
        {(["Attendance", "Payroll", "Payments", "Queries"] as const).map(p =>
          <button key={p} onClick={() => openPage(p)}>{p}<span aria-hidden="true">→</span></button>)}
      </aside>
    </div>
  </section>;
}
