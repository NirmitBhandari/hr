import { Prisma } from "@prisma/client";
import { db, monthBounds } from "./dashboard.js";
import { workspace } from "./workspace.js";

export function advanceColumns(columns: unknown) {
  if (!Array.isArray(columns)) return [];
  return columns.flatMap((c: { column?: string; label?: string; value?: string }) => {
    if (!c || !/\badv\b|advance|a\.chgrs/i.test(c.label ?? "")) return [];
    const value = String(c.value ?? "").replace(/[₹,\s]/g, "");
    if (!/^\d+(?:\.\d+)?$/.test(value)) return [];
    const amount = new Prisma.Decimal(value);
    return amount.gt(0) ? [{ column: String(c.column ?? ""), label: String(c.label), amount: amount.toFixed(2) }] : [];
  });
}
export async function advanceEvidence(workerId: string, month: string, client: Prisma.TransactionClient = db) {
  const { companyId, contractorId } = workspace(), { start } = monthBounds(month);
  const worker = await client.worker.findFirst({ where: { id: workerId, companyId, contractorId }, select: { id: true } });
  if (!worker) throw new Error("Worker not found.");
  const run = await client.calculatedRun.findFirst({ where: { companyId, contractorId, periodStart: start },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { lines: { where: { workerId } } } });
  if (run) {
    if (run.staleAt || !run.lines.length) return { available: false, columns: [], allocated: "0.00" };
  }
  const legacy = run ? null : await client.payrollLine.findFirst({ where: { companyId, workerId,
    payroll: { contractorId, periodStart: start, staleAt: null } }, select: { breakdown: true } });
  const breakdown = (run?.lines[0]?.breakdown ?? legacy?.breakdown) as { sourceColumns?: unknown; columns?: Record<string, string | null> } | undefined;
  const columns = advanceColumns(breakdown?.sourceColumns ?? (breakdown?.columns?.X ?
    [{ column: "X", label: "Advance / charges", value: breakdown.columns.X }] : []));
  const allocations = await client.advanceSettlement.findMany({ where: { companyId, periodStart: start,
    mode: "PAYROLL_INCLUDED", advance: { workerId } }, select: { amount: true } });
  const recoveries = await client.advanceRecovery.findMany({ where: { companyId, advance: { workerId },
    payrollLine: { payroll: { contractorId, periodStart: start } } }, select: { amount: true } });
  return { available: !!run || !!legacy, columns, allocated: [...allocations, ...recoveries].reduce((n, a) => n.plus(a.amount), new Prisma.Decimal(0)).toFixed(2) };
}

export async function validateAdvanceAllocations(client: Prisma.TransactionClient, scope: { companyId: string; contractorId: string },
  month: string, workers: { workerId: string; sourceColumns?: unknown }[]) {
  const { start } = monthBounds(month);
  const allocations = await client.advanceSettlement.findMany({ where: { companyId: scope.companyId, periodStart: start,
    advance: { worker: { contractorId: scope.contractorId } } }, include: { advance: { select: { workerId: true } } } });
  for (const workerId of new Set(allocations.map(a => a.advance.workerId))) {
    const worker = workers.find(w => w.workerId === workerId);
    if (!worker) throw new Error("A worker with an advance allocation is missing from this payroll.");
    const columns = advanceColumns(worker.sourceColumns);
    const rows = allocations.filter(a => a.advance.workerId === workerId);
    const included = rows.filter(a => a.mode === "PAYROLL_INCLUDED");
    const total = columns.reduce((n, c) => n.plus(c.amount), new Prisma.Decimal(0));
    const allocated = included.reduce((n, a) => n.plus(a.amount), new Prisma.Decimal(0));
    if (allocated.gt(total)) throw new Error("Payroll no longer contains the allocated advance deduction. Reverse the allocation first.");
    for (const column of columns) {
      const amount = included.filter(a => a.evidenceColumn === column.column).reduce((n, a) => n.plus(a.amount), new Prisma.Decimal(0));
      if (amount.gt(column.amount)) throw new Error("An allocated advance column changed. Reverse the allocation first.");
    }
    if (included.some(a => a.evidenceColumn && !columns.some(c => c.column === a.evidenceColumn)))
      throw new Error("An allocated advance column is missing. Reverse the allocation first.");
    if (rows.some(a => a.mode === "PAYMENT_CREDIT") && total.gt(allocated))
      throw new Error("A payment credit could duplicate a payroll deduction. Review advance allocations first.");
  }
}
