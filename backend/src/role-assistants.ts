import { workspace } from "./workspace.js";
import { Prisma } from "@prisma/client";
import { dashboard, db } from "./dashboard.js";
import { workerPortal } from "./worker-portal.js";
import { explainWorkerPay, rupees } from "./pay-explanation.js";
function validateQuestion(question: string) {
  if (!question.trim() || question.length > 1000) throw new Error("Enter a question up to 1,000 characters.");
}

function previousMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month.");
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
export async function workerPayAssistant(workerId: string, month: string, question: string, language?: string) {
  validateQuestion(question);
  const previous = previousMonth(month);
  const current = await workerPortal(workerId, month);
  const prior = await workerPortal(workerId, previous);
  const w = current.worker, p = prior.worker;
  const priorPayable = p.paySource === "HOURLY_ESTIMATE" && !p.attendance.length ? null : p.payable;
  const difference = w.payable !== null && priorPayable !== null ?
    new Prisma.Decimal(w.payable).minus(priorPayable).toFixed(2) : null;
  const grossChange = priorPayable !== null && w.earned !== null && p.earned !== null ?
    new Prisma.Decimal(w.earned).minus(p.earned).toFixed(2) : null;
  const adjustmentChange = priorPayable !== null && w.adjustments !== null && p.adjustments !== null ?
    new Prisma.Decimal(w.adjustments).minus(p.adjustments).toFixed(2) : null;
  const facts = { month, gross: w.earned, adjustments: w.adjustments, components: w.components,
    payable: w.payable, recordedPaid: w.paid, balance: w.due, hours: w.hours, rate: w.rate, basis: w.basis,
    liveEstimate: current.live ? { gross: current.live.gross, payable: current.live.payable,
      asOf: current.live.asOf, basis: current.live.basis, provisional: true } : null,
    source: w.paySource, previousMonth: previous, previousPayable: priorPayable, payableChange: difference,
    grossChange, adjustmentChange,
    previousGross: priorPayable === null ? null : p.earned,
    previousAdjustments: priorPayable === null ? null : p.adjustments,
    previousComponents: priorPayable === null ? [] : p.components };
  return { answer: explainWorkerPay(question, facts, language), sources: [], mode: "verified", payFacts: facts };
}
export async function contractorAssistant(month: string, question: string) {
  validateQuestion(question);
  const data = await dashboard(month);
  const todayData = data.month === data.today.slice(0, 7) ? data : await dashboard(data.today.slice(0, 7));
  const pending = await db.workerQuery.count({ where: { companyId: workspace().companyId, status: "OPEN",
    worker: { contractorId: workspace().contractorId } } });
  const codes = [...new Set(question.toUpperCase().match(/\bW-\d+\b/g) || [])].slice(0, 5);
  const selected = data.workers.filter(w => codes.includes(w.code.toUpperCase())).map(w => ({
    code: w.code, hours: w.hours, gross: w.earned, adjustments: w.adjustments, payable: w.payable,
    recordedPaid: w.paid, balance: w.due, components: w.components,
  }));
  const facts = { month, workerCount: data.workers.length, presentToday: todayData.todayPresent,
    totals: data.totals, missingPayroll: data.missingPayroll, openWorkerQueries: pending,
    attendanceByDay: data.chart, requestedWorkers: selected };
  const lines = [`${month} · ${data.workers.length} workers`, `Recorded gross · ${rupees(data.totals.earned)}`,
    `Recorded paid · ${rupees(data.totals.paid)}`, `Recorded balance · ${rupees(data.totals.due)}`,
    `Present today · ${todayData.todayPresent}`, `Open worker queries · ${pending}`];
  if (data.missingPayroll) lines.push(`${data.missingPayroll} workers have unavailable payroll amounts. Totals exclude those amounts.`);
  for (const w of selected) lines.push(`${w.code} · ${w.hours}h · Payable ${rupees(w.payable)} · Paid ${rupees(w.recordedPaid)} · Balance ${rupees(w.balance)}`);
  return { answer: lines.join("\n"), sources: [], facts, mode: "verified" };
}
