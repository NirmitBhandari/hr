import { Prisma, PrismaClient } from "@prisma/client";
import { dateOnly, indiaToday } from "./demo.js";
import { COMPANY_ID, CONTRACTOR_ID } from "./workspace.js";

export const db = new PrismaClient();
const companyId = COMPANY_ID;
const contractorId = CONTRACTOR_ID;
const D = Prisma.Decimal;

export function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month.");
  const start = dateOnly(month + "-01");
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  if (Number.isNaN(start.getTime())) throw new Error("Invalid month.");
  return { start, end };
}

export async function dashboard(month: string) {
  const { start, end } = monthBounds(month);
  const contractor = await db.contractor.findUnique({ where: { id: contractorId } });
  if (!contractor) throw new Error("Run npm run workbook:import to load the workbook.");
  const workers = await db.worker.findMany({
    where: { companyId, contractorId },
    orderBy: { workerCode: "asc" },
    include: {
      rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } },
      attendance: { where: { day: { gte: start, lt: end } }, orderBy: { day: "asc" } },
      payments: { where: { periodStart: start }, orderBy: { paidOn: "desc" } },
      lines: { where: { payroll: { periodStart: start, contractorId } } },
    },
  });
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  const chart = Array.from({ length: days }, (_, i) => ({
    day: i + 1, present: 0, absent: 0, hours: 0,
  }));
  const rows = workers.map(w => {
    let earned = new D(0);
    let hours = new D(0);
    for (const a of w.attendance) {
      const day = a.day.toISOString().slice(0, 10);
      const rate = w.rates.find(r => r.startsOn <= a.day);
      const h = a.hours ?? new D(0);
      hours = hours.plus(h);
      if (rate?.basis === "HOURLY" && a.status === "PRESENT") earned = earned.plus(h.mul(rate.amount));
      const point = chart[Number(day.slice(8)) - 1];
      if (a.status === "PRESENT") point.present++;
      if (a.status === "ABSENT") point.absent++;
      point.hours += Number(h);
    }
    const paid = w.payments.reduce((sum, p) => sum.plus(p.amount), new D(0));
    const currentRate = w.rates[0];
    const snapshot = w.lines[0];
    const known = !!snapshot || currentRate?.basis === "HOURLY";
    const gross = snapshot?.gross ?? earned;
    const net = snapshot?.net ?? earned;
    return {
      id: w.id, code: w.workerCode, name: w.name, category: w.category ?? "Unassigned",
      rate: currentRate?.amount.toFixed(2) ?? null, basis: currentRate?.basis ?? null,
      hours: hours.toFixed(2), earned: known ? gross.toFixed(2) : null, paid: paid.toFixed(2),
      due: known ? net.minus(paid).toFixed(2) : null,
      paySource: snapshot ? "EXCEL_SNAPSHOT" : known ? "HOURLY_ESTIMATE" : "UNAVAILABLE",
      attendance: w.attendance.map(a => ({
        day: a.day.toISOString().slice(0, 10), status: a.status, hours: a.hours?.toString() ?? null,
      })),
      payments: w.payments.map(p => ({
        id: p.id, day: p.paidOn.toISOString().slice(0, 10), amount: p.amount.toFixed(2), method: p.method,
      })),
    };
  });
  const sum = (key: "earned" | "paid" | "due" | "hours") =>
    rows.reduce((v, w) => v.plus(w[key] ?? 0), new D(0)).toFixed(2);
  const today = indiaToday();
  return {
    month, today, contractor: { name: contractor.name, budget: contractor.monthlyBudget?.toFixed(2) ?? null, normalHours: contractor.normalHours },
    missingPayroll: rows.filter(w => w.earned === null).length,
    workers: rows, chart, totals: { earned: sum("earned"), paid: sum("paid"), due: sum("due"), hours: sum("hours") },
    todayPresent: rows.filter(w => w.attendance.some(a => a.day === today && a.status === "PRESENT")).length,
  };
}

export async function audit(tx: Prisma.TransactionClient, entity: string, entityId: string,
  action: string, before: unknown, after: unknown, reason: string) {
  const json = (v: unknown) => v == null ? undefined : JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
  await tx.auditEvent.create({ data: {
    companyId, actorId: "local-mvp", entity, entityId, action,
    before: json(before), after: json(after), reason,
  } });
}

export async function addWorker(input: { name: string; code: string; category: string; rate: string; startsOn: string }) {
  if (!input.name?.trim() || !/^W-\d+$/.test(input.code) || !input.category?.trim() ||
      !/^\d+(\.\d{1,2})?$/.test(input.rate) || !new D(input.rate).gt(0) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn)) throw new Error("Enter a name, W-number, category, positive hourly rate and date.");
  const startsOn = dateOnly(input.startsOn);
  if (Number.isNaN(startsOn.getTime())) throw new Error("Invalid start date.");
  return db.$transaction(async tx => {
    const w = await tx.worker.create({ data: {
      companyId, contractorId, workerCode: input.code, name: input.name.trim(),
      category: input.category.trim(), joinedOn: startsOn,
    } });
    await tx.workerRate.create({ data: {
      companyId, workerId: w.id, amount: new D(input.rate), basis: "HOURLY",
      startsOn, reason: "Initial local MVP rate",
    } });
    await audit(tx, "Worker", w.id, "CREATE", null, w, "Worker added in local MVP");
    return w;
  });
}

export async function saveAttendance(day: string, entries: { workerId: string; status: string; hours: number }[]) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dateOnly(day).getTime()) || !Array.isArray(entries) || entries.length > 500)
    throw new Error("Invalid attendance date or entries.");
  const allowed = ["PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"] as const;
  return db.$transaction(async tx => {
    for (const e of entries) {
      if (!allowed.includes(e.status as typeof allowed[number]) || !Number.isFinite(e.hours) || e.hours < 0 || e.hours > 24)
        throw new Error("Invalid attendance status or hours.");
      const w = await tx.worker.findFirst({ where: { id: e.workerId, companyId, contractorId } });
      if (!w) throw new Error("Worker not found.");
      const key = { companyId_workerId_day: { companyId, workerId: w.id, day: dateOnly(day) } };
      const before = await tx.attendance.findUnique({ where: key });
      const data = { status: e.status as typeof allowed[number], hours: new D(e.status === "PRESENT" ? e.hours : 0) };
      const after = await tx.attendance.upsert({
        where: key, create: { companyId, workerId: w.id, day: dateOnly(day), ...data }, update: data,
      });
      await audit(tx, "Attendance", after.id, before ? "UPDATE" : "CREATE", before, after, "Attendance edited in local MVP");
    }
  });
}

export async function recordPayment(input: { workerId: string; amount: string; day: string; month: string; method: string }) {
  const { start } = monthBounds(input.month);
  if (!/^\d+(\.\d{1,2})?$/.test(input.amount) || !new D(input.amount).gt(0) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.day) || Number.isNaN(dateOnly(input.day).getTime()))
    throw new Error("Enter a positive amount and valid date.");
  return db.$transaction(async tx => {
    const w = await tx.worker.findFirst({ where: { id: input.workerId, companyId, contractorId } });
    if (!w) throw new Error("Worker not found.");
    const payment = await tx.payment.create({ data: {
      companyId, workerId: w.id, amount: new D(input.amount), paidOn: dateOnly(input.day),
      periodStart: start, method: input.method || "Recorded",
    } });
    await audit(tx, "Payment", payment.id, "CREATE", null, payment, "Payment recorded in local MVP");
    return payment;
  });
}

export async function updateBudget(amount: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new Error("Enter a valid budget.");
  return db.$transaction(async tx => {
    const before = await tx.contractor.findUniqueOrThrow({ where: { id: contractorId } });
    const after = await tx.contractor.update({ where: { id: contractorId }, data: { monthlyBudget: new D(amount) } });
    await audit(tx, "Contractor", after.id, "UPDATE", before, after, "Monthly budget edited in local MVP");
  });
}
