import { workspace } from "./workspace.js";
import { db, dashboard } from "./dashboard.js";
import { dateOnly } from "./demo.js";
import { Prisma } from "@prisma/client";
import { queueQueryNotice } from "./notifications.js";
import { previewRule } from "./company-pay-rules.js";
import { shiftCutoff, shiftSeconds } from "./shift-time.js";
import { paidDayFraction } from "./attendance-proration.js";

// Local preview endpoints. Replace worker selection with an authenticated session before deployment.
export async function workerList() {
  return db.worker.findMany({
    where: { companyId: workspace().companyId, contractorId: workspace().contractorId },
    select: { id: true, name: true, workerCode: true }, orderBy: { workerCode: "asc" },
  });
}
export async function workerPortal(id: string, month: string) {
  const data = await dashboard(month, id);
  const worker = data.workers.find(w => w.id === id);
  if (!worker) throw new Error("Worker not found.");
  const queries = await db.workerQuery.findMany({
    where: { companyId: workspace().companyId, workerId: id }, orderBy: { createdAt: "desc" },
    select: { id: true, message: true, kind: true, status: true, queriedOn: true, response: true, resolutionType: true, correctionRunId: true },
  });
  const cutoff = data.today.slice(0, 7) === month ? data.today :
    data.today.slice(0, 7) > month ? month + "-31" : month + "-00";
  const presentDayUnits = worker.attendance.filter(a => a.status === "PRESENT" && a.day <= cutoff).reduce((sum, a) => {
    return sum.plus(paidDayFraction(a.hours, data.contractor.normalHours));
  }, new Prisma.Decimal(0));
  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  let expectedDaysLeft = 0;
  for (let d = 1; d <= monthEnd; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    if (day > cutoff && dateOnly(day).getUTCDay() !== 0) expectedDaysLeft++;
  }
  const line = await db.payrollLine.findFirst({ where: { companyId: workspace().companyId, workerId: id,
    payroll: { contractorId: workspace().contractorId, periodStart: dateOnly(month + "-01") } }, select: { breakdown: true, gross: true, net: true } });
  const run = await db.calculatedRun.findFirst({ where: { companyId: workspace().companyId, contractorId: workspace().contractorId,
    periodStart: dateOnly(month + "-01") }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { rule: true, lines: { where: { workerId: id } } } });
  const calculated = run?.lines[0];
  const todayAttendance = worker.attendance.find(a => a.day === data.today && a.status === "PRESENT");
  const todayRate = todayAttendance ? await db.workerRate.findFirst({ where: {
    companyId: workspace().companyId, workerId: id, startsOn: { lte: dateOnly(data.today) },
  }, orderBy: { startsOn: "desc" } }) : null;
  const normalHours = data.contractor.normalHours;
  const todayDayFraction = paidDayFraction(todayAttendance?.hours, normalHours);
  const todayBasePay = todayRate?.basis === "DAILY" ? todayRate.amount.mul(todayDayFraction).toFixed(2) :
    todayRate?.basis === "HOURLY" && todayAttendance?.hours != null ? todayRate.amount.mul(todayAttendance.hours).toFixed(2) : null;
  const shift = month === data.today.slice(0, 7) ? await db.workShift.findFirst({ where: { companyId: workspace().companyId, workerId: id,
    day: dateOnly(data.today), activeKey: { not: null } } }) : null;
  const shiftRate = shift ? await db.workerRate.findFirst({ where: { companyId: workspace().companyId, workerId: id,
    startsOn: { lte: dateOnly(data.today) } }, orderBy: { startsOn: "desc" } }) : null;
  const now = new Date();
  const runningShift = shift && shiftRate?.basis === "HOURLY" ? { startedAt: shift.startedAt.toISOString(),
    cutoff: shiftCutoff(data.today).toISOString(), serverTime: now.toISOString(), rate: shiftRate.amount.toFixed(2),
    base: shiftRate.amount.mul(shiftSeconds(shift.startedAt, now, data.today)).div(3600).toFixed(2) } : null;
  let live: { gross: string | null; payable: string | null; balance: string | null; asOf: string; checkedAt: string; reason: string | null; basis: "RULE" | "RATE_BASE" | "REUSED_TEMPLATE" } | null = null;
  if (month === data.today.slice(0, 7)) {
    live = { gross: null, payable: null, balance: null, asOf: data.today, checkedAt: new Date().toISOString(), reason: null, basis: "RULE" };
    try {
      const preview = await previewRule(month, db, workspace(), { workerId: id, asOf: data.today });
      const row = preview.workers.find(w => w.workerId === id);
      if (!row || row.error || row.gross === null || row.net === null) throw new Error("Live calculation needs review.");
      live.gross = row.gross;
      if ("requiresInputReview" in preview && preview.requiresInputReview) {
        live.basis = "REUSED_TEMPLATE";
        live.reason = "Prior workbook inputs are provisional until reviewed for this month.";
      } else {
        live.payable = row.net;
        live.balance = new Prisma.Decimal(row.net).minus(worker.paid).toFixed(2);
      }
    } catch {
        const rates = await db.workerRate.findMany({ where: { companyId: workspace().companyId, workerId: id,
          startsOn: { lte: dateOnly(data.today) } }, orderBy: { startsOn: "desc" } });
        const present = worker.attendance.filter(a => a.status === "PRESENT" && a.day <= data.today);
        let base = new Prisma.Decimal(0), complete = present.length > 0 || rates[0]?.basis === "DAILY" || rates[0]?.basis === "HOURLY";
        for (const a of present) {
          const rate = rates.find(r => r.startsOn <= dateOnly(a.day));
          if (!rate || rate.basis === "HOURLY" && a.hours === null || !["DAILY", "HOURLY"].includes(rate.basis)) { complete = false; break; }
          if (rate.basis === "DAILY") {
            base = base.plus(rate.amount.mul(paidDayFraction(a.hours, normalHours)));
          } else base = base.plus(rate.amount.mul(a.hours!));
        }
        if (complete) { live.gross = base.toFixed(2); live.basis = "RATE_BASE"; live.reason = "Base earnings only. Payable requires a reviewed pay rule."; }
        else live.reason = "Recorded attendance or per-day rates are unavailable.";
    }
  }
  const estimateBase = live ? live.gross : worker.earned;
  const estimate = estimateBase !== null && presentDayUnits.gt(0) ?
    new Prisma.Decimal(estimateBase).plus(new Prisma.Decimal(estimateBase).div(presentDayUnits).mul(expectedDaysLeft)).toFixed(2) : null;
  return { month, today: data.today, normalHours: data.contractor.normalHours, worker, queries, estimate, expectedDaysLeft,
    todayBasePay, live, runningShift,
    calculation: calculated && run && !run.staleAt ? { gross: calculated.gross.toFixed(2), net: calculated.net.toFixed(2),
      variables: calculated.breakdown, rule: run.rule.settings } : null,
    breakdown: !run && line && !worker.payrollStale ? { gross: line.gross.toFixed(2), net: line.net.toFixed(2), source: line.breakdown } : null };
}
export async function submitWorkerQuery(id: string, day: string, message: string, kind = "QUERY") {
  if (typeof message !== "string" || !message.trim() || message.length > 1000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dateOnly(day).getTime()))
    throw new Error("Enter a valid date and a message of up to 1,000 characters.");
  if (!["QUERY", "WAGE_DISPUTE"].includes(kind)) throw new Error("Invalid query type.");
  const worker = await db.worker.findFirst({ where: { id, companyId: workspace().companyId, contractorId: workspace().contractorId } });
  if (!worker) throw new Error("Worker not found.");
  return db.workerQuery.create({ data: {
    companyId: workspace().companyId, workerId: id, queriedOn: dateOnly(day), message: message.trim(), kind,
  }, select: { id: true, status: true } });
}

export async function queryInbox() {
  const queries = await db.workerQuery.findMany({
    where: { companyId: workspace().companyId, worker: { contractorId: workspace().contractorId } },
    orderBy: { createdAt: "desc" },
    select: { id: true, workerId: true, createdAt: true, message: true, kind: true, status: true, queriedOn: true, response: true, resolutionType: true, correctionRunId: true, worker: { select: { name: true, workerCode: true } } },
  });
  return Promise.all(queries.map(async q => {
    const run = q.kind === "WAGE_DISPUTE" && q.status !== "RESOLVED" ? await db.calculatedRun.findFirst({
      where: { companyId: workspace().companyId, contractorId: workspace().contractorId, staleAt: null,
        periodStart: new Date(Date.UTC(q.queriedOn.getUTCFullYear(), q.queriedOn.getUTCMonth(), 1)),
        createdAt: { gte: q.createdAt }, lines: { some: { workerId: q.workerId } } }, orderBy: { createdAt: "desc" }, select: { id: true } }) : null;
    const verified = run && await correctedRun(q.workerId, q.queriedOn, q.createdAt, run.id);
    return { ...q, eligibleRunId: verified ? run!.id : null };
  }));
}

async function correctedRun(workerId: string, queriedOn: Date, createdAt: Date, id: string, client: Prisma.TransactionClient = db) {
  const { companyId, contractorId } = workspace();
  const periodStart = new Date(Date.UTC(queriedOn.getUTCFullYear(), queriedOn.getUTCMonth(), 1));
  const latest = await client.calculatedRun.findFirst({ where: { companyId, contractorId, periodStart },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { lines: { where: { workerId } } } });
  if (!latest || latest.id !== id || latest.staleAt || latest.createdAt < createdAt || !latest.lines[0]) return false;
  const prior = await client.calculatedRun.findFirst({ where: { companyId, contractorId, periodStart,
    createdAt: { lt: createdAt }, lines: { some: { workerId } } }, orderBy: { createdAt: "desc" }, include: { lines: { where: { workerId } } } });
  return !!prior?.lines[0] && (!latest.lines[0].gross.eq(prior.lines[0].gross) || !latest.lines[0].net.eq(prior.lines[0].net));
}

export async function resolveQuery(id: string, response: string, status = "RESOLVED", resolutionType?: string, correctionRunId?: string) {
  if (typeof response !== "string" || !response.trim() || response.length > 1000) throw new Error("Enter a response.");
  if (!["IN_REVIEW", "RESOLVED"].includes(status)) throw new Error("Invalid status.");
  const query = await db.workerQuery.findFirst({ where: { id, companyId: workspace().companyId, worker: { contractorId: workspace().contractorId } } });
  if (!query) throw new Error("Query not found.");
  return db.$transaction(async tx => {
    if (status === "RESOLVED" && query.kind === "WAGE_DISPUTE") {
      if (!["EXPLAINED", "NO_CHANGE", "CORRECTED"].includes(resolutionType ?? "")) throw new Error("Choose a dispute resolution outcome.");
      if (resolutionType === "CORRECTED") {
        const run = correctionRunId && await correctedRun(query.workerId, query.queriedOn, query.createdAt, correctionRunId, tx);
        if (!run) throw new Error("Choose a current approved payroll run created after this dispute for the affected month.");
      }
    }
    const changed = await tx.workerQuery.updateMany({ where: { id, status: { in: ["OPEN", "IN_REVIEW"] } },
      data: { response: response.trim(), status, resolvedAt: status === "RESOLVED" ? new Date() : null,
        resolutionType: status === "RESOLVED" && query.kind === "WAGE_DISPUTE" ? resolutionType : null,
        correctionRunId: status === "RESOLVED" && resolutionType === "CORRECTED" ? correctionRunId : null } });
    if (!changed.count) throw new Error("Query is already resolved.");
    if (status === "RESOLVED") await queueQueryNotice(tx, query.workerId, id);
    await tx.auditEvent.create({ data: { companyId: workspace().companyId, actorId: workspace().actorId ?? "system", entity: "WorkerQuery",
      entityId: id, action: status, reason: response.trim() } });
    return { id, status };
  });
}

export async function reopenQuery(id: string, workerId: string, message: string) {
  if (typeof message !== "string" || !message.trim() || message.length > 1000) throw new Error("Enter a reason to reopen the query.");
  const { companyId, contractorId } = workspace();
  return db.$transaction(async tx => {
    const query = await tx.workerQuery.findFirst({ where: { id, companyId, workerId, worker: { contractorId }, status: "RESOLVED" } });
    if (!query) throw new Error("Resolved query not found.");
    await tx.workerQuery.update({ where: { id }, data: { status: "OPEN", response: null, resolvedAt: null,
      resolutionType: null, correctionRunId: null, reopenedAt: new Date() } });
    await tx.auditEvent.create({ data: { companyId, actorId: workspace().actorId ?? "system", entity: "WorkerQuery", entityId: id,
      action: "REOPEN", before: { response: query.response, resolutionType: query.resolutionType, correctionRunId: query.correctionRunId }, reason: message.trim() } });
    return { id, status: "OPEN" };
  });
}
