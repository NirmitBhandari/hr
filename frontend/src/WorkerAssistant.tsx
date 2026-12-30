import { useEffect, useRef, useState } from "react";

type Facts = { gross: string | null; adjustments: string | null; components: { label: string; amount: string }[];
  payable: string | null; recordedPaid: string; balance: string | null; previousMonth: string;
  previousPayable: string | null; payableChange: string | null; grossChange: string | null; adjustmentChange: string | null };
type Reply = { answer: string; mode: string; payFacts: Facts };
type Api = (path: string, body?: unknown) => Promise<any>;
type Message = { role: "user" | "assistant"; text: string; facts?: Facts };
const labels = {
  en: { title: "Pay assistant", greeting: "Hi! I can help you understand your recorded pay and deductions. What would you like to know?", example: "Why is my pay lower?", paid: "Recorded payments", due: "Balance due", gross: "Gross earnings", payable: "Payable", figures: "View recorded figures", placeholder: "Message your assistant…", send: "Send", thinking: "Thinking…", fallback: "I can show your recorded figures, but an explanation is unavailable right now.", error: "Message could not be sent. Please try again.", difference: "The difference between gross earnings and payable is", unknown: "The payable amount has not been recorded yet." },
  hi: { title: "वेतन सहायक", greeting: "नमस्ते! मैं आपके दर्ज वेतन और कटौतियों को समझने में मदद कर सकता हूँ। आप क्या जानना चाहते हैं?", example: "मेरा वेतन कम क्यों है?", paid: "दर्ज भुगतान", due: "बकाया", gross: "सकल कमाई", payable: "देय राशि", figures: "दर्ज आंकड़े देखें", placeholder: "अपना सवाल लिखें…", send: "भेजें", thinking: "सोच रहा है…", fallback: "अभी व्याख्या उपलब्ध नहीं है। आप दर्ज आंकड़े देख सकते हैं।", error: "संदेश नहीं भेजा गया। फिर कोशिश करें।", difference: "सकल कमाई और देय राशि में अंतर है", unknown: "देय राशि अभी दर्ज नहीं है।" },
  pa: { title: "ਤਨਖਾਹ ਸਹਾਇਕ", greeting: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡੀ ਦਰਜ ਤਨਖਾਹ ਅਤੇ ਕਟੌਤੀਆਂ ਸਮਝਣ ਵਿੱਚ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ। ਤੁਸੀਂ ਕੀ ਜਾਣਨਾ ਚਾਹੁੰਦੇ ਹੋ?", example: "ਮੇਰੀ ਤਨਖਾਹ ਘੱਟ ਕਿਉਂ ਹੈ?", paid: "ਦਰਜ ਭੁਗਤਾਨ", due: "ਬਕਾਇਆ", gross: "ਕੁੱਲ ਕਮਾਈ", payable: "ਦੇਣਯੋਗ", figures: "ਦਰਜ ਅੰਕੜੇ ਵੇਖੋ", placeholder: "ਆਪਣਾ ਸਵਾਲ ਲਿਖੋ…", send: "ਭੇਜੋ", thinking: "ਸੋਚ ਰਿਹਾ ਹੈ…", fallback: "ਹੁਣ ਵਿਆਖਿਆ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਤੁਸੀਂ ਦਰਜ ਅੰਕੜੇ ਵੇਖ ਸਕਦੇ ਹੋ।", error: "ਸੁਨੇਹਾ ਨਹੀਂ ਭੇਜਿਆ ਗਿਆ। ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।", difference: "ਕੁੱਲ ਕਮਾਈ ਅਤੇ ਦੇਣਯੋਗ ਵਿੱਚ ਫਰਕ ਹੈ", unknown: "ਦੇਣਯੋਗ ਰਕਮ ਅਜੇ ਦਰਜ ਨਹੀਂ ਹੈ।" }
};
const money = (v: string | null) => v == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v));
export function WorkerAssistant({ api, month, lang, previewId }: { api: Api; month: string; lang: keyof typeof labels; previewId?: string }) {
  const t = labels[lang];
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => { if (thread.current) thread.current.scrollTop = thread.current.scrollHeight; }, [messages, busy, error]);
  async function send(value: string) {
    const q = value.trim();
    if (!q || busy) return;
    const history = messages.slice(-10).map(m => ({ role: m.role, text: m.text }));
    setMessages(old => [...old, { role: "user", text: q }]);
    setDraft(""); setBusy(true); setError("");
    try {
      const reply: Reply = await api(previewId ? "/api/assistant/worker-preview/" + previewId : "/api/assistant/worker", { month, question: q, history, language: lang });
      const f = reply.payFacts;
      let answer = reply.answer;
      if (reply.mode !== "AI" && reply.mode !== "verified") {
        answer = f.gross !== null && f.payable !== null && f.adjustments !== null
          ? t.gross + " " + money(f.gross) + ". " + t.difference + " " + money(f.adjustments) + ". " + t.payable + " " + money(f.payable) + "."
          : t.unknown + " " + t.fallback;
      }
      setMessages(old => [...old, { role: "assistant", text: answer || t.fallback, facts: f }]);
    } catch {
      setError(t.error);
    } finally { setBusy(false); }
  }
  return <section className="card worker-section worker-chat">
    <header className="worker-chat-header"><span className="worker-assistant-icon" aria-hidden="true">✦</span><div><h2>{t.title}</h2><small>{month}</small></div></header>
    <div className="worker-chat-thread" ref={thread} role="log" aria-live="polite">
      <div className="worker-chat-row"><span className="worker-chat-avatar" aria-hidden="true">✦</span><div className="worker-chat-bubble">{t.greeting}</div></div>
      {messages.map((m, i) => <div key={i} className={"worker-chat-row " + (m.role === "user" ? "worker-chat-user" : "")}>
        {m.role === "assistant" && <span className="worker-chat-avatar" aria-hidden="true">✦</span>}
        <div className="worker-chat-bubble">{m.text}
          {m.facts && <details className="worker-chat-details"><summary>{t.figures}</summary>
            {([[t.gross, m.facts.gross], ...m.facts.components.map(c => [c.label, c.amount]), [t.payable, m.facts.payable], [t.paid, m.facts.recordedPaid], [t.due, m.facts.balance]] as [string, string | null][]).map(([label, amount], j) =>
              <div className="worker-list-line" key={j}><span>{label}</span><strong>{money(amount)}</strong></div>)}
          </details>}
        </div>
      </div>)}
      {busy && <div className="worker-chat-row"><span className="worker-chat-avatar">✦</span><div className="worker-chat-bubble">{t.thinking}</div></div>}
      {error && <p className="alert error" role="alert">{error}</p>}
    </div>
    {!messages.length && <button type="button" className="worker-chat-suggestion" onClick={() => void send(t.example)}>{t.example}</button>}
    <form className="worker-chat-compose" onSubmit={e => { e.preventDefault(); void send(draft); }}>
      <textarea aria-label={t.placeholder} placeholder={t.placeholder} value={draft} maxLength={1000} rows={1}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} />
      <button className="primary" disabled={busy || !draft.trim()}>{t.send}</button>
    </form>
  </section>;
}
