import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import "./style.css";
import "./design.css";
import "./i18n.js";
import { WorkerPortal } from "./WorkerPortal.js";

const month = "2026-10";
const attendance = Array.from({ length: 22 }, (_, i) => ({
  day: month + "-" + String(i + 1).padStart(2, "0"), status: "PRESENT", hours: "8",
}));
const fixture = {
  month, today: "2026-12-21", normalHours: 8, live: null, runningShift: null, todayBasePay: null,
  estimate: "20000", expectedDaysLeft: 3, queries: [], breakdown: null, calculation: null,
  worker: { code: "W-1", name: "Fictional Worker", rate: "100", basis: "HOURLY", hours: "176",
    earned: "17600", paid: "10000", due: "7600", paySource: "EXCEL_SNAPSHOT", excelColumns: null,
    attendance, payments: [{ id: "p1", day: "2026-10-10", amount: "10000", method: "Bank" }] },
};
window.fetch = async () => new Response(JSON.stringify(fixture), { headers: { "Content-Type": "application/json" } });
function Measure() {
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.querySelector(".worker-hero")) return;
      window.clearInterval(timer);
      document.querySelector(".worker-hero")!.getBoundingClientRect();
      const result = document.getElementById("measurement")!;
      const measurement = { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
        layoutReadyMs: Math.round(performance.now()), navigationMs: Math.round(performance.getEntriesByType("navigation")[0]?.duration ?? 0),
        visibleCards: document.querySelectorAll(".worker-stats .card").length };
      result.textContent = JSON.stringify(measurement);
      if (window.parent !== window) window.parent.postMessage({ type: "portal-measurement", result: measurement }, location.origin);
    }, 10);
    return () => window.clearInterval(timer);
  }, []);
  return <WorkerPortal month={month} workerId="fictional" authenticatedWorker close={() => {}} />;
}
createRoot(document.getElementById("root")!).render(<Measure />);
