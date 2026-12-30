type Component = { label: string; amount: string };
type Facts = { gross: string | null; payable: string | null; adjustments: string | null; components: Component[];
  recordedPaid: string; balance: string | null; hours: string; previousPayable: string | null; payableChange: string | null;
  liveEstimate?: { gross: string | null; payable: string | null; provisional: boolean } | null };
export function rupees(value: string | null) {
  if (value === null) return "—";
  const [whole, fraction] = value.replace(/^-/, "").split(".");
  const tail = whole.slice(-3), head = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${value.startsWith("-") ? "−" : ""}₹${head ? head + "," : ""}${tail}${fraction ? "." + fraction : ""}`;
}
export function explainWorkerPay(question: string, f: Facts, selectedLanguage?: string) {
  const detected = /[\u0A00-\u0A7F]|\b(kina|kinna|kyun|kyon|mera|meri)\b.*\b(haan|hai|hega|si)\b/i.test(question) ? "pa" :
    /[\u0900-\u097F]|\b(kyun|kaise|kitna|kitne|mera|meri|paise|kam)\b/i.test(question) ? "hi" : "en";
  const lang = selectedLanguage === "hi" || selectedLanguage === "pa" || selectedLanguage === "en" ? selectedLanguage : detected;
  const t = (en: string, hi: string, pa: string) => lang === "hi" ? hi : lang === "pa" ? pa : en;
  const payment = /payment|paid|balance|due|advance|भुगतान|बकाया|अग्रिम|ਭੁਗਤਾਨ|ਬਕਾਇਆ|ਪੇਸ਼ਗੀ/i.test(question);
  const hours = /hours|attendance|हाजिरी|घंटे|घंटों|ਘੰਟੇ|ਹਾਜ਼ਰੀ/i.test(question);
  const lines: string[] = [];
  if (hours) lines.push(t("Recorded hours", "दर्ज घंटे", "ਦਰਜ ਘੰਟੇ") + " · " + f.hours);
  if (f.gross !== null && f.payable !== null) {
    lines.push(t("Gross earnings", "सकल कमाई", "ਕੁੱਲ ਕਮਾਈ") + " · " + rupees(f.gross));
    if (f.components.length) for (const c of f.components) lines.push(c.label + " · " + rupees(c.amount));
    else if (f.adjustments !== null) lines.push(t("Recorded adjustments", "दर्ज समायोजन", "ਦਰਜ ਸਮਾਯੋਜਨ") + " · " + rupees(f.adjustments));
    lines.push(t("Payable", "देय राशि", "ਦੇਣਯੋਗ") + " · " + rupees(f.payable));
    if (f.payableChange !== null && f.previousPayable !== null)
      lines.push(t("Change from previous month", "पिछले महीने से बदलाव", "ਪਿਛਲੇ ਮਹੀਨੇ ਤੋਂ ਬਦਲਾਅ") + " · " + rupees(f.payableChange));
  } else if (f.liveEstimate?.gross != null) {
    lines.push(t("Provisional gross estimate", "अनुमानित सकल कमाई", "ਅੰਦਾਜ਼ਨ ਕੁੱਲ ਕਮਾਈ") + " · " + rupees(f.liveEstimate.gross));
    lines.push(t("Final payable is awaiting reviewed payroll.", "अंतिम देय राशि की समीक्षा बाकी है।", "ਅੰਤਿਮ ਦੇਣਯੋਗ ਦੀ ਜਾਂਚ ਬਾਕੀ ਹੈ।"));
  } else lines.push(t("Payroll figures are not available for this month yet.", "इस महीने के वेतन आंकड़े अभी उपलब्ध नहीं हैं।", "ਇਸ ਮਹੀਨੇ ਦੇ ਤਨਖਾਹ ਅੰਕੜੇ ਅਜੇ ਉਪਲਬਧ ਨਹੀਂ ਹਨ।"));
  if (payment || f.payable !== null) {
    lines.push(t("Recorded payments", "दर्ज भुगतान", "ਦਰਜ ਭੁਗਤਾਨ") + " · " + rupees(f.recordedPaid));
    lines.push(t("Recorded balance", "दर्ज बकाया", "ਦਰਜ ਬਕਾਇਆ") + " · " + rupees(f.balance));
  }
  lines.push(t("If a deduction or payment looks wrong, raise a query for that date.", "कटौती या भुगतान गलत लगे तो उस तारीख का सवाल भेजें।", "ਕਟੌਤੀ ਜਾਂ ਭੁਗਤਾਨ ਗਲਤ ਲੱਗੇ ਤਾਂ ਉਸ ਤਾਰੀਖ ਦਾ ਸਵਾਲ ਭੇਜੋ।"));
  return lines.join("\n");
}
