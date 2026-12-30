import { workspace } from "./workspace.js";
import { Prisma } from "@prisma/client";
import { db, monthBounds } from "./dashboard.js";
import { dateOnly } from "./demo.js";
import { evaluatePayFormula } from "./pay-formula.js";
import { createHash } from "node:crypto";
import { excelPayroll } from "./excel-payroll.js";
import { templatePayroll, type ExcelMapping } from "./company-excel-setup.js";
import { markPayrollForReview } from "./payroll-review.js";
import { validateAdvanceAllocations } from "./advance-evidence.js";
import { validateComponents, applyComponents, validateOvertime } from "./pay-components.js";
import { requireWageReview } from "./wage-review.js";
import { paidDayFraction } from "./attendance-proration.js";
import { calculatePayExtras, validateContributions } from "./pay-contributions.js";

const example = { HOURS: "80", RATE: "100", DAYS: "10", NORMAL_HOURS: "8", BASE: "1000" };
type Scope = { companyId: string; contractorId: string };
const localScope = (): Scope => ({ companyId: workspace().companyId, contractorId: workspace().contractorId });
export function testRule(grossFormula: string, netFormula: string, components?: unknown, overtime?: unknown, allowances?: unknown, contributions?: unknown) {
  const ot = validateOvertime(overtime);
  const otHours = ot ? Prisma.Decimal.max(new Prisma.Decimal(8).minus(ot.threshold), 0).mul(10) : null;
  const vars = ot ? { ...example, OT_HOURS: otHours!.toString(), OT_BASE: otHours!.mul(100).toString(), OT_MULTIPLIER: ot.multiplier } : example;
  const extras = calculatePayExtras({ allowances, contributions }, example.BASE, evaluatePayFormula(grossFormula, vars), "W-1");
  const gross = extras.gross;
  const deductions = applyComponents(components, gross, example.BASE).reduce((n, c) => n.plus(c.value), new Prisma.Decimal(0));
  const contributionsTotal = extras.deductions.reduce((n, c) => n.plus(c.value), new Prisma.Decimal(0));
  const net = new Prisma.Decimal(evaluatePayFormula(netFormula, { ...vars, GROSS: gross })).minus(deductions).minus(contributionsTotal).toFixed(2);
  return { gross, net, sample: example, earningsItems: extras.earningsItems, employerContributions: extras.employerContributions,
    employeeContributions: extras.deductions };
}
export async function listRules() {
  return db.payRule.findMany({ where: { companyId: workspace().companyId, contractorId: workspace().contractorId, OR: [
    { name: { startsWith: "Reviewed pay formula" } }, { name: { startsWith: "Reviewed hourly formula" } }, { name: "Reviewed Excel formula" },
    { name: { startsWith: "Reviewed Excel template" } },
    { name: { startsWith: "Reviewed linked Excel " } }] } ,
    orderBy: { startsOn: "desc" }, select: { id: true, startsOn: true, settings: true, reason: true } });
}
export async function saveExcelRule(month: string, reason: string, reviewed: boolean, actorId: string, reusable = false) {
  if (!reviewed || !reason?.trim()) throw new Error("Confirm the Excel review and enter a reason.");
  const results = await excelPayroll(db, month, localScope());
  if (!results.length || results.some(w => w.error)) throw new Error("Resolve Excel calculation errors first.");
  return db.$transaction(async tx => {
    const rule = await tx.payRule.create({ data: { companyId: workspace().companyId, contractorId: workspace().contractorId, name: "Reviewed linked Excel " + workspace().archiveId,
      startsOn: dateOnly(month + "-01"), reason: reason.trim().slice(0, 1000),
      settings: { kind: "EXCEL_ARCHIVE", archiveId: workspace().archiveId, month, reusable } } });
    await markPayrollForReview(tx, month + "-01", "Pay rule changed", true);
    await tx.auditEvent.create({ data: { companyId: workspace().companyId, actorId, entity: "PayRule",
      entityId: rule.id, action: "CREATE", after: rule.settings as Prisma.InputJsonValue, reason: rule.reason } });
    return { id: rule.id };
  });
}
export async function previewExcelRule(month: string) {
  return { workers: await excelPayroll(db, month, localScope()) };
}
export async function saveRule(input: { startsOn: string; grossFormula: string; netFormula: string; reason: string; reviewed: boolean; components?: unknown; overtime?: unknown; allowances?: unknown; contributions?: unknown }, actorId: string) {
  if (!input.reviewed || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(input.startsOn) || !input.reason?.trim())
    throw new Error("Confirm review, enter a reason and select the first day of a month.");
  testRule(input.grossFormula, input.netFormula, input.components, input.overtime, input.allowances, input.contributions);
  const components = validateComponents(input.components);
  const allowances = validateComponents(input.allowances);
  const contributions = validateContributions(input.contributions);
  const overtime = validateOvertime(input.overtime);
  if (overtime && (!/\bOT_BASE\b/i.test(input.grossFormula) || !/\bOT_MULTIPLIER\b/i.test(input.grossFormula)))
    throw new Error("Include OT_BASE and OT_MULTIPLIER in the gross formula for the reviewed daily overtime rule.");
  if ((components.length || contributions.length) && !/^=?\s*GROSS\s*$/i.test(input.netFormula))
    throw new Error("Use GROSS as the net formula when adding separate deductions.");
  return db.$transaction(async tx => {
    const rule = await tx.payRule.create({ data: { companyId: workspace().companyId, contractorId: workspace().contractorId, name: "Reviewed pay formula " + workspace().contractorId,
      startsOn: dateOnly(input.startsOn), reason: input.reason.trim().slice(0, 1000),
      settings: { kind: "DAILY_PREVIEW", grossFormula: input.grossFormula, netFormula: input.netFormula, components,
        allowances, contributions, ...(overtime ? { overtime } : {}) } } });
    await markPayrollForReview(tx, input.startsOn, "Pay rule changed", true);
    await tx.auditEvent.create({ data: { companyId: workspace().companyId, actorId, entity: "PayRule",
      entityId: rule.id, action: "CREATE", after: rule.settings as Prisma.InputJsonValue, reason: rule.reason } });
    return { id: rule.id };
  });
}
export async function previewRule(month: string, client: Prisma.TransactionClient = db, scope: Scope = localScope(),
  options: { workerId?: string; asOf?: string } = {}) {
  const { start, end } = monthBounds(month);
  const rule = await client.payRule.findFirst({ where: { companyId: scope.companyId, contractorId: scope.contractorId, OR: [
    { name: { startsWith: "Reviewed pay formula" } }, { name: { startsWith: "Reviewed hourly formula" } }, { name: "Reviewed Excel formula" },
    { name: { startsWith: "Reviewed Excel template" } },
    { name: { startsWith: "Reviewed linked Excel " } } ], startsOn: { lte: start } },
    orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }] });
  if (!rule) throw new Error("Save a reviewed pay formula first.");
  const settings = rule.settings as { kind?: string; month?: string; archiveId?: string; mapping?: ExcelMapping; reusable?: boolean; grossFormula: string; netFormula: string; components?: unknown; overtime?: unknown; allowances?: unknown; contributions?: unknown };
  if (settings.kind === "EXCEL_TEMPLATE") {
    if (!settings.archiveId || !settings.mapping) throw new Error("Invalid Excel template.");
    const workers = await templatePayroll(month, settings.archiveId, settings.mapping, scope, settings.reusable === true, client,
      { ...options, includeColumns: !options.asOf });
    const fingerprint = createHash("sha256").update(JSON.stringify({ month, ruleId: rule.id, results: workers })).digest("hex");
    return { ruleId: rule.id, startsOn: rule.startsOn, workers, fingerprint, requiresInputReview: settings.month !== month };
  }
  if (settings.kind === "EXCEL_ARCHIVE") {
    if (options.asOf) throw new Error("Import a reviewed company template to calculate live income.");
    if (settings.month !== month && !settings.reusable) throw new Error("Import and review a workbook for this month.");
    const workers = await excelPayroll(client, month, scope, settings.archiveId, settings.reusable);
    const fingerprint = createHash("sha256").update(JSON.stringify({ month, ruleId: rule.id, results: workers })).digest("hex");
    return { ruleId: rule.id, startsOn: rule.startsOn, workers, fingerprint, requiresInputReview: settings.month !== month };
  }
  // A fixed allowance may only be earned at month end or after a condition is met.
  // Until its accrual rule is defined, live earnings show the recorded attendance base.
  if (options.asOf && validateComponents(settings.allowances).length)
    throw new Error("Allowance accrual requires monthly review.");
  const contractor = await client.contractor.findUniqueOrThrow({ where: { companyId_id: { companyId: scope.companyId, id: scope.contractorId } } });
  const workers = await client.worker.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId,
    ...(options.workerId ? { id: options.workerId } : {}),
    OR: [{ joinedOn: null }, { joinedOn: { lt: end } }] }, orderBy: { workerCode: "asc" },
    include: { rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } },
      attendance: { where: { day: { gte: start, lt: options.asOf ? new Date(new Date(options.asOf + "T00:00:00Z").getTime() + 86400000) : end }, status: "PRESENT" } } } });
  const results = workers.map(w => {
    if (!w.attendance.length) return { workerId: w.id, code: w.workerCode, gross: null, net: null, error: "No present attendance recorded." };
    let hours = new Prisma.Decimal(0), base = new Prisma.Decimal(0), dayUnits = new Prisma.Decimal(0);
    let rate: Prisma.Decimal | null = null;
    for (const a of w.attendance) {
      const r = w.rates.find(x => x.startsOn <= a.day);
      if (r?.basis === "MONTHLY")
        return { workerId: w.id, code: w.workerCode, gross: null, net: null,
          error: "Monthly salary needs this company’s reviewed Excel formula and month-proration rule before payroll can be calculated." };
      if (!r || !["HOURLY", "DAILY"].includes(r.basis) || r.basis === "HOURLY" && a.hours === null)
        return { workerId: w.id, code: w.workerCode, gross: null, net: null, error: "Per-day rate or attendance is missing." };
      hours = hours.plus(a.hours ?? 0);
      if (r.basis === "DAILY") {
        const fraction = paidDayFraction(a.hours, contractor.normalHours);
        dayUnits = dayUnits.plus(fraction);
        base = base.plus(r.amount.mul(fraction));
      } else {
        dayUnits = dayUnits.plus(1);
        base = base.plus((a.hours ?? new Prisma.Decimal(0)).mul(r.amount));
      }
      if (!rate) rate = r.amount;
    }
    // RATE is only meaningful when all attendance uses the same dated rate.
    const rates = new Set(w.attendance.map(a => {
      const r = w.rates.find(rate => rate.startsOn <= a.day);
      return r ? `${r.basis}:${r.amount}` : "missing";
    }));
    const vars = { HOURS: hours.toString(), RATE: rate?.toString() ?? "0", DAYS: dayUnits.toString(),
      NORMAL_HOURS: String(contractor.normalHours), BASE: base.toString() };
    try {
      const ot = validateOvertime(settings.overtime);
      if (ot) {
        if (w.attendance.some(a => w.rates.find(r => r.startsOn <= a.day)?.basis === "DAILY"))
          throw new Error("Overtime needs a company-reviewed rule for daily-paid workers.");
        let otHours = new Prisma.Decimal(0), otBase = new Prisma.Decimal(0);
        for (const a of w.attendance) {
          const excess = Prisma.Decimal.max((a.hours ?? new Prisma.Decimal(0)).minus(ot.threshold), 0);
          const datedRate = w.rates.find(r => r.startsOn <= a.day)!;
          otHours = otHours.plus(excess); otBase = otBase.plus(excess.mul(datedRate.amount));
        }
        Object.assign(vars, { OT_HOURS: otHours.toString(), OT_BASE: otBase.toString(), OT_MULTIPLIER: ot.multiplier });
      }
      if (rates.size > 1 && /\bRATE\b/i.test(settings.grossFormula + " " + settings.netFormula))
        throw new Error("Rate changed during month. Use BASE for dated rates.");
      const extras = calculatePayExtras(settings, base.toString(), evaluatePayFormula(settings.grossFormula, vars), w.workerCode);
      const gross = extras.gross;
      const sourceColumns = applyComponents(settings.components, gross, base.toString());
      const allDeductions = [...sourceColumns, ...extras.deductions];
      const deductions = allDeductions.reduce((n, c) => n.plus(c.value), new Prisma.Decimal(0));
      const net = new Prisma.Decimal(evaluatePayFormula(settings.netFormula, { ...vars, GROSS: gross })).minus(deductions).toFixed(2);
      if (new Prisma.Decimal(gross).lt(0) || new Prisma.Decimal(net).lt(0) || new Prisma.Decimal(net).gt(gross))
        throw new Error("Negative amounts or net above gross require review.");
      return { workerId: w.id, code: w.workerCode, gross, net, error: null, variables: vars, sourceColumns: allDeductions,
        earningsItems: extras.earningsItems, employerContributions: extras.employerContributions };
    } catch (e) { return { workerId: w.id, code: w.workerCode, gross: null, net: null, error: String(e) }; }
  });
  const fingerprint = createHash("sha256").update(JSON.stringify({ month, ruleId: rule.id, results })).digest("hex");
  return { ruleId: rule.id, startsOn: rule.startsOn, workers: results, fingerprint };
}

export async function approvePayroll(month: string, fingerprint: string, reason: string, actorId: string, scope: Scope = localScope(), inputReview = false, wageReview = false) {
  const { start } = monthBounds(month);
  if (!reason?.trim()) throw new Error("Enter an approval reason.");
  return db.$transaction(async tx => {
    const preview = await previewRule(month, tx, scope);
    if ("requiresInputReview" in preview && preview.requiresInputReview && !inputReview)
      throw new Error("Review this month’s fixed workbook inputs before approving.");
    if (preview.fingerprint !== fingerprint) throw new Error("Records changed. Preview payroll again.");
    if (!preview.workers.length || preview.workers.some(w => w.error || w.gross === null || w.net === null))
      throw new Error("Resolve all preview errors before approving.");
    await validateAdvanceAllocations(tx, scope, month, preview.workers);
    await requireWageReview(tx, scope, month, wageReview);
    const previous = await tx.calculatedRun.findFirst({ where: { companyId: scope.companyId, contractorId: scope.contractorId,
      periodStart: start }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (previous?.fingerprint === fingerprint && !previous.staleAt) throw new Error("This calculation is already approved.");
    const run = await tx.calculatedRun.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId,
      ruleId: preview.ruleId, periodStart: start, fingerprint, reason: reason.trim().slice(0, 1000), actorId } });
    for (const w of preview.workers) {
      await tx.calculatedLine.create({ data: { companyId: scope.companyId, runId: run.id, workerId: w.workerId,
        gross: w.gross!, net: w.net!, breakdown: JSON.parse(JSON.stringify({ variables: w.variables ?? {}, ruleId: preview.ruleId,
          sourceColumns: (w as typeof w & { sourceColumns?: unknown[] }).sourceColumns ?? [],
          earningsItems: (w as typeof w & { earningsItems?: unknown[] }).earningsItems ?? [],
          employerContributions: (w as typeof w & { employerContributions?: unknown[] }).employerContributions ?? [] })) as Prisma.InputJsonValue } });
    }
    await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "CalculatedRun",
      entityId: run.id, action: "APPROVE", reason: reason.trim().slice(0, 1000) } });
    return { id: run.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
}

export async function reconcilePayroll(month: string) {
  const scope = localScope(), { start } = monthBounds(month);
  const preview = await previewRule(month, db, scope);
  const previous = await db.calculatedRun.findFirst({ where: { ...scope, periodStart: start },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { lines: true } });
  const legacy = previous ? [] : await db.payrollLine.findMany({ where: { companyId: scope.companyId,
    payroll: { contractorId: scope.contractorId, periodStart: start } } });
  const old = new Map((previous?.lines ?? legacy).map(l => [l.workerId, l]));
  const workers = preview.workers.map(w => {
    const prior = old.get(w.workerId);
    return { ...w, previousGross: prior?.gross.toFixed(2) ?? null, previousNet: prior?.net.toFixed(2) ?? null,
      netChange: prior && w.net !== null ? new Prisma.Decimal(w.net).minus(prior.net).toFixed(2) : null };
  });
  return { ...preview, workers, changedCount: workers.filter(w => w.netChange !== null && !new Prisma.Decimal(w.netChange).isZero()).length };
}
