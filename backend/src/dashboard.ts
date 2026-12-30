import { Prisma, PrismaClient } from "@prisma/client";
import { dateOnly, indiaToday } from "./demo.js";
import { workspace } from "./workspace.js";
import { queuePaymentNotice, queueAttendanceNotice } from "./notifications.js";
import { randomUUID } from "node:crypto";
import { assertCapacity } from "./subscriptions.js";
import { markPayrollForReview } from "./payroll-review.js";
import { shiftSeconds } from "./shift-time.js";
import { paidDayFraction } from "./attendance-proration.js";
import { isEmploymentDateWithin } from "../../shared/employment-period.js";

export const db = new PrismaClient();
const D = Prisma.Decimal;
function excelColumn(number: number) {
  let name = ""; while (number > 0) { number--; name = String.fromCharCode(65 + number % 26) + name; number = Math.floor(number / 26); } return name;
}

export function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month.");
  const start = dateOnly(month + "-01");
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  if (Number.isNaN(start.getTime())) throw new Error("Invalid month.");
  return { start, end };
}

export async function dashboard(month: string, workerId?: string) {
  const { companyId, contractorId } = workspace();
  const { start, end } = monthBounds(month);
  const contractor = await db.contractor.findUnique({ where: { id: contractorId } });
  if (!contractor) throw new Error("Run npm run workbook:import to load the workbook.");
  const units = await db.worksite.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const calculated = await db.calculatedRun.findFirst({ where: { companyId, contractorId, periodStart: start },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { lines: workerId ? { where: { workerId } } : true } });
  const calculatedByWorker = new Map(calculated?.lines.map(l => [l.workerId, l]) ?? []);
  const archivedColumnsByWorker = new Map<string, { column: string; label: string; value: string }[]>();
  if (calculated?.lines.some(line => {
    const details = line.breakdown as { sourceColumns?: { value?: string }[] };
    return !details.sourceColumns?.length || details.sourceColumns.some(item => !item.value?.trim());
  })) {
    const rule = await db.payRule.findFirst({ where: { id: calculated.ruleId, companyId, contractorId } });
    const settings = rule?.settings as { archiveId?: string; mapping?: { paySheet?: string; payFirstRow?: number } } | undefined;
    if (settings?.archiveId && settings.mapping?.paySheet && settings.mapping.payFirstRow) {
      const archive = await db.workbookArchive.findFirst({ where: { id: settings.archiveId, companyId, contractorId }, select: { sheets: true } });
      const sheets = archive?.sheets as { name: string; columnCount: number; rows: { row: number; cells: { column: number; text: string }[] }[] }[] | undefined;
      const paySheet = sheets?.find(sheet => sheet.name === settings.mapping!.paySheet);
      const headers = new Map(paySheet?.rows.find(row => row.row === settings.mapping!.payFirstRow! - 1)?.cells.map(cell => [cell.column, cell.text]) ?? []);
      if (paySheet) for (const line of calculated.lines) {
        const details = line.breakdown as { variables?: { sourceRow?: string } };
        const rowNo = Number(details.variables?.sourceRow);
        if (!Number.isInteger(rowNo)) continue;
        const cells = new Map(paySheet.rows.find(row => row.row === rowNo)?.cells.map(cell => [cell.column, cell.text]) ?? []);
        archivedColumnsByWorker.set(line.workerId, Array.from({ length: paySheet.columnCount }, (_, index) => ({
          column: excelColumn(index + 1), label: headers.get(index + 1) ?? "", value: cells.get(index + 1) ?? "",
        })).filter(item => item.label || item.value));
      }
    }
  }
  const credits = await db.advanceSettlement.findMany({ where: { companyId, periodStart: start, mode: "PAYMENT_CREDIT",
    advance: { worker: { contractorId, ...(workerId ? { id: workerId } : {}) } } }, include: { advance: true } });
  const workers = await db.worker.findMany({
    where: { companyId, contractorId, ...(workerId ? { id: workerId } : {}) },
    orderBy: { workerCode: "asc" },
    include: {
      rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } },
      employmentPeriods: { orderBy: { startsOn: "desc" } },
      worksite: { select: { name: true } },
      attendance: { where: { day: { gte: start, lt: end } }, orderBy: { day: "asc" } },
      payments: { where: { periodStart: start }, orderBy: { paidOn: "desc" } },
      workShifts: { where: { OR: [{ activeKey: { not: null } }, { day: { gte: start, lt: end } }] },
        select: { day: true, startedAt: true, endedAt: true, activeKey: true } },
      lines: { where: { payroll: { periodStart: start, contractorId } }, include: { payroll: true } },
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
      if (a.status === "PRESENT" && rate?.basis === "HOURLY") earned = earned.plus(h.mul(rate.amount));
      else if (a.status === "PRESENT" && rate?.basis === "DAILY") {
        earned = earned.plus(rate.amount.mul(paidDayFraction(a.hours, contractor.normalHours)));
      }
      const point = chart[Number(day.slice(8)) - 1];
      if (a.status === "PRESENT") point.present++;
      if (a.status === "ABSENT") point.absent++;
      point.hours += Number(h);
    }
    const advanceCredits = credits.filter(c => c.advance.workerId === w.id);
    const paid = w.payments.reduce((sum, p) => sum.plus(p.amount),
      advanceCredits.reduce((sum, c) => sum.plus(c.amount), new D(0)));
    const currentRate = w.rates[0];
    const snapshot = w.lines[0];
    const approved = calculatedByWorker.get(w.id);
    const stale = !!(calculated ? calculated.staleAt : snapshot?.payroll.staleAt);
    const known = !stale && (calculated ? !!approved : !!snapshot);
    const gross = calculated ? approved?.gross ?? earned : snapshot?.gross ?? earned;
    const net = calculated ? approved?.net ?? earned : snapshot?.net ?? earned;
    const columns = (snapshot?.breakdown as { columns?: Record<string, string | null> } | undefined)?.columns;
    const calculatedBreakdown = approved?.breakdown as { sourceColumns?: { column: string; label: string; value: string }[];
      earningsItems?: { label: string; amount: string }[]; employerContributions?: { label: string; amount: string; basis: string }[] } | undefined;
    const legacyLabels: Record<string, string> = { L: "Per Day", M: "Salary days", N: "OT (Hrs)", O: "Basic", P: "Others",
      Q: "Calcu. Salary", R: "Attend. Award", S: "OT (Amt)", T: "Total Payable", U: "PF", V: "ESI",
      W: "Net In Hand", X: "ADV & A.Chgrs", Y: "Net Payable" };
    const archivedColumns = archivedColumnsByWorker.get(w.id);
    const archivedByColumn = new Map(archivedColumns?.map(item => [item.column, item]) ?? []);
    const excelColumns = calculatedBreakdown?.sourceColumns?.length ? calculatedBreakdown.sourceColumns.map(item => {
      const archived = archivedByColumn.get(item.column);
      return { ...item, label: item.label || archived?.label || "", value: item.value.trim() ? item.value : archived?.value ?? "" };
    }) : archivedColumns ?? (columns ? Object.entries(columns).map(([column, value]) => ({ column,
        label: legacyLabels[column] ?? `Column ${column}`, value: value ?? "" })) : null);
    const components = (excelColumns ?? []).flatMap(item => {
      if (!/^C\d+$/.test(item.column) && !/\bpf\b|provident fund|\besi\b|\badv\b|advance|a\.chgrs/i.test(item.label)) return [];
      const value = item.value.replace(/[₹,\s]/g, "");
      return /^-?\d+(?:\.\d+)?$/.test(value) ? [{ label: item.label, amount: value }] : [];
    });
    const listed = components.reduce((sum, c) => sum.plus(c.amount), new D(0));
    const adjustment = gross.minus(net);
    if (adjustment.minus(listed).gt(0)) components.push({ label: "Difference not itemised in workbook", amount: adjustment.minus(listed).toFixed(2) });
    return {
      id: w.id, code: w.workerCode, name: w.name, category: w.category ?? "Unassigned",
      joinedOn: w.joinedOn?.toISOString().slice(0, 10) ?? null, entryDate: w.entryDate?.toISOString().slice(0, 10) ?? null,
      employmentType: w.employmentType, temporaryType: w.temporaryType, employmentStatus: w.employmentStatus,
      fatherName: w.fatherName, mobile: w.mobile, gender: w.gender, department: w.department,
      designation: w.designation, wageCategory: w.wageCategory, unit: w.worksite?.name ?? null,
      privateDetails: w.piiMasked,
      employmentPeriods: w.employmentPeriods.map(p => ({ type: p.type, code: p.workerCode,
        startsOn: p.startsOn.toISOString().slice(0, 10), endsOn: p.endsOn?.toISOString().slice(0, 10) ?? null,
        rateBasis: p.rateBasis, rateAmount: p.rateAmount.toFixed(2), wageCategory: p.wageCategory,
        department: p.department, designation: p.designation })),
      rateHistory: w.rates.map(r => ({ startsOn: r.startsOn.toISOString().slice(0, 10), amount: r.amount.toFixed(2),
        basis: r.basis, reason: r.reason })),
      rate: currentRate?.amount.toFixed(16) ?? null, basis: currentRate?.basis ?? null,
      hours: hours.toFixed(2), earned: known ? gross.toFixed(2) : null, paid: paid.toFixed(2),
      due: known ? net.minus(paid).toFixed(2) : null,
      payable: known ? net.toFixed(2) : null, adjustments: known ? adjustment.toFixed(2) : null,
      components: known ? components : [],
      earningsItems: known ? calculatedBreakdown?.earningsItems ?? [] : [],
      employerContributions: known ? calculatedBreakdown?.employerContributions ?? [] : [],
      excelColumns,
      payrollStale: stale, payrollReviewReason: stale ? calculated?.staleReason ?? snapshot?.payroll.staleReason : null,
      activeShift: w.workShifts.find(s => s.activeKey) ? { day: w.workShifts.find(s => s.activeKey)!.day.toISOString().slice(0, 10),
        startedAt: w.workShifts.find(s => s.activeKey)!.startedAt.toISOString() } : null,
      pendingShifts: w.workShifts.filter(s => s.endedAt && !w.attendance.some(a => a.day.getTime() === s.day.getTime())).map(s => ({
        day: s.day.toISOString().slice(0, 10), hours: (shiftSeconds(s.startedAt, s.endedAt!, s.day.toISOString().slice(0, 10)) / 3600).toFixed(2),
      })),
      paySource: stale ? "STALE_CALCULATION" : calculated ? approved ? "APPROVED_CALCULATION" : "UNAVAILABLE" :
        snapshot ? "EXCEL_SNAPSHOT" : known ? "HOURLY_ESTIMATE" : "UNAVAILABLE",
      advanceCredits: advanceCredits.map(c => ({ id: c.id, amount: c.amount.toFixed(2), day: c.advance.advancedOn.toISOString().slice(0, 10) })),
      attendance: w.attendance.map(a => ({
        day: a.day.toISOString().slice(0, 10), status: a.status, hours: a.hours?.toString() ?? null,
        overtimeHours: a.overtimeHours?.toString() ?? null, checkIn: a.checkIn, checkOut: a.checkOut, remarks: a.reason,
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
    month, today, contractor: { name: contractor.name, budget: contractor.monthlyBudget?.toFixed(2) ?? null,
      normalHours: contractor.normalHours, units },
    missingPayroll: rows.filter(w => w.earned === null).length,
    workers: rows, chart, totals: { earned: sum("earned"), paid: sum("paid"), due: sum("due"), hours: sum("hours") },
    todayPresent: rows.filter(w => w.attendance.some(a => a.day === today && a.status === "PRESENT")).length,
  };
}

export async function audit(tx: Prisma.TransactionClient, entity: string, entityId: string,
  action: string, before: unknown, after: unknown, reason: string) {
  const { companyId } = workspace();
  const json = (v: unknown) => v == null ? undefined : JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
  await tx.auditEvent.create({ data: {
    companyId, actorId: workspace().actorId ?? "system", entity, entityId, action,
    before: json(before), after: json(after), reason,
  } });
}

export async function addWorker(input: { name: string; code: string; category: string; rate: string; startsOn: string }) {
  const { companyId, contractorId } = workspace();
  if (!input.name?.trim() || !/^W-\d+$/.test(input.code) || !input.category?.trim() ||
      !/^\d{1,14}(?:\.\d{1,16})?$/.test(input.rate) || !new D(input.rate).gt(0) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn)) throw new Error("Enter a name, W-number, category, positive per-day rate and date.");
  const startsOn = dateOnly(input.startsOn);
  if (Number.isNaN(startsOn.getTime())) throw new Error("Invalid start date.");
  return db.$transaction(async tx => {
    await assertCapacity(tx, companyId, "workers", 1);
    const w = await tx.worker.create({ data: {
      companyId, contractorId, workerCode: input.code, name: input.name.trim(),
      category: input.category.trim(), joinedOn: startsOn,
    } });
    await tx.workerRate.create({ data: {
      companyId, workerId: w.id, amount: new D(input.rate), basis: "DAILY",
      startsOn, reason: "Initial local MVP rate",
    } });
    await markPayrollForReview(tx, input.startsOn, "Worker or rate added", true);
    await audit(tx, "Worker", w.id, "CREATE", null, w, "Worker added in local MVP");
    return w;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export type AttendanceEntry = { workerId: string; status: string; hours: number; overtimeHours?: number;
  checkIn?: string | null; checkOut?: string | null; remarks?: string | null; expected?: string };
export function attendanceVersion(status?: string, hours?: string | number | null, overtimeHours?: string | number | null,
  checkIn?: string | null, checkOut?: string | null, remarks?: string | null) {
  return JSON.stringify([status ?? "NOT_RECORDED", hours == null ? "" : Number(hours), Number(overtimeHours ?? 0),
    checkIn ?? "", checkOut ?? "", remarks ?? ""]);
}
export async function saveAttendance(day: string, entries: AttendanceEntry[]) {
  return db.$transaction(tx => writeAttendance(tx, day, entries),
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 30000, timeout: 300000 });
}
export async function writeAttendance(tx: Prisma.TransactionClient, day: string, entries: AttendanceEntry[]) {
  const { companyId, contractorId } = workspace();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dateOnly(day).getTime()) || !Array.isArray(entries) || entries.length > 500)
    throw new Error("Invalid attendance date or entries.");
  const allowed = ["PRESENT", "ABSENT", "WEEKLY_REST", "HOLIDAY", "LEAVE"] as const;
  const periodsByWorker = new Map<string, { startsOn: Date; endsOn: Date | null }[]>();
    for (const e of entries) {
      const overtimeHours = e.overtimeHours ?? 0;
      const time = (value: string | null | undefined) => value == null || value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
      if (!allowed.includes(e.status as typeof allowed[number]) || !Number.isFinite(e.hours) || e.hours < 0 || e.hours > 24 ||
          !Number.isFinite(overtimeHours) || overtimeHours < 0 || overtimeHours > 24 || !time(e.checkIn) || !time(e.checkOut) ||
          typeof (e.remarks ?? "") !== "string" || (e.remarks ?? "").length > 500)
        throw new Error("Enter valid attendance, working hours, overtime hours, times and a note under 500 characters.");
      const w = await tx.worker.findFirst({ where: { id: e.workerId, companyId, contractorId } });
      if (!w) throw new Error("Worker not found.");
      if (w.employmentStatus !== "ACTIVE") throw new Error("This worker is inactive and cannot receive attendance.");
      const dayDate = dateOnly(day);
      let periods = periodsByWorker.get(w.id);
      if (!periods) {
        periods = await tx.workerEmploymentPeriod.findMany({ where: { companyId, workerId: w.id }, select: { startsOn: true, endsOn: true } });
        periodsByWorker.set(w.id, periods);
      }
      if (periods.length && !periods.some(period => isEmploymentDateWithin(period, dayDate)))
        throw new Error("This worker is not employed on the selected date.");
      const key = { companyId_workerId_day: { companyId, workerId: w.id, day: dateOnly(day) } };
      const activeShift = await tx.workShift.findFirst({ where: { companyId, workerId: w.id, day: dateOnly(day), activeKey: { not: null } } });
      if (activeShift) throw new Error("Stop the active shift before recording attendance for this day.");
      const before = await tx.attendance.findUnique({ where: key });
      if (e.expected !== undefined && e.expected !== attendanceVersion(before?.status, before?.hours?.toString(),
        before?.overtimeHours?.toString(), before?.checkIn, before?.checkOut, before?.reason))
        throw new Error("Attendance changed on the server. Review the latest records before syncing.");
      const data = { status: e.status as typeof allowed[number], hours: new D(e.status === "PRESENT" ? e.hours : 0),
        overtimeHours: new D(e.status === "PRESENT" ? overtimeHours : 0), checkIn: e.status === "PRESENT" ? e.checkIn || null : null,
        checkOut: e.status === "PRESENT" ? e.checkOut || null : null, reason: e.remarks?.trim() || null };
      const after = await tx.attendance.upsert({
        where: key, create: { companyId, workerId: w.id, day: dateOnly(day), ...data }, update: data,
      });
      await audit(tx, "Attendance", after.id, before ? "UPDATE" : "CREATE", before, after, "Attendance edited in local MVP");
      if (!before || attendanceVersion(before.status, before.hours?.toString(), before.overtimeHours?.toString(), before.checkIn,
        before.checkOut, before.reason) !== attendanceVersion(data.status, data.hours.toString(), data.overtimeHours.toString(),
          data.checkIn, data.checkOut, data.reason)) {
        await markPayrollForReview(tx, day, "Attendance changed");
        await queueAttendanceNotice(tx, w.id, randomUUID(), day);
      }
    }
}

export async function recordPayment(input: { workerId: string; amount: string; day: string; month: string; method: string; duplicateReason?: string }) {
  const { companyId, contractorId } = workspace();
  const { start } = monthBounds(input.month);
  if (!/^\d+(\.\d{1,2})?$/.test(input.amount) || !new D(input.amount).gt(0) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.day) || Number.isNaN(dateOnly(input.day).getTime()))
    throw new Error("Enter a positive amount and valid date.");
  return db.$transaction(async tx => {
    const w = await tx.worker.findFirst({ where: { id: input.workerId, companyId, contractorId } });
    if (!w) throw new Error("Worker not found.");
    const duplicate = await tx.payment.findFirst({ where: { companyId, workerId: w.id, periodStart: start,
      paidOn: dateOnly(input.day), amount: new D(input.amount), method: input.method || "Recorded" } });
    if (duplicate && !input.duplicateReason?.trim()) throw new Error("A matching payment is already recorded. Enter a reason only if this is a separate payment.");
    const payment = await tx.payment.create({ data: {
      companyId, workerId: w.id, amount: new D(input.amount), paidOn: dateOnly(input.day),
      periodStart: start, method: input.method || "Recorded",
    } });
    await audit(tx, "Payment", payment.id, "CREATE", null, payment, duplicate ? input.duplicateReason!.trim().slice(0, 1000) : "Payment recorded");
    await queuePaymentNotice(tx, w.id, payment.id);
    return payment;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function updateBudget(amount: string) {
  const { contractorId } = workspace();
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new Error("Enter a valid budget.");
  return db.$transaction(async tx => {
    const before = await tx.contractor.findUniqueOrThrow({ where: { id: contractorId } });
    const after = await tx.contractor.update({ where: { id: contractorId }, data: { monthlyBudget: new D(amount) } });
    await audit(tx, "Contractor", after.id, "UPDATE", before, after, "Monthly budget edited in local MVP");
  });
}
