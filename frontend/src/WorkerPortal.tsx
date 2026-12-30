import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import "./i18n.js";
import "./worker.css";
import { WorkerAssistant } from "./WorkerAssistant.js";
import { requestJson } from "./http.js";

type WorkerData = {
  code: string; name: string; rate: string | null; basis: string | null; hours: string;
  earned: string | null; paid: string; due: string | null; paySource: string;
  excelColumns: { column: string; label: string; value: string }[] | null;
  attendance: { day: string; status: string; hours: string | null; overtimeHours?: string | null;
    checkIn?: string | null; checkOut?: string | null; remarks?: string | null }[];
  payments: { id: string; day: string; amount: string; method: string | null }[];
  advanceCredits?: { id: string; day: string; amount: string }[];
  earningsItems?: { label: string; amount: string }[];
  employerContributions?: { label: string; amount: string; basis: string }[];
};
type Portal = {
  month: string; today: string; normalHours: number; worker: WorkerData;
  live: { gross: string | null; payable: string | null; balance: string | null; asOf: string; checkedAt: string; reason: string | null; basis: "RULE" | "RATE_BASE" | "REUSED_TEMPLATE" } | null;
  runningShift: { startedAt: string; cutoff: string; serverTime: string; rate: string; base: string } | null;
  todayBasePay: string | null;
  estimate: string | null; expectedDaysLeft: number;
  queries: { id: string; message: string; kind: string; status: string; queriedOn: string; response: string | null; resolutionType?: string | null }[];
  breakdown: { gross: string; net: string; source: { columns?: Record<string, string | null> } } | null;
  calculation: { gross: string; net: string; variables: { variables?: Record<string, string> };
    rule: { grossFormula?: string; netFormula?: string } } | null;
};
type Choice = { id: string; name: string; workerCode: string };
const words = {
  en: { portal: "Worker portal", preview: "Local worker preview", contractor: "Contractor dashboard", choose: "Select test worker",
    home: "Home", attendance: "Attendance", payments: "Payments", query: "Raise a query", assistant: "Pay help", welcome: "Your earnings",
    rate: "Per day", earned: "Monthly gross", paid: "Recorded paid", due: "Recorded balance", today: "Today’s pay",
    hours: "Hours", calendar: "Attendance calendar", chart: "Hours by day", extra: "Extra hours calculator",
    estimate: "Estimated extra pay", calcNote: "Illustration using the base rate. Overtime rules are not applied.",
    date: "Date", message: "Describe your question", send: "Submit query", history: "Your queries",
    none: "No records yet", unknown: "Unavailable", saved: "Query submitted", snapshot: "Monthly pay uses saved payroll results.",
    PRESENT: "Present", ABSENT: "Absent", WEEKLY_REST: "Rest", HOLIDAY: "Holiday", LEAVE: "Leave", NOT_RECORDED: "No record" },
  hi: { portal: "कर्मचारी पोर्टल", preview: "स्थानीय परीक्षण", contractor: "ठेकेदार डैशबोर्ड", choose: "परीक्षण कर्मचारी चुनें",
    home: "होम", attendance: "हाजिरी", payments: "भुगतान", query: "सवाल पूछें", assistant: "वेतन सहायता", welcome: "आपकी कमाई",
    rate: "प्रतिदिन", earned: "मासिक सकल", paid: "दर्ज भुगतान", due: "दर्ज बकाया", today: "आज की कमाई",
    hours: "घंटे", calendar: "हाजिरी कैलेंडर", chart: "दिन के अनुसार घंटे", extra: "अतिरिक्त घंटे की गणना",
    estimate: "अनुमानित अतिरिक्त वेतन", calcNote: "आधार दर पर अनुमान। ओवरटाइम नियम लागू नहीं हैं।",
    date: "तारीख", message: "अपना सवाल लिखें", send: "सवाल भेजें", history: "आपके सवाल",
    none: "कोई रिकॉर्ड नहीं", unknown: "उपलब्ध नहीं", saved: "सवाल भेज दिया गया", snapshot: "मासिक वेतन सहेजे गए परिणामों पर आधारित है।",
    PRESENT: "उपस्थित", ABSENT: "अनुपस्थित", WEEKLY_REST: "साप्ताहिक छुट्टी", HOLIDAY: "अवकाश", LEAVE: "छुट्टी", NOT_RECORDED: "दर्ज नहीं" },
  pa: { portal: "ਕਰਮਚਾਰੀ ਪੋਰਟਲ", preview: "ਸਥਾਨਕ ਟੈਸਟ", contractor: "ਠੇਕੇਦਾਰ ਡੈਸ਼ਬੋਰਡ", choose: "ਟੈਸਟ ਕਰਮਚਾਰੀ ਚੁਣੋ",
    home: "ਹੋਮ", attendance: "ਹਾਜ਼ਰੀ", payments: "ਭੁਗਤਾਨ", query: "ਸਵਾਲ ਪੁੱਛੋ", assistant: "ਤਨਖਾਹ ਮਦਦ", welcome: "ਤੁਹਾਡੀ ਕਮਾਈ",
    rate: "ਰੋਜ਼ਾਨਾ ਦਰ", earned: "ਮਹੀਨਾਵਾਰ ਕੁੱਲ", paid: "ਦਰਜ ਭੁਗਤਾਨ", due: "ਦਰਜ ਬਕਾਇਆ", today: "ਅੱਜ ਦੀ ਕਮਾਈ",
    hours: "ਘੰਟੇ", calendar: "ਹਾਜ਼ਰੀ ਕੈਲੰਡਰ", chart: "ਦਿਨ ਅਨੁਸਾਰ ਘੰਟੇ", extra: "ਵਾਧੂ ਘੰਟਿਆਂ ਦੀ ਗਿਣਤੀ",
    estimate: "ਅੰਦਾਜ਼ਨ ਵਾਧੂ ਤਨਖਾਹ", calcNote: "ਮੂਲ ਦਰ ਉੱਤੇ ਅੰਦਾਜ਼ਾ। ਓਵਰਟਾਈਮ ਨਿਯਮ ਲਾਗੂ ਨਹੀਂ ਹਨ।",
    date: "ਤਾਰੀਖ", message: "ਆਪਣਾ ਸਵਾਲ ਲਿਖੋ", send: "ਸਵਾਲ ਭੇਜੋ", history: "ਤੁਹਾਡੇ ਸਵਾਲ",
    none: "ਕੋਈ ਰਿਕਾਰਡ ਨਹੀਂ", unknown: "ਉਪਲਬਧ ਨਹੀਂ", saved: "ਸਵਾਲ ਭੇਜਿਆ ਗਿਆ", snapshot: "ਮਹੀਨਾਵਾਰ ਤਨਖਾਹ ਸੰਭਾਲੇ ਨਤੀਜਿਆਂ ਉੱਤੇ ਆਧਾਰਿਤ ਹੈ।",
    PRESENT: "ਹਾਜ਼ਰ", ABSENT: "ਗੈਰਹਾਜ਼ਰ", WEEKLY_REST: "ਹਫ਼ਤਾਵਾਰੀ ਛੁੱਟੀ", HOLIDAY: "ਛੁੱਟੀ", LEAVE: "ਛੁੱਟੀ", NOT_RECORDED: "ਦਰਜ ਨਹੀਂ" },
};
async function request(path: string, body?: unknown) {
  return requestJson(path, body);
}
const currency = (v: string | number | null) => v === null ? "—" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v));

function RunningEarnings({ shift, label, note }: { shift: NonNullable<Portal["runningShift"]>; label: string; note: string }) {
  const [amount, setAmount] = useState(shift.base);
  useEffect(() => {
    const offset = Date.parse(shift.serverTime) - Date.now();
    const tick = () => {
      const end = Math.min(Date.now() + offset, Date.parse(shift.cutoff));
      const seconds = Math.max(0, Math.floor((end - Date.parse(shift.startedAt)) / 1000));
      setAmount((Number(shift.rate) * seconds / 3600).toFixed(2));
    };
    tick(); const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [shift.startedAt, shift.cutoff, shift.serverTime, shift.rate]);
  return <section className="card worker-section"><small>{label}</small><h2>{currency(amount)}</h2><p>{note}</p></section>;
}

const iconPaths = {
  home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z",
  attendance: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M14 14h3",
  payments: "M3 6h18v13H3z M3 10h18 M7 15h4",
  query: "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 3",
  wallet: "M3 6h16v14H3z M3 6l13-3v3 M16 11h5v5h-5z",
  chart: "M4 20h16 M7 16v-5 M12 16V5 M17 16V8",
  settings: "M4 7h16 M4 17h16 M8 4v6 M16 14v6",
  assistant: "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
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

export function WorkerPortal({ month: initialMonth, close, authenticatedWorker = false, workerId = "" }: { month: string; close: () => void; authenticatedWorker?: boolean; workerId?: string }) {
  const [month, setMonth] = useState(initialMonth);
  const { i18n } = useTranslation();
  const lang = (["en", "hi", "pa"].includes(i18n.language) ? i18n.language : "en") as keyof typeof words;
  const t = words[lang];
  const [choices, setChoices] = useState<Choice[]>([]);
  const [workerSearch, setWorkerSearch] = useState("");
  const [id, setId] = useState(workerId);
  const [data, setData] = useState<Portal | null>(null);
  const [page, setPage] = useState<"home" | "attendance" | "payments" | "query" | "assistant">("home");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [extra, setExtra] = useState("1");
  const [day, setDay] = useState(month + "-01");
  const [message, setMessage] = useState("");
  const [queryKind, setQueryKind] = useState("QUERY");
  const [controlsOpen, setControlsOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  useEffect(() => {
    if (authenticatedWorker) return;
    request("/api/worker-preview").then((list: Choice[]) => { setChoices(list); setId(list[0]?.id ?? ""); }).catch(e => setError(e.message));
  }, [authenticatedWorker]);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setData(null); setNotice(""); setMessage(""); setError(""); setRefreshFailed(false);
    request(`/api/worker-preview/${id}?month=${month}`).then((p: Portal) => {
      if (!cancelled) setData(p);
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [id, month]);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let pending = false;
    const refresh = async () => {
      const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).formatToParts(new Date());
      const indiaMonth = `${parts.find(p => p.type === "year")?.value}-${parts.find(p => p.type === "month")?.value}`;
      if (month !== indiaMonth || pending || document.hidden) return;
      pending = true;
      try {
        const result: Portal = await request(`/api/worker-preview/${id}?month=${month}`);
        if (!cancelled) { setData(result); setRefreshFailed(false); }
      } catch { if (!cancelled) setRefreshFailed(true); }
      finally { pending = false; }
    };
    const timer = window.setInterval(() => void refresh(), 60000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", onVisible); document.removeEventListener("visibilitychange", onVisible); };
  }, [id, month]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      await request(`/api/worker-preview/${id}/queries`, { day, message, kind: queryKind });
      setData(await request(`/api/worker-preview/${id}?month=${month}`));
      setMessage(""); setNotice(t.saved); setError("");
    } catch (e) { setError(String(e)); }
    finally { setSending(false); }
  }
  const w = data?.worker;
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const rate = w?.basis === "HOURLY" ? Number(w.rate) : w?.basis === "DAILY" ? Number(w.rate) / (data?.normalHours ?? 8) : null;
  const importedPerDay = w?.excelColumns?.find(item => /\bper\s*day\b|daily\s*(rate|wage|salary)/i.test(item.label))?.value;
  const perDayAmount = w?.basis === "DAILY" ? w.rate : (importedPerDay ? importedPerDay.replace(/[₹,\s]/g, "") : null);
  const label = (s: string) => t[s as keyof typeof t] ?? s;
  const offset = (new Date(month + "-01T12:00:00Z").getUTCDay() + 6) % 7;
  const selectedDate = selectedDay === null ? "" : `${month}-${String(selectedDay).padStart(2, "0")}`;
  const selectedRecord = w?.attendance.find(a => a.day === selectedDate);
  const extraLabel = (en: string, hi: string, pa: string) => lang === "hi" ? hi : lang === "pa" ? pa : en;
  const exitLabel = authenticatedWorker ? extraLabel("Sign out", "साइन आउट", "ਸਾਈਨ ਆਉਟ") : t.contractor;
  return <div className="worker-shell">
    <aside className="worker-sidebar">
      <div className="worker-sidebar-brand"><span className="worker-brand-mark"><PortalIcon name="home" size={23} /></span>
        <div><strong>{t.portal}</strong><small>{authenticatedWorker ? t.home : t.preview}</small></div></div>
      <nav aria-label={t.portal}>{(["home", "attendance", "payments", "query", "assistant"] as const).map(p =>
        <button key={p} aria-current={page === p ? "page" : undefined} className={page === p ? "selected" : ""}
          onClick={() => { setPage(p); window.scrollTo(0, 0); }}><PortalIcon name={p} /><span>{t[p]}</span></button>)}</nav>
      <div className="worker-sidebar-footer"><button className="outline" onClick={close}>{exitLabel}</button></div>
    </aside>
    <div className="worker-content">
    <header className="worker-top"><div className="worker-brand"><span className="worker-brand-mark"><PortalIcon name="home" size={23} /></span>
      <div><strong>{t.portal}</strong><small>{authenticatedWorker ? t.home : t.preview}</small></div></div>
      <div className="worker-breadcrumb">{t.portal} <span>/</span> <strong>{t[page]}</strong></div>
      <div className="worker-top-actions"><label className="worker-language"><span className="sr-only">Language</span>
        <select value={lang} onChange={e => void i18n.changeLanguage(e.target.value)} aria-label="Language">
          <option value="en">English</option><option value="hi">हिंदी</option><option value="pa">ਪੰਜਾਬੀ</option>
        </select></label><button className="worker-control-toggle" aria-label={extraLabel("Portal settings", "पोर्टल सेटिंग", "ਪੋਰਟਲ ਸੈਟਿੰਗਾਂ")}
        aria-expanded={controlsOpen} onClick={() => setControlsOpen(!controlsOpen)}><PortalIcon name="settings" /></button>
        <button className="outline worker-back" onClick={close}>{exitLabel}</button></div></header>
    {controlsOpen && <div className="worker-controls">
      <button className="outline" onClick={close}>{exitLabel}</button>
    </div>}
    <main className="worker-main">
      {!authenticatedWorker && <section className="worker-preview-picker" aria-label={t.preview}>
        <strong>{t.preview}</strong>
        <input type="search" aria-label={extraLabel("Search preview workers", "परीक्षण कर्मचारी खोजें", "ਟੈਸਟ ਕਰਮਚਾਰੀ ਲੱਭੋ")}
          placeholder={extraLabel("Search name or ID", "नाम या ID खोजें", "ਨਾਮ ਜਾਂ ID ਲੱਭੋ")}
          value={workerSearch} onChange={e => setWorkerSearch(e.target.value)} />
        <select aria-label={t.choose} value={id} onChange={e => setId(e.target.value)}>
          {choices.filter(c => c.id === id || (c.name + " " + c.workerCode).toLowerCase().includes(workerSearch.trim().toLowerCase()))
            .map(c => <option key={c.id} value={c.id}>{c.name} · {c.workerCode}</option>)}
        </select>
      </section>}
      <div className="worker-month-bar"><label>{extraLabel("Wage month", "वेतन महीना", "ਤਨਖਾਹ ਮਹੀਨਾ")}
        <input type="month" value={month} onChange={e => { if (e.target.value) {
          setMonth(e.target.value); setDay(e.target.value + "-01"); setSelectedDay(null); setNotice("");
        } }} /></label></div>
      {error && <div className="alert error">{error}</div>}
      {!w || !data ? <p>{error ? t.none : extraLabel("Loading your records…", "आपके रिकॉर्ड लोड हो रहे हैं…", "ਤੁਹਾਡੇ ਰਿਕਾਰਡ ਲੋਡ ਹੋ ਰਹੇ ਹਨ…")}</p> : <>
        <div className="worker-welcome"><div className="worker-avatar">{w.name.slice(0, 1)}</div>
          <div><small>{w.code} · {monthName(month, lang)}</small><h1>{w.name}</h1></div></div>
        {page === "home" && <>
          {refreshFailed && <p className="alert" role="status">{extraLabel("Update unavailable. Showing the last received figures.", "अपडेट उपलब्ध नहीं है। पिछले आंकड़े दिखाए जा रहे हैं।", "ਅੱਪਡੇਟ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਪਿਛਲੇ ਅੰਕੜੇ ਦਿਖਾਏ ਜਾ ਰਹੇ ਹਨ।")}</p>}
          <section className="worker-hero"><div className="hero-top"><span>{data.live ? extraLabel("Live earnings", "अब तक की कमाई", "ਹੁਣ ਤੱਕ ਦੀ ਕਮਾਈ") : t.welcome}</span><PortalIcon name="wallet" size={25} /></div>
            <strong>{currency(data.live ? data.live.gross : w.earned)}</strong><span>{data.live?.basis === "RATE_BASE" ? extraLabel("Base earnings from recorded attendance days", "दर्ज हाज़िरी के दिनों से आधार कमाई", "ਦਰਜ ਹਾਜ਼ਰੀ ਵਾਲੇ ਦਿਨਾਂ ਤੋਂ ਮੂਲ ਕਮਾਈ") : data.live ? extraLabel("Gross from recorded attendance", "दर्ज हाजिरी से सकल कमाई", "ਦਰਜ ਹਾਜ਼ਰੀ ਤੋਂ ਕੁੱਲ ਕਮਾਈ") : t.earned} · {monthName(month, lang)}</span>
            <div className="hero-bottom"><span>{t.paid}<b>{currency(w.paid)}</b></span><span>{data.live ? extraLabel("Estimated payable", "अनुमानित देय", "ਅੰਦਾਜ਼ਨ ਦੇਣਯੋਗ") : t.due}<b>{currency(data.live ? data.live.payable : w.due)}</b></span></div>
            {data.live?.balance != null && <small>{extraLabel("Estimated balance after recorded payments", "दर्ज भुगतान के बाद अनुमानित बकाया", "ਦਰਜ ਭੁਗਤਾਨ ਤੋਂ ਬਾਅਦ ਅੰਦਾਜ਼ਨ ਬਕਾਇਆ")} · {currency(data.live.balance)}</small>}
            {data.live && <small>{extraLabel("Refreshes every minute while open", "खुला रहने पर हर मिनट अपडेट", "ਖੁੱਲ੍ਹਾ ਹੋਣ ਤੇ ਹਰ ਮਿੰਟ ਅੱਪਡੇਟ")} · {new Date(data.live.checkedAt).toLocaleTimeString(lang === "en" ? "en-IN" : lang, { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}</small>}
          </section>
          <div className="worker-quick-links">
            {(["attendance", "payments", "query"] as const).map(p => <button key={p} onClick={() => {
              setPage(p); window.scrollTo(0, 0);
            }}><PortalIcon name={p} /><span>{t[p]}</span><span aria-hidden="true">→</span></button>)}
          </div>
          {data.live && !data.live.payable && <p>{extraLabel("Payable is unavailable until the company’s pay rules and inputs are reviewed.", "कंपनी के वेतन नियमों और इनपुट की समीक्षा तक देय राशि उपलब्ध नहीं है।", "ਕੰਪਨੀ ਦੇ ਤਨਖਾਹ ਨਿਯਮਾਂ ਅਤੇ ਇਨਪੁੱਟ ਦੀ ਜਾਂਚ ਤੱਕ ਦੇਣਯੋਗ ਰਕਮ ਉਪਲਬਧ ਨਹੀਂ ਹੈ।")}</p>}
          {data.live?.basis === "REUSED_TEMPLATE" && <p>{extraLabel("Gross is an estimate using the previous workbook’s fixed inputs. Your company must review them for this month.", "सकल कमाई पिछली वर्कबुक के स्थिर इनपुट पर अनुमान है। कंपनी को इस महीने उनकी समीक्षा करनी होगी।", "ਕੁੱਲ ਕਮਾਈ ਪਿਛਲੀ ਵਰਕਬੁੱਕ ਦੇ ਸਥਿਰ ਇਨਪੁੱਟਾਂ ਉੱਤੇ ਅੰਦਾਜ਼ਾ ਹੈ। ਕੰਪਨੀ ਨੂੰ ਇਸ ਮਹੀਨੇ ਉਨ੍ਹਾਂ ਦੀ ਜਾਂਚ ਕਰਨੀ ਚਾਹੀਦੀ ਹੈ।")}</p>}
          {data.runningShift && <RunningEarnings shift={data.runningShift}
            label={extraLabel("Running shift · estimated base", "चालू शिफ्ट · अनुमानित आधार", "ਚੱਲ ਰਹੀ ਸ਼ਿਫਟ · ਅੰਦਾਜ਼ਨ ਮੂਲ")} 
            note={extraLabel("Updates each second. Final hours are confirmed by your contractor and are not yet included in recorded earnings.", "हर सेकंड अपडेट होता है। अंतिम घंटे ठेकेदार तय करता है और अभी दर्ज कमाई में शामिल नहीं हैं।", "ਹਰ ਸਕਿੰਟ ਅੱਪਡੇਟ ਹੁੰਦਾ ਹੈ। ਅੰਤਿਮ ਘੰਟੇ ਠੇਕੇਦਾਰ ਪੱਕੇ ਕਰਦਾ ਹੈ ਅਤੇ ਅਜੇ ਦਰਜ ਕਮਾਈ ਵਿੱਚ ਸ਼ਾਮਲ ਨਹੀਂ ਹਨ।")} />}
          <button className="outline worker-pay-help-link" onClick={() => { setPage("assistant"); window.scrollTo(0, 0); }}>
            <PortalIcon name="assistant" /> {t.assistant} →
          </button>
          <div className="worker-quick-actions">
            {(["attendance", "payments", "query"] as const).map(p => <button key={p} onClick={() => { setPage(p); window.scrollTo(0, 0); }}>
              <PortalIcon name={p} /><span>{t[p]}</span><b aria-hidden="true">→</b></button>)}
          </div>
          <div className="worker-stats">
            {[[t.rate, currency(perDayAmount), "wallet"], [extraLabel("Today’s base pay", "आज का आधार वेतन", "ਅੱਜ ਦੀ ਮੂਲ ਤਨਖਾਹ"), currency(data.todayBasePay), "chart"],
              [t.hours, w.hours, "clock"]].map(([k, v, icon]) =>
              <div className="card" key={k}><span className="stat-icon"><PortalIcon name={icon as keyof typeof iconPaths} /></span><small>{k}</small><strong>{v}</strong></div>)}
          </div>
          {!data.calculation && <p>{t.snapshot}</p>}
          {data.calculation && !w.excelColumns?.length && <details className="card worker-section worker-detail-disclosure">
            <summary>{extraLabel("Pay breakdown", "वेतन का विवरण", "ਤਨਖਾਹ ਦਾ ਵੇਰਵਾ")}</summary>
            <div className="worker-list-line"><span>{t.earned}</span><strong>{currency(data.calculation.gross)}</strong></div>
            <div className="worker-list-line"><span>{extraLabel("Payable", "देय राशि", "ਦੇਣਯੋਗ")}</span><strong>{currency(data.calculation.net)}</strong></div>
            <button className="outline" onClick={() => setPage("assistant")}>{t.assistant} →</button>
          </details>}
          {!!w.excelColumns?.length && <details className="card worker-section worker-detail-disclosure">
            <summary>{extraLabel("Pay breakdown", "वेतन का विवरण", "ਤਨਖਾਹ ਦਾ ਵੇਰਵਾ")}</summary>
            <h2>{extraLabel("Pay explanation", "वेतन का विवरण", "ਤਨਖਾਹ ਦਾ ਵੇਰਵਾ")}</h2>
            <p>{extraLabel("Saved payroll values. Contact your contractor if a value looks wrong.",
              "Excel में सहेजे गए वेतन के आंकड़े। गलती होने पर ठेकेदार से संपर्क करें।",
              "Excel ਵਿੱਚ ਸੰਭਾਲੇ ਤਨਖਾਹ ਦੇ ਅੰਕੜੇ। ਗਲਤੀ ਲਈ ਠੇਕੇਦਾਰ ਨਾਲ ਸੰਪਰਕ ਕਰੋ।")}</p>
            {w.excelColumns.filter(item => item.label && !/bank|account|ifsc|uan|esic no|signature|father|husband/i.test(item.label)).map(item =>
              <div className="worker-list-line" key={item.column}><span>{item.label}</span>
                <strong>{item.value || extraLabel("Not provided", "दर्ज नहीं", "ਦਰਜ ਨਹੀਂ")}</strong></div>)}
          </details>}
          {!!(w.earningsItems?.length || w.employerContributions?.length) && <details className="card worker-section worker-detail-disclosure">
            <summary>{extraLabel("Allowances and employer contributions", "भत्ते और नियोक्ता योगदान", "ਭੱਤੇ ਅਤੇ ਨਿਯੋਗਤਾ ਯੋਗਦਾਨ")}</summary>
            {w.earningsItems?.map((item, i) => <div className="worker-list-line" key={"a" + i}>
              <span>{item.label}</span><strong>{currency(item.amount)}</strong></div>)}
            {!!w.employerContributions?.length && <p>{extraLabel("Employer shares are shown for information and are not deducted from your pay.",
              "नियोक्ता का हिस्सा आपके वेतन से नहीं काटा जाता।", "ਨਿਯੋਗਤਾ ਦਾ ਹਿੱਸਾ ਤੁਹਾਡੀ ਤਨਖਾਹ ਵਿੱਚੋਂ ਨਹੀਂ ਕੱਟਿਆ ਜਾਂਦਾ।")}</p>}
            {w.employerContributions?.map((item, i) => <div className="worker-list-line" key={"e" + i}>
              <span>{item.label}</span><strong>{currency(item.amount)}</strong></div>)}
          </details>}
          <details className="card worker-section worker-detail-disclosure"><summary>{lang === "hi" ? "अनुमानित मासिक कमाई" : lang === "pa" ? "ਅੰਦਾਜ਼ਨ ਮਹੀਨਾਵਾਰ ਕਮਾਈ" : "Estimated monthly total"}</summary>
            <strong>{currency(data.estimate)}</strong>
            <p>{lang === "hi" ? "बाकी दिनों का अनुमान रविवार छोड़कर है।" : lang === "pa" ? "ਬਾਕੀ ਦਿਨਾਂ ਦੇ ਅੰਦਾਜ਼ੇ ਵਿੱਚ ਐਤਵਾਰ ਸ਼ਾਮਲ ਨਹੀਂ ਹਨ।" :
              `Projection uses average earnings per recorded present day and ${data.expectedDaysLeft} remaining non-Sundays.`}</p></details>
          <details className="card worker-section worker-detail-disclosure"><summary>{t.chart}</summary><div className="worker-section-head"><span>{monthName(month, lang)}</span></div>
            <div className="worker-bars">{Array.from({ length: days }, (_, i) => {
              const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
              return <div key={i} title={`${i + 1}: ${a?.hours ?? 0}`} style={{ height: `${Math.max(2, Math.min(100, Number(a?.hours ?? 0) * 10))}%` }} />;
            })}</div></details>
          <details className="card worker-section worker-detail-disclosure"><summary>{t.extra}</summary><p>{t.calcNote}</p>
            <label className="extra-field">{t.hours}<input type="number" min="0" max="24" step=".25" value={extra} onChange={e => setExtra(e.target.value)} /></label>
            <strong>{t.estimate} · {rate === null || Number(extra) < 0 || Number(extra) > 24 ? "—" : currency(rate * Number(extra))}</strong></details>
        </>}
        {page === "assistant" && <WorkerAssistant key={id + month} api={request} month={month} lang={lang}
          previewId={authenticatedWorker ? undefined : id} />}
        {page === "attendance" && <section className="card worker-section"><h2>{t.calendar}</h2>
          <p>{monthName(month, lang)}</p>
          <div className="worker-calendar">{weekdays[lang].map((d, i) => <div className="weekday" key={`weekday-${i}`}>{d}</div>)}
            {Array.from({ length: offset }, (_, i) => <div key={`blank-${i}`} />)}
            {Array.from({ length: days }, (_, i) => {
            const a = w.attendance.find(x => x.day === `${month}-${String(i + 1).padStart(2, "0")}`);
            return <button type="button" onClick={() => setSelectedDay(i + 1)} aria-pressed={selectedDay === i + 1}
              className={`worker-day ${(a?.status ?? "NOT_RECORDED").toLowerCase()}`} key={i}>
              <strong>{i + 1}</strong><small>{a?.status === "PRESENT" ? `${a.hours} ${t.hours}${Number(a.overtimeHours ?? 0) > 0 ? ` · OT ${a.overtimeHours}h` : ""}` : label(a?.status ?? "NOT_RECORDED")}</small>
            </button>;
          })}</div>
          {selectedDay !== null && <div className="selected-day"><div><strong>{selectedDate}</strong>
            <small>{label(selectedRecord?.status ?? "NOT_RECORDED")} · {selectedRecord?.hours ?? "—"} {t.hours}
              {Number(selectedRecord?.overtimeHours ?? 0) > 0 ? ` · OT ${selectedRecord?.overtimeHours}h` : ""}
              {selectedRecord?.checkIn || selectedRecord?.checkOut ? ` · ${selectedRecord.checkIn ?? "—"}–${selectedRecord.checkOut ?? "—"}` : ""}</small></div>
            <button className="outline" onClick={() => { setDay(selectedDate); setPage("query"); }}>{t.query}</button></div>}
          <div className="calendar-key"><span className="present-key">{label("PRESENT")}</span><span className="absent-key">{label("ABSENT")}</span>
            <span className="rest-key">{label("WEEKLY_REST")}</span></div></section>}
        {page === "payments" && <section className="card worker-section"><h2>{t.payments}</h2>
          {!w.payments.length && !w.advanceCredits?.length && <p>{t.none}</p>}
          {w.payments.map(p => <div className="worker-list-line" key={p.id}>
            <span>{p.day} · {p.method ?? "—"}</span><strong>{currency(p.amount)}</strong></div>)}
          {w.advanceCredits?.map(p => <div className="worker-list-line" key={p.id}>
            <span>{p.day} · {extraLabel("Advance credit", "अग्रिम समायोजन", "ਪੇਸ਼ਗੀ ਸਮਾਯੋਜਨ")}</span><strong>{currency(p.amount)}</strong></div>)}</section>}
        {page === "query" && <section className="card worker-section"><h2>{t.query}</h2>
          <form className="worker-form" onSubmit={send}><label>{t.date}<input type="date" required value={day} onChange={e => setDay(e.target.value)} /></label>
            <label>{extraLabel("Request type", "अनुरोध का प्रकार", "ਬੇਨਤੀ ਦੀ ਕਿਸਮ")}<select value={queryKind} onChange={e => setQueryKind(e.target.value)}>
              <option value="QUERY">{extraLabel("Question", "सवाल", "ਸਵਾਲ")}</option>
              <option value="WAGE_DISPUTE">{extraLabel("Wage dispute", "वेतन विवाद", "ਤਨਖਾਹ ਵਿਵਾਦ")}</option></select></label>
            <label>{t.message}<textarea maxLength={1000} required value={message} onChange={e => setMessage(e.target.value)} /></label>
            <button className="primary" disabled={sending}>{sending ? "…" : t.send}</button></form>
          {notice && <p className="success alert">{notice}</p>}
          <h2>{t.history}</h2>{!data.queries.length ? <p>{t.none}</p> : data.queries.map(q =>
            <div className="worker-list-line" key={q.id}><span>{q.kind === "WAGE_DISPUTE" ? extraLabel("Wage dispute", "वेतन विवाद", "ਤਨਖਾਹ ਵਿਵਾਦ") + " · " : ""}{q.queriedOn.slice(0, 10)} · {q.message}
              {q.response && <p>{q.response}</p>}
              {q.status === "RESOLVED" && <button className="outline" onClick={() => {
                const reason = window.prompt(extraLabel("Why should this be reopened?", "इसे दोबारा क्यों खोलना है?", "ਇਹ ਦੁਬਾਰਾ ਕਿਉਂ ਖੋਲ੍ਹਣਾ ਹੈ?"));
                if (!reason?.trim()) return;
                void request(`/api/worker-preview/${id}/queries/${q.id}/reopen`, { reason })
                  .then(async () => { setData(await request(`/api/worker-preview/${id}?month=${month}`)); setNotice(t.saved); })
                  .catch(e => setError(String(e)));
              }}>{extraLabel("Reopen", "दोबारा खोलें", "ਦੁਬਾਰਾ ਖੋਲ੍ਹੋ")}</button>}
            </span><strong>{q.status === "RESOLVED" ?
                extraLabel("Resolved", "हल हुआ", "ਹੱਲ ਹੋਇਆ") : q.status === "IN_REVIEW" ?
                  extraLabel("In review", "समीक्षा में", "ਜਾਂਚ ਅਧੀਨ") : extraLabel("Open", "खुला", "ਖੁੱਲ੍ਹਾ")}</strong></div>)}</section>}
      </>}
    </main>
    <nav className="worker-nav">{(["home", "attendance", "payments", "query", "assistant"] as const).map(p =>
      <button key={p} aria-current={page === p ? "page" : undefined} className={page === p ? "selected" : ""} onClick={() => { setPage(p); window.scrollTo(0, 0); }}>
        <PortalIcon name={p} size={21} /><span>{t[p]}</span></button>)}</nav>
    </div>
  </div>;
}
