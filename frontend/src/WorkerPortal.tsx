import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import "./i18n.js";
import "./worker.css";

type WorkerData = {
  code: string; name: string; rate: string | null; basis: string | null; hours: string;
  earned: string | null; paid: string; due: string | null; paySource: string;
  attendance: { day: string; status: string; hours: string | null }[];
  payments: { id: string; day: string; amount: string; method: string | null }[];
};
type Portal = {
  month: string; today: string; normalHours: number; worker: WorkerData;
  estimate: string | null; expectedDaysLeft: number;
  queries: { id: string; message: string; status: string; queriedOn: string }[];
};
type Choice = { id: string; name: string; workerCode: string };
const words = {
  en: { portal: "Worker portal", preview: "Local worker preview", contractor: "Contractor dashboard", choose: "Select test worker",
    home: "Home", attendance: "Attendance", payments: "Payments", query: "Raise a query", welcome: "Your earnings",
    rate: "Rate", earned: "Monthly gross", paid: "Recorded paid", due: "Recorded balance", today: "Today’s pay",
    hours: "Hours", calendar: "Attendance calendar", chart: "Hours by day", extra: "Extra hours calculator",
    estimate: "Estimated extra pay", calcNote: "Illustration using the base rate. Overtime rules are not applied.",
    date: "Date", message: "Describe your question", send: "Submit query", history: "Your queries",
    none: "No records yet", unknown: "Unavailable", saved: "Query submitted", snapshot: "Monthly pay uses saved payroll results.",
    PRESENT: "Present", ABSENT: "Absent", WEEKLY_REST: "Rest", HOLIDAY: "Holiday", LEAVE: "Leave", NOT_RECORDED: "No record" },
  hi: { portal: "कर्मचारी पोर्टल", preview: "स्थानीय परीक्षण", contractor: "ठेकेदार डैशबोर्ड", choose: "परीक्षण कर्मचारी चुनें",
    home: "होम", attendance: "हाजिरी", payments: "भुगतान", query: "सवाल पूछें", welcome: "आपकी कमाई",
    rate: "दर", earned: "मासिक सकल", paid: "दर्ज भुगतान", due: "दर्ज बकाया", today: "आज की कमाई",
    hours: "घंटे", calendar: "हाजिरी कैलेंडर", chart: "दिन के अनुसार घंटे", extra: "अतिरिक्त घंटे की गणना",
    estimate: "अनुमानित अतिरिक्त वेतन", calcNote: "आधार दर पर अनुमान। ओवरटाइम नियम लागू नहीं हैं।",
    date: "तारीख", message: "अपना सवाल लिखें", send: "सवाल भेजें", history: "आपके सवाल",
    none: "कोई रिकॉर्ड नहीं", unknown: "उपलब्ध नहीं", saved: "सवाल भेज दिया गया", snapshot: "मासिक वेतन सहेजे गए परिणामों पर आधारित है।",
    PRESENT: "उपस्थित", ABSENT: "अनुपस्थित", WEEKLY_REST: "साप्ताहिक छुट्टी", HOLIDAY: "अवकाश", LEAVE: "छुट्टी", NOT_RECORDED: "दर्ज नहीं" },
  pa: { portal: "ਕਰਮਚਾਰੀ ਪੋਰਟਲ", preview: "ਸਥਾਨਕ ਟੈਸਟ", contractor: "ਠੇਕੇਦਾਰ ਡੈਸ਼ਬੋਰਡ", choose: "ਟੈਸਟ ਕਰਮਚਾਰੀ ਚੁਣੋ",
    home: "ਹੋਮ", attendance: "ਹਾਜ਼ਰੀ", payments: "ਭੁਗਤਾਨ", query: "ਸਵਾਲ ਪੁੱਛੋ", welcome: "ਤੁਹਾਡੀ ਕਮਾਈ",
    rate: "ਦਰ", earned: "ਮਹੀਨਾਵਾਰ ਕੁੱਲ", paid: "ਦਰਜ ਭੁਗਤਾਨ", due: "ਦਰਜ ਬਕਾਇਆ", today: "ਅੱਜ ਦੀ ਕਮਾਈ",
    hours: "ਘੰਟੇ", calendar: "ਹਾਜ਼ਰੀ ਕੈਲੰਡਰ", chart: "ਦਿਨ ਅਨੁਸਾਰ ਘੰਟੇ", extra: "ਵਾਧੂ ਘੰਟਿਆਂ ਦੀ ਗਿਣਤੀ",
    estimate: "ਅੰਦਾਜ਼ਨ ਵਾਧੂ ਤਨਖਾਹ", calcNote: "ਮੂਲ ਦਰ ਉੱਤੇ ਅੰਦਾਜ਼ਾ। ਓਵਰਟਾਈਮ ਨਿਯਮ ਲਾਗੂ ਨਹੀਂ ਹਨ।",
    date: "ਤਾਰੀਖ", message: "ਆਪਣਾ ਸਵਾਲ ਲਿਖੋ", send: "ਸਵਾਲ ਭੇਜੋ", history: "ਤੁਹਾਡੇ ਸਵਾਲ",
    none: "ਕੋਈ ਰਿਕਾਰਡ ਨਹੀਂ", unknown: "ਉਪਲਬਧ ਨਹੀਂ", saved: "ਸਵਾਲ ਭੇਜਿਆ ਗਿਆ", snapshot: "ਮਹੀਨਾਵਾਰ ਤਨਖਾਹ ਸੰਭਾਲੇ ਨਤੀਜਿਆਂ ਉੱਤੇ ਆਧਾਰਿਤ ਹੈ।",
    PRESENT: "ਹਾਜ਼ਰ", ABSENT: "ਗੈਰਹਾਜ਼ਰ", WEEKLY_REST: "ਹਫ਼ਤਾਵਾਰੀ ਛੁੱਟੀ", HOLIDAY: "ਛੁੱਟੀ", LEAVE: "ਛੁੱਟੀ", NOT_RECORDED: "ਦਰਜ ਨਹੀਂ" },
};
async function request(path: string, body?: unknown) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed");
  return data;
}
const currency = (v: string | number | null) => v === null ? "—" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v));

const iconPaths = {
  home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z",
  attendance: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M14 14h3",
  payments: "M3 6h18v13H3z M3 10h18 M7 15h4",
  query: "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 3",
  wallet: "M3 6h16v14H3z M3 6l13-3v3 M16 11h5v5h-5z",
  chart: "M4 20h16 M7 16v-5 M12 16V5 M17 16V8",
  settings: "M4 7h16 M4 17h16 M8 4v6 M16 14v6",
};
function PortalIcon({ name, size = 20 }: { name: keyof typeof iconPaths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[name]} /></svg>;
}
const weekdays = {
  en: ["M", "T", "W", "T", "F", "S", "S"],
  hi: ["सो", "मं", "बु", "गु", "शु", "श", "र"],
  pa: ["ਸੋ", "ਮੰ", "ਬੁ", "ਵੀ", "ਸ਼ੁ", "ਸ਼", "ਐ"],
};
const monthName = (month: string, lang: string) => new Date(month + "-01T12:00:00Z")
  .toLocaleDateString(lang === "en" ? "en-IN" : lang === "hi" ? "hi-IN" : "pa-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export function WorkerPortal({ month, close }: { month: string; close: () => void }) {
  const { i18n } = useTranslation();
  const lang = (["en", "hi", "pa"].includes(i18n.language) ? i18n.language : "en") as keyof typeof words;
  const t = words[lang];
  const [choices, setChoices] = useState<Choice[]>([]);
  const [id, setId] = useState("");
  const [data, setData] = useState<Portal | null>(null);
  const [page, setPage] = useState<"home" | "attendance" | "payments" | "query">("home");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [extra, setExtra] = useState("1");
  const [day, setDay] = useState(month + "-01");
  const [message, setMessage] = useState("");
  const [controlsOpen, setControlsOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    request("/api/worker-preview").then((list: Choice[]) => { setChoices(list); setId(list[0]?.id ?? ""); }).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setData(null); setNotice(""); setMessage(""); setError("");
    request(`/api/worker-preview/${id}?month=${month}`).then((p: Portal) => {
      if (!cancelled) setData(p);
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [id, month]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      await request(`/api/worker-preview/${id}/queries`, { day, message });
      setData(await request(`/api/worker-preview/${id}?month=${month}`));
      setMessage(""); setNotice(t.saved); setError("");
    } catch (e) { setError(String(e)); }
    finally { setSending(false); }
  }
  const w = data?.worker;
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const todayRecord = w?.attendance.find(a => a.day === data?.today);
  const rate = w?.basis === "HOURLY" ? Number(w.rate) : w?.basis === "DAILY" ? Number(w.rate) / (data?.normalHours ?? 8) : null;
  const todayPay = rate !== null && todayRecord?.status === "PRESENT" ? rate * Number(todayRecord.hours) : null;
  const label = (s: string) => t[s as keyof typeof t] ?? s;
  const offset = (new Date(month + "-01T12:00:00Z").getUTCDay() + 6) % 7;
  const selectedDate = selectedDay === null ? "" : `${month}-${String(selectedDay).padStart(2, "0")}`;
  const selectedRecord = w?.attendance.find(a => a.day === selectedDate);
  const extraLabel = (en: string, hi: string, pa: string) => lang === "hi" ? hi : lang === "pa" ? pa : en;
  return <div className="worker-shell">
    <aside className="worker-sidebar">
      <div className="worker-sidebar-brand"><span className="worker-brand-mark"><PortalIcon name="home" size={23} /></span>
        <div><strong>{t.portal}</strong><small>{t.preview}</small></div></div>
      <nav aria-label={t.portal}>{(["home", "attendance", "payments", "query"] as const).map(p =>
        <button key={p} aria-current={page === p ? "page" : undefined} className={page === p ? "selected" : ""}
          onClick={() => { setPage(p); window.scrollTo(0, 0); }}><PortalIcon name={p} /><span>{t[p]}</span></button>)}</nav>
      <div className="worker-sidebar-footer"><button className="outline" onClick={close}>← {t.contractor}</button></div>
    </aside>
    <div className="worker-content">
    <header className="worker-top"><div className="worker-brand"><span className="worker-brand-mark"><PortalIcon name="home" size={23} /></span>
      <div><strong>{t.portal}</strong><small>{t.preview}</small></div></div>
      <div className="worker-breadcrumb">{t.portal} <span>/</span> <strong>{t[page]}</strong></div>
      <div className="worker-top-actions"><button className="worker-control-toggle" aria-label={extraLabel("Preview settings", "पूर्वावलोकन सेटिंग", "ਝਲਕ ਸੈਟਿੰਗਾਂ")}
        aria-expanded={controlsOpen} onClick={() => setControlsOpen(!controlsOpen)}><PortalIcon name="settings" /></button>
        <button className="outline worker-back" onClick={close}>← {t.contractor}</button></div></header>
    {controlsOpen && <div className="worker-controls">
      <label>{t.choose}<select value={id} onChange={e => setId(e.target.value)}>
        {choices.map(c => <option key={c.id} value={c.id}>{c.name} · {c.workerCode}</option>)}</select></label>
      <label>Language<select value={lang} onChange={e => void i18n.changeLanguage(e.target.value)}>
        <option value="en">English</option><option value="hi">हिंदी</option><option value="pa">ਪੰਜਾਬੀ</option></select></label>
    </div>}
    <main className="worker-main">
      {error && <div className="alert error">{error}</div>}
      {!w || !data ? <p>{t.none}</p> : <>
        <div className="worker-welcome"><div className="worker-avatar">{w.name.slice(0, 1)}</div>
          <div><small>{w.code} · {monthName(month, lang)}</small><h1>{w.name}</h1></div></div>
        {page === "home" && <>
          <section className="worker-hero"><div className="hero-top"><span>{t.welcome}</span><PortalIcon name="wallet" size={25} /></div>
            <strong>{currency(w.earned)}</strong><span>{t.earned} · {monthName(month, lang)}</span>
            <div className="hero-bottom"><span>{t.paid}<b>{currency(w.paid)}</b></span><span>{t.due}<b>{currency(w.due)}</b></span></div></section>
          <div className="worker-stats">
            {[[t.rate, currency(w.rate), "wallet"], [t.today, currency(todayPay), "chart"],
              [t.hours, w.hours, "clock"]].map(([k, v, icon]) =>
              <div className="card" key={k}><span className="stat-icon"><PortalIcon name={icon as keyof typeof iconPaths} /></span><small>{k}</small><strong>{v}</strong></div>)}
          </div>
          <p>{t.snapshot}</p>
          <section className="card worker-section"><h2>{lang === "hi" ? "अनुमानित मासिक कमाई" : lang === "pa" ? "ਅੰਦਾਜ਼ਨ ਮਹੀਨਾਵਾਰ ਕਮਾਈ" : "Estimated monthly total"}</h2>
            <strong>{currency(data.estimate)}</strong>
            <p>{lang === "hi" ? "बाकी दिनों का अनुमान रविवार छोड़कर है।" : lang === "pa" ? "ਬਾਕੀ ਦਿਨਾਂ ਦੇ ਅੰਦਾਜ਼ੇ ਵਿੱਚ ਐਤਵਾਰ ਸ਼ਾਮਲ ਨਹੀਂ ਹਨ।" :
              `Projection uses average earnings per recorded present day and ${data.expectedDaysLeft} remaining non-Sundays.`}</p></section>
          <section className="card worker-section"><div className="worker-section-head"><h2>{t.chart}</h2><span>{monthName(month, lang)}</span></div>
            <div className="worker-bars">{Array.from({ length: days }, (_, i) => {
              const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
              return <div key={i} title={`${i + 1}: ${a?.hours ?? 0}`} style={{ height: `${Math.max(2, Math.min(100, Number(a?.hours ?? 0) * 10))}%` }} />;
            })}</div></section>
          <section className="card worker-section"><h2>{t.extra}</h2><p>{t.calcNote}</p>
            <label className="extra-field">{t.hours}<input type="number" min="0" max="24" step=".25" value={extra} onChange={e => setExtra(e.target.value)} /></label>
            <strong>{t.estimate} · {rate === null || Number(extra) < 0 || Number(extra) > 24 ? "—" : currency(rate * Number(extra))}</strong></section>
        </>}
        {page === "attendance" && <section className="card worker-section"><h2>{t.calendar}</h2>
          <p>{monthName(month, lang)}</p>
          <div className="worker-calendar">{weekdays[lang].map((d, i) => <div className="weekday" key={`weekday-${i}`}>{d}</div>)}
            {Array.from({ length: offset }, (_, i) => <div key={`blank-${i}`} />)}
            {Array.from({ length: days }, (_, i) => {
            const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
            return <button type="button" onClick={() => setSelectedDay(i + 1)} aria-pressed={selectedDay === i + 1}
              className={`worker-day ${(a?.status ?? "NOT_RECORDED").toLowerCase()}`} key={i}>
              <strong>{i + 1}</strong><small>{a?.status === "PRESENT" ? `${a.hours} ${t.hours}` : label(a?.status ?? "NOT_RECORDED")}</small>
            </button>;
          })}</div>
          {selectedDay !== null && <div className="selected-day"><div><strong>{selectedDate}</strong>
            <small>{label(selectedRecord?.status ?? "NOT_RECORDED")} · {selectedRecord?.hours ?? "—"} {t.hours}</small></div>
            <button className="outline" onClick={() => { setDay(selectedDate); setPage("query"); }}>{t.query}</button></div>}
          <div className="calendar-key"><span className="present-key">{label("PRESENT")}</span><span className="absent-key">{label("ABSENT")}</span>
            <span className="rest-key">{label("WEEKLY_REST")}</span></div></section>}
        {page === "payments" && <section className="card worker-section"><h2>{t.payments}</h2>
          {!w.payments.length ? <p>{t.none}</p> : w.payments.map(p => <div className="worker-list-line" key={p.id}>
            <span>{p.day} · {p.method ?? "—"}</span><strong>{currency(p.amount)}</strong></div>)}</section>}
        {page === "query" && <section className="card worker-section"><h2>{t.query}</h2>
          <form className="worker-form" onSubmit={send}><label>{t.date}<input type="date" required value={day} onChange={e => setDay(e.target.value)} /></label>
            <label>{t.message}<textarea maxLength={1000} required value={message} onChange={e => setMessage(e.target.value)} /></label>
            <button className="primary" disabled={sending}>{sending ? "…" : t.send}</button></form>
          {notice && <p className="success alert">{notice}</p>}
          <h2>{t.history}</h2>{!data.queries.length ? <p>{t.none}</p> : data.queries.map(q =>
            <div className="worker-list-line" key={q.id}><span>{q.message}</span><strong>{q.status}</strong></div>)}</section>}
      </>}
    </main>
    <nav className="worker-nav">{(["home", "attendance", "payments", "query"] as const).map(p =>
      <button key={p} aria-current={page === p ? "page" : undefined} className={page === p ? "selected" : ""} onClick={() => { setPage(p); window.scrollTo(0, 0); }}>
        <PortalIcon name={p} size={21} /><span>{t[p]}</span></button>)}</nav>
    </div>
  </div>;
}
