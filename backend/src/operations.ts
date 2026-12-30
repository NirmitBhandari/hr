import { Prisma } from "@prisma/client";
import { randomInt } from "node:crypto";
import { db, dashboard, monthBounds, audit } from "./dashboard.js";
import { workspace } from "./workspace.js";
import { dateOnly, indiaToday } from "./demo.js";
import { hashPassword } from "./auth.js";
import ExcelJS from "exceljs";
import { columnName } from "./archive-view.js";
import { assertCapacity } from "./subscriptions.js";
import { markPayrollForReview } from "./payroll-review.js";
import { advanceEvidence } from "./advance-evidence.js";
import { previousEmploymentDate } from "../../shared/employment-period.js";
import { mergeWorkerPrivateDetails } from "./worker-private-data.js";

const D = Prisma.Decimal;
function money(value: unknown) {
  const s = String(value ?? "");
  if (!/^\d{1,15}(\.\d{1,2})?$/.test(s) || !new D(s).gt(0)) throw new Error("Enter a positive amount.");
  return new D(s);
}
function positiveRate(value: unknown) {
  const s = String(value ?? "");
  if (!/^\d{1,14}(?:\.\d{1,16})?$/.test(s) || !new D(s).gt(0)) throw new Error("Enter a positive wage or salary amount.");
  return new D(s);
}
function validDay(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(dateOnly(s).getTime()) ||
      dateOnly(s).toISOString().slice(0, 10) !== s) throw new Error("Enter a valid date.");
  return dateOnly(s);
}
function reason(s: unknown) {
  const text = String(s ?? "").trim();
  if (!text || text.length > 1000) throw new Error("Enter a reason up to 1,000 characters.");
  return text;
}
async function scopedWorker(id: string, tx: Prisma.TransactionClient = db) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Worker not found.");
  const { companyId, contractorId } = workspace();
  const w = await tx.worker.findFirst({ where: { id, companyId, contractorId } });
  if (!w) throw new Error("Worker not found.");
  return w;
}
export async function onboardWorker(input: Record<string, string>) {
  const { companyId, contractorId } = workspace();
  const name = String(input.name ?? "").trim(), code = String(input.code ?? "").trim().toUpperCase();
  const category = String(input.wageCategory ?? input.category ?? "").trim(), startsOn = validDay(input.startsOn);
  const employmentType = input.employmentType === "PERMANENT" ? "PERMANENT" : input.employmentType === "TEMPORARY" ? "TEMPORARY" : null;
  const temporaryType = input.temporaryType === "ONE_DAY" || input.temporaryType === "REUSABLE" ? input.temporaryType : null;
  const employmentStatus = input.employmentStatus === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  const basis = employmentType === "PERMANENT" && input.rateBasis === "MONTHLY" ? "MONTHLY" : "DAILY";
  const rate = employmentType === "TEMPORARY" && (!String(input.rate ?? "").trim() || Number(input.rate) === 0)
    ? new D(0) : positiveRate(input.rate);
  const clean = (value: unknown, max: number) => { const s = String(value ?? "").trim(); if (s.length > max) throw new Error("A worker detail is too long."); return s || null; };
  if (!name || name.length > 150 || !/^[A-Z0-9][A-Z0-9-]{0,49}$/.test(code) || !employmentType ||
      (employmentType === "TEMPORARY" && !temporaryType) || (employmentType === "PERMANENT" && !category))
    throw new Error("Enter a valid worker code, name, worker type and required wage details.");
  const login = input.createLogin === "on", pin = login ? String(randomInt(100000000)).padStart(8, "0") : "";
  const hash = login ? await hashPassword(pin) : "";
  return db.$transaction(async tx => {
    await assertCapacity(tx, companyId, "workers", 1);
    const worksiteId = String(input.worksiteId ?? "").trim() || null;
    if (worksiteId && !await tx.worksite.findFirst({ where: { id: worksiteId, companyId } })) throw new Error("Choose a unit belonging to this company.");
    const privateData = mergeWorkerPrivateDetails(null, null, input);
    const identities = await tx.worker.findMany({ where: { companyId }, select: { piiFingerprints: true } });
    const providedIdentityFields = ["aadhaar", "uan", "esiNumber"].filter(field => String(input[field] ?? "").trim());
    if (providedIdentityFields.some(field => identities.some(row =>
      (row.piiFingerprints as Record<string, string> | null)?.[field] ===
      (privateData.fingerprints as Record<string, string> | null)?.[field])))
      throw new Error("An Aadhaar, UAN or ESI number is already registered in this company.");
    const worker = await tx.worker.create({ data: { companyId, contractorId, workerCode: code, name, category: category || null,
      joinedOn: startsOn,
      remarks: clean(input.remarks, 1000), employmentType, employmentStatus, temporaryType: employmentType === "TEMPORARY" ? temporaryType : null,
      entryDate: input.entryDate ? validDay(input.entryDate) : dateOnly(indiaToday()), worksiteId,
      piiCiphertext: privateData.ciphertext, piiFingerprints: privateData.fingerprints ?? undefined,
      piiMasked: privateData.masked ?? undefined,
      fatherName: clean(input.fatherName, 150), gender: clean(input.gender, 30), mobile: clean(input.mobile, 30),
      department: clean(input.department, 120), designation: clean(input.designation, 120), wageCategory: category || null } });
    await tx.workerRate.create({ data: { companyId, workerId: worker.id, amount: rate, basis, startsOn,
      reason: employmentType === "PERMANENT" ? "Initial permanent salary or wage" : "Initial temporary daily wage" } });
    await tx.workerEmploymentPeriod.create({ data: { companyId, workerId: worker.id, type: employmentType, workerCode: code,
      startsOn, rateBasis: basis, rateAmount: rate, wageCategory: category || null, department: worker.department,
      designation: worker.designation, endsOn: temporaryType === "ONE_DAY" ? startsOn : null,
      reason: "Worker registered", actorId: workspace().actorId ?? "system" } });
    await markPayrollForReview(tx, input.startsOn, "Worker added", true);
    let username = code.toLowerCase();
    if (login && await tx.authAccount.findUnique({ where: { companyId_username: { companyId, username } } }))
      username = "w-" + worker.id.replace(/-/g, "");
    if (login) await tx.authAccount.create({ data: { companyId, workerId: worker.id, username,
      role: "WORKER", password: hash, mustChange: true } });
    await audit(tx, "Worker", worker.id, "CREATE", null, { code, name, category, employmentType, temporaryType, basis,
      startsOn: input.startsOn, loginCreated: login }, "Worker onboarded");
    return { id: worker.id, username: login ? username : null, temporaryPin: login ? pin : null };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function assignImportedWorkerTypes(input: { workerIds?: unknown; employmentType?: unknown; temporaryType?: unknown }) {
  const { companyId, contractorId } = workspace();
  const ids = Array.isArray(input.workerIds) ? [...new Set(input.workerIds.filter((id): id is string => typeof id === "string"))] : [];
  const employmentType = input.employmentType === "PERMANENT" ? "PERMANENT" : input.employmentType === "TEMPORARY" ? "TEMPORARY" : null;
  const temporaryType = input.temporaryType === "ONE_DAY" || input.temporaryType === "REUSABLE" ? input.temporaryType : null;
  if (!ids.length || ids.length > 500 || ids.some(id => !/^[a-f0-9-]{36}$/i.test(id)) || !employmentType ||
      (employmentType === "TEMPORARY" && !temporaryType)) throw new Error("Choose one or more workers and a valid employment type.");
  return db.$transaction(async tx => {
    const workers = await tx.worker.findMany({ where: { companyId, contractorId, id: { in: ids } } });
    if (workers.length !== ids.length) throw new Error("Some selected workers are no longer in this workspace. Refresh the roster.");
    if (workers.some(worker => worker.employmentType !== "UNSPECIFIED"))
      throw new Error("Only workers marked Not set can be classified here. Refresh the roster and review the selection.");
    for (const worker of workers) {
      const updated = await tx.worker.update({ where: { id: worker.id }, data: {
        employmentType, temporaryType: employmentType === "TEMPORARY" ? temporaryType : null,
      } });
      await audit(tx, "Worker", worker.id, "CLASSIFY_EMPLOYMENT_TYPE",
        { employmentType: worker.employmentType, temporaryType: worker.temporaryType },
        { employmentType: updated.employmentType, temporaryType: updated.temporaryType }, "Classified imported worker employment type");
    }
    return { updated: workers.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
}
export async function convertWorkerToPermanent(input: Record<string, string>) {
  const { companyId, contractorId, actorId } = workspace(), note = reason(input.reason ?? "Converted temporary worker to permanent employment.");
  const effective = validDay(input.effectiveDate), code = String(input.newCode ?? "").trim().toUpperCase();
  const category = String(input.wageCategory ?? "").trim(), amount = positiveRate(input.monthlySalary);
  const department = String(input.department ?? "").trim(), designation = String(input.designation ?? "").trim();
  if (!/^[A-Z0-9][A-Z0-9-]{0,49}$/.test(code) || !category || category.length > 100 || department.length > 120 || designation.length > 120)
    throw new Error("Enter an employee code and wage category.");
  return db.$transaction(async tx => {
    const worker = await scopedWorker(input.workerId, tx);
    if (worker.employmentType !== "TEMPORARY" || worker.employmentStatus !== "ACTIVE" || worker.temporaryType !== "REUSABLE")
      throw new Error("Only an active reusable temporary worker can be converted.");
    if (worker.joinedOn && effective < worker.joinedOn) throw new Error("The permanent effective date cannot be before the original joining date.");
    const duplicateCode = await tx.worker.findFirst({ where: { companyId, contractorId, workerCode: code, id: { not: worker.id } } });
    if (duplicateCode) throw new Error("That employee code is already in use by this contractor.");
    const login = await tx.authAccount.findFirst({ where: { companyId, workerId: worker.id } });
    if (login) {
      const username = code.toLowerCase();
      const duplicateLogin = await tx.authAccount.findUnique({ where: { companyId_username: { companyId, username } } });
      if (duplicateLogin && duplicateLogin.id !== login.id) throw new Error("That employee code is already used by another portal login.");
    }
    const privateData = mergeWorkerPrivateDetails(worker.piiCiphertext, worker.piiFingerprints, input, worker.piiMasked);
    const duplicateIdentity = await tx.worker.findMany({ where: { companyId, id: { not: worker.id } }, select: { piiFingerprints: true } });
    const fingerprintKeys = ["aadhaar", "uan", "esiNumber"].filter(field => String(input[field] ?? "").trim());
    if (fingerprintKeys.some(field => duplicateIdentity.some(row => (row.piiFingerprints as Record<string, string> | null)?.[field] ===
      (privateData.fingerprints as Record<string, string> | null)?.[field])))
      throw new Error("An Aadhaar, UAN or ESI number is already registered in this company.");
    const periods = await tx.workerEmploymentPeriod.findMany({ where: { companyId, workerId: worker.id }, orderBy: { startsOn: "desc" } });
    const current = periods.find(p => p.endsOn === null);
    if (!current || current.type !== "TEMPORARY") throw new Error("The worker has no active temporary employment record.");
    if (await tx.workerRate.findFirst({ where: { companyId, workerId: worker.id, startsOn: { gt: effective } } }))
      throw new Error("A later dated wage already exists. Review the rate history before converting.");
    const sameDateRate = await tx.workerRate.findFirst({ where: { companyId, workerId: worker.id, startsOn: effective } });
    if (effective > current.startsOn && sameDateRate) throw new Error("A wage rate already starts on the effective date.");
    const before = { workerCode: worker.workerCode, employmentType: worker.employmentType, category: worker.category,
      department: worker.department, designation: worker.designation, period: current };
    if (effective.getTime() === current.startsOn.getTime()) {
      await tx.workerEmploymentPeriod.update({ where: { id: current.id }, data: { type: "PERMANENT", workerCode: code,
        rateBasis: "MONTHLY", rateAmount: amount, wageCategory: category, department: department || null,
        designation: designation || null, reason: note, actorId: actorId ?? "system" } });
      if (sameDateRate) await tx.workerRate.update({ where: { id: sameDateRate.id }, data: { amount, basis: "MONTHLY", reason: note } });
      else await tx.workerRate.create({ data: { companyId, workerId: worker.id, startsOn: effective, amount, basis: "MONTHLY", reason: note } });
    } else {
      await tx.workerEmploymentPeriod.update({ where: { id: current.id }, data: { endsOn: dateOnly(previousEmploymentDate(effective)) } });
      await tx.workerEmploymentPeriod.create({ data: { companyId, workerId: worker.id, type: "PERMANENT", workerCode: code,
        startsOn: effective, rateBasis: "MONTHLY", rateAmount: amount, wageCategory: category,
        department: department || null, designation: designation || null, reason: note, actorId: actorId ?? "system" } });
      await tx.workerRate.create({ data: { companyId, workerId: worker.id, startsOn: effective, amount, basis: "MONTHLY", reason: note } });
    }
    const updated = await tx.worker.update({ where: { id: worker.id }, data: { workerCode: code, employmentType: "PERMANENT",
      temporaryType: null, category, wageCategory: category, department: department || null, designation: designation || null,
      piiCiphertext: privateData.ciphertext, piiFingerprints: privateData.fingerprints ?? undefined,
      piiMasked: privateData.masked ?? undefined } });
    if (login && login.username !== code.toLowerCase())
      await tx.authAccount.update({ where: { id: login.id }, data: { username: code.toLowerCase() } });
    await markPayrollForReview(tx, input.effectiveDate, "Worker converted from temporary to permanent", true);
    await audit(tx, "Worker", worker.id, "CONVERT_TO_PERMANENT", before,
      { workerCode: updated.workerCode, employmentType: updated.employmentType, effectiveDate: input.effectiveDate,
        monthlySalary: amount.toFixed(2), wageCategory: category, department, designation }, note);
    return { id: worker.id, code, effectiveDate: input.effectiveDate, payrollNeedsReviewedMonthlyRule: true };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
}
export async function workerEmploymentHistory(workerId: string) {
  const worker = await scopedWorker(workerId);
  const periods = await db.workerEmploymentPeriod.findMany({ where: { companyId: workspace().companyId, workerId: worker.id }, orderBy: { startsOn: "desc" } });
  return periods.map(p => ({ type: p.type, code: p.workerCode, startsOn: p.startsOn.toISOString().slice(0, 10),
    endsOn: p.endsOn?.toISOString().slice(0, 10) ?? null, rateBasis: p.rateBasis, rateAmount: p.rateAmount.toFixed(2),
    wageCategory: p.wageCategory, department: p.department, designation: p.designation, reason: p.reason }));
}
export async function advanceList() {
  const { companyId, contractorId } = workspace();
  const list = await db.advance.findMany({ where: { companyId, worker: { contractorId } }, include: {
    worker: { select: { id: true, name: true, workerCode: true } }, settlements: true, recoveries: true,
  }, orderBy: { advancedOn: "desc" } });
  return list.map(a => ({ id: a.id, worker: a.worker, day: a.advancedOn.toISOString().slice(0, 10), amount: a.amount.toFixed(2),
    reason: a.reason, remaining: a.amount.minus(a.settlements.reduce((n, s) => n.plus(s.amount), new D(0)))
      .minus(a.recoveries.reduce((n, s) => n.plus(s.amount), new D(0))).toFixed(2),
    settlements: a.settlements.map(s => ({ id: s.id, month: s.periodStart.toISOString().slice(0, 7),
      amount: s.amount.toFixed(2), mode: s.mode, reason: s.reason })) }));
}
export async function recordAdvance(input: Record<string, string>) {
  const { companyId } = workspace(), amount = money(input.amount), day = validDay(input.day), note = reason(input.reason);
  const worker = await scopedWorker(input.workerId);
  return db.$transaction(async tx => {
    const a = await tx.advance.create({ data: { companyId, workerId: worker.id, amount, advancedOn: day, reason: note } });
    await audit(tx, "Advance", a.id, "CREATE", null, a, note); return { id: a.id };
  });
}
export async function addDailyRate(input: Record<string, string>) {
  const { companyId } = workspace(), amount = positiveRate(input.amount), startsOn = validDay(input.startsOn), note = reason(input.reason);
  const worker = await scopedWorker(input.workerId);
  return db.$transaction(async tx => {
    const existing = await tx.workerRate.findFirst({ where: { companyId, workerId: worker.id, startsOn } });
    if (existing) throw new Error("A rate already starts on that date. Choose a new effective date.");
    const rate = await tx.workerRate.create({ data: { companyId, workerId: worker.id, amount, startsOn, basis: "DAILY", reason: note } });
    await markPayrollForReview(tx, input.startsOn, "Per-day rate changed", true);
    await audit(tx, "WorkerRate", rate.id, "CREATE", null, rate, note);
    return { id: rate.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function reverseAdvanceSettlement(id: string, why: unknown) {
  const { companyId, contractorId } = workspace(), note = reason(why);
  return db.$transaction(async tx => {
    const settlement = await tx.advanceSettlement.findFirst({ where: { id, companyId, advance: { worker: { contractorId } } } });
    if (!settlement) throw new Error("Advance allocation not found.");
    await audit(tx, "AdvanceSettlement", id, "REVERSE", settlement, null, note);
    await tx.advanceSettlement.delete({ where: { id } });
    return { id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function settleAdvance(input: Record<string, string>) {
  const { companyId, contractorId, actorId } = workspace();
  const amount = money(input.amount), note = reason(input.reason), { start } = monthBounds(input.month);
  if (!["PAYROLL_INCLUDED", "PAYMENT_CREDIT"].includes(input.mode)) throw new Error("Choose how the advance was accounted for.");
  return db.$transaction(async tx => {
    const a = await tx.advance.findFirst({ where: { id: input.advanceId, companyId, worker: { contractorId } },
      include: { settlements: true, recoveries: true } });
    if (!a) throw new Error("Advance not found.");
    const used = [...a.settlements, ...a.recoveries].reduce((n, s) => n.plus(s.amount), new D(0));
    if (used.plus(amount).gt(a.amount)) throw new Error("Settlement exceeds the remaining advance.");
    const evidence = await advanceEvidence(a.workerId, input.month, tx);
    if (!evidence.available) throw new Error("Approve this month’s payroll before allocating an advance.");
    const totalDeduction = evidence.columns.reduce((n, c) => n.plus(c.amount), new D(0));
    const unallocatedDeduction = totalDeduction.minus(evidence.allocated);
    if (input.reviewed !== "on") throw new Error("Confirm the advance treatment after reviewing payroll.");
    if (input.mode === "PAYROLL_INCLUDED") {
      const column = evidence.columns.find(c => c.column === input.evidenceColumn);
      const previous = await tx.advanceSettlement.findMany({ where: { companyId, periodStart: start, mode: "PAYROLL_INCLUDED",
        advance: { workerId: a.workerId } }, select: { amount: true, evidenceColumn: true } });
      if (!column || amount.gt(column.amount) || amount.gt(unallocatedDeduction))
        throw new Error("Choose a recorded advance deduction with enough unallocated value.");
      const usedColumn = previous.filter(s => !s.evidenceColumn || s.evidenceColumn === column.column).reduce((n, s) => n.plus(s.amount), new D(0));
      if (usedColumn.plus(amount).gt(column.amount)) throw new Error("This deduction column has already been allocated.");
      if (previous.length && previous.reduce((n, s) => n.plus(s.amount), new D(0)).plus(amount).gt(totalDeduction))
        throw new Error("The payroll deduction has already been allocated.");
    } else if (unallocatedDeduction.gt(0)) {
      throw new Error("Payroll still contains unallocated advance deductions. Allocate those first to avoid double counting.");
    }
    const s = await tx.advanceSettlement.create({ data: { companyId, advanceId: a.id, periodStart: start,
      amount, mode: input.mode, evidenceColumn: input.mode === "PAYROLL_INCLUDED" ? input.evidenceColumn : null, reason: note, actorId: actorId ?? "system" } });
    await audit(tx, "AdvanceSettlement", s.id, "CREATE", null, s, note); return { id: s.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

type ImportChange = { workerId: string; day: string; before: { status: string; hours: string | null } | null;
  after: { status: string; hours: string } };
export async function importHistory() {
  const { companyId, contractorId } = workspace();
  const archives = await db.workbookArchive.findMany({ where: { companyId, contractorId }, select: { id: true, name: true, month: true, importedAt: true },
    orderBy: { importedAt: "desc" } });
  const histories = await db.importHistory.findMany({ where: { companyId, archiveId: { in: archives.map(a => a.id) } }, orderBy: { createdAt: "desc" } });
  return archives.map(a => {
    const h = histories.find(x => x.archiveId === a.id);
    return { ...a, historyId: h?.id ?? null, changes: h ? (h.changes as unknown as ImportChange[]).length : null,
      restoredAt: h?.restoredAt ?? null };
  });
}
export async function restoreImport(id: string, why: unknown) {
  const { companyId, contractorId, actorId } = workspace(), note = reason(why);
  return db.$transaction(async tx => {
    const h = await tx.importHistory.findFirst({ where: { id, companyId } });
    if (!h || h.restoredAt) throw new Error("Import history is unavailable or already restored.");
    if (!await tx.workbookArchive.findFirst({ where: { id: h.archiveId, companyId, contractorId } })) throw new Error("Import history is unavailable.");
    const changes = h.changes as unknown as ImportChange[];
    for (const c of changes) {
      await scopedWorker(c.workerId, tx);
      const current = await tx.attendance.findUnique({ where: { companyId_workerId_day: { companyId, workerId: c.workerId, day: validDay(c.day) } } });
      if (!current || current.status !== c.after.status || !new D(current.hours ?? 0).eq(c.after.hours))
        throw new Error("Attendance changed after import. Correct those days manually.");
    }
    for (const c of changes) {
      const key = { companyId_workerId_day: { companyId, workerId: c.workerId, day: validDay(c.day) } };
      if (!c.before) await tx.attendance.delete({ where: key });
      else await tx.attendance.update({ where: key, data: { status: c.before.status as Prisma.AttendanceUpdateInput["status"],
        hours: c.before.hours === null ? null : new D(c.before.hours) } });
      await markPayrollForReview(tx, c.day, "Imported attendance restored");
    }
    await tx.importHistory.update({ where: { id }, data: { restoredAt: new Date(), restoredBy: actorId ?? "system" } });
    await audit(tx, "ImportHistory", id, "RESTORE_ATTENDANCE", { changes }, null, note);
    return { restored: changes.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
}

export async function monthlyReport(month: string) {
  const data = await dashboard(month), book = new ExcelJS.Workbook();
  const payroll = book.addWorksheet("Payroll"), attendance = book.addWorksheet("Attendance"), payments = book.addWorksheet("Payments");
  const advances = book.addWorksheet("Advances");
  payroll.addRow(["Worker ID", "Worker", "Hours", "Gross", "Deductions", "Payable", "Paid", "Balance", "Source"]);
  attendance.addRow(["Worker ID", "Worker", ...data.chart.map(c => String(c.day)), "Hours"]);
  payments.addRow(["Worker ID", "Worker", "Date", "Method", "Amount"]);
  advances.addRow(["Worker ID", "Worker", "Advance date", "Issued", "Wage month", "Treatment", "Allocated", "Reason"]);
  for (const [i, w] of data.workers.entries()) {
    const r = i + 2;
    payroll.addRow([w.code, w.name, Number(w.hours), w.earned === null ? null : Number(w.earned),
      w.adjustments === null ? null : Number(w.adjustments), w.payable === null ? null : { formula: `D${r}-E${r}`, result: Number(w.payable) },
      Number(w.paid), w.due === null ? null : { formula: `F${r}-G${r}`, result: Number(w.due) }, w.paySource]);
    attendance.addRow([w.code, w.name, ...data.chart.map(c => {
      const a = w.attendance.find(x => Number(x.day.slice(-2)) === c.day);
      return a ? a.status === "PRESENT" ? Number(a.hours ?? 0) : a.status : null;
    }), { formula: `SUM(C${r}:${columnName(2 + data.chart.length)}${r})`, result: Number(w.hours) }]);
    for (const p of w.payments) payments.addRow([w.code, w.name, p.day, p.method, Number(p.amount)]);
  }
  const last = data.workers.length + 1;
  if (last > 1) {
    const total = payroll.addRow(["Total"]);
    for (const col of ["C", "D", "E", "F", "G", "H"]) {
      const n = col.charCodeAt(0) - 64;
      const vals = data.workers.map(w => [w.hours, w.earned, w.adjustments, w.payable, w.paid, w.due][n - 3]);
      total.getCell(n).value = vals.some(v => v === null) ? null :
        { formula: `SUM(${col}2:${col}${last})`, result: vals.reduce<number>((sum, v) => sum + Number(v), 0) };
    }
  }
  const { companyId, contractorId } = workspace();
  const advanceRows = await db.advance.findMany({ where: { companyId, worker: { contractorId } },
    include: { worker: true, settlements: true }, orderBy: { advancedOn: "desc" } });
  for (const a of advanceRows) {
    const day = a.advancedOn.toISOString().slice(0, 10);
    if (day.slice(0, 7) === month)
      advances.addRow([a.worker.workerCode, a.worker.name, day, Number(a.amount), null, "Issued", null, a.reason]);
    for (const s of a.settlements.filter(s => s.periodStart.toISOString().slice(0, 7) === month))
      advances.addRow([a.worker.workerCode, a.worker.name, day, null, month,
        s.mode === "PAYMENT_CREDIT" ? "Payment credit" : "Already in payroll", Number(s.amount), s.reason]);
  }
  const credits = await db.advanceSettlement.findMany({ where: { companyId, periodStart: monthBounds(month).start,
    advance: { worker: { contractorId } } }, include: { advance: { include: { worker: true } } } });
  for (const s of credits) payments.addRow([s.advance.worker.workerCode, s.advance.worker.name,
    s.periodStart.toISOString().slice(0, 10), s.mode === "PAYMENT_CREDIT" ? "Advance credit" : "Already in payroll", Number(s.amount)]);
  for (const sheet of book.worksheets) { sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns.forEach(c => { c.width = 18; }); }
  return book;
}
