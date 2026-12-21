import i18n from "i18next";
import { initReactI18next } from "react-i18next";

const en = {
  title: "Attendance & pay", subtitle: "Local workbook preview", workers: "Workers",
  search: "Search workers", select: "Select a worker", attendance: "Attendance",
  payroll: "Payroll snapshot", calculator: "Extra hours", hours: "Hours",
  total: "Total hours", rate: "Rate in workbook", gross: "Total payable",
  pf: "PF", esi: "ESI", net: "Net in hand", advance: "Advances",
  payable: "Net payable", paid: "Paid", balance: "Balance",
  draft: "Changes here are a temporary preview. The workbook and database stay unchanged.",
  snapshot: "Payroll values are saved Excel results. Attendance edits do not recalculate them.",
  estimate: "Estimate at 1× using the common Excel hourly equivalent. Exceptions and deductions are excluded.",
  calculate: "Calculate", loading: "Loading workbook…", empty: "No matching workers",
  local: "Local preview · Not live payroll", clear: "Reset preview",
};
const hi = {
  title: "हाजिरी और वेतन", subtitle: "स्थानीय Excel पूर्वावलोकन", workers: "कर्मचारी",
  search: "कर्मचारी खोजें", select: "कर्मचारी चुनें", attendance: "हाजिरी",
  payroll: "वेतन विवरण", calculator: "अतिरिक्त घंटे", hours: "घंटे",
  total: "कुल घंटे", rate: "Excel में दर", gross: "कुल देय",
  pf: "पीएफ", esi: "ईएसआई", net: "कटौती के बाद", advance: "अग्रिम",
  payable: "शुद्ध देय", paid: "भुगतान", balance: "बकाया",
  draft: "बदलाव अस्थायी हैं। Excel और डेटाबेस में कोई बदलाव नहीं होगा।",
  snapshot: "वेतन Excel में सहेजे गए परिणाम हैं। हाजिरी बदलने से ये नहीं बदलते।",
  estimate: "सामान्य प्रति घंटा दर पर 1× अनुमान। विशेष नियम और कटौतियाँ शामिल नहीं हैं।",
  calculate: "गणना करें", loading: "Excel लोड हो रहा है…", empty: "कोई कर्मचारी नहीं मिला",
  local: "स्थानीय पूर्वावलोकन", clear: "पूर्वावलोकन रीसेट करें",
};
const pa = {
  title: "ਹਾਜ਼ਰੀ ਅਤੇ ਤਨਖਾਹ", subtitle: "ਸਥਾਨਕ Excel ਝਲਕ", workers: "ਕਰਮਚਾਰੀ",
  search: "ਕਰਮਚਾਰੀ ਲੱਭੋ", select: "ਕਰਮਚਾਰੀ ਚੁਣੋ", attendance: "ਹਾਜ਼ਰੀ",
  payroll: "ਤਨਖਾਹ ਵੇਰਵਾ", calculator: "ਵਾਧੂ ਘੰਟੇ", hours: "ਘੰਟੇ",
  total: "ਕੁੱਲ ਘੰਟੇ", rate: "Excel ਵਿੱਚ ਦਰ", gross: "ਕੁੱਲ ਦੇਣਯੋਗ",
  pf: "ਪੀਐਫ", esi: "ਈਐਸਆਈ", net: "ਕਟੌਤੀ ਤੋਂ ਬਾਅਦ", advance: "ਪੇਸ਼ਗੀ",
  payable: "ਸ਼ੁੱਧ ਦੇਣਯੋਗ", paid: "ਭੁਗਤਾਨ", balance: "ਬਕਾਇਆ",
  draft: "ਬਦਲਾਅ ਅਸਥਾਈ ਹਨ। Excel ਅਤੇ ਡਾਟਾਬੇਸ ਨਹੀਂ ਬਦਲਣਗੇ।",
  snapshot: "ਤਨਖਾਹ Excel ਦੇ ਸੰਭਾਲੇ ਨਤੀਜੇ ਹਨ। ਹਾਜ਼ਰੀ ਬਦਲਣ ਨਾਲ ਇਹ ਨਹੀਂ ਬਦਲਦੇ।",
  estimate: "ਆਮ ਘੰਟਾਵਾਰ ਦਰ ਉੱਤੇ 1× ਅੰਦਾਜ਼ਾ। ਖਾਸ ਨਿਯਮ ਅਤੇ ਕਟੌਤੀਆਂ ਸ਼ਾਮਲ ਨਹੀਂ ਹਨ।",
  calculate: "ਗਿਣਤੀ ਕਰੋ", loading: "Excel ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ…", empty: "ਕੋਈ ਕਰਮਚਾਰੀ ਨਹੀਂ ਮਿਲਿਆ",
  local: "ਸਥਾਨਕ ਝਲਕ", clear: "ਝਲਕ ਮੁੜ ਸੈੱਟ ਕਰੋ",
};

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi }, pa: { translation: pa } },
  lng: "en", fallbackLng: "en", interpolation: { escapeValue: false },
});
export default i18n;
