import { Prisma } from "@prisma/client";
import { db, monthBounds, audit } from "./dashboard.js";
import { workspace } from "./workspace.js";
import { dateOnly } from "./demo.js";
export async function wageFloors() {
  return db.wageFloor.findMany({ where: { companyId: workspace().companyId }, orderBy: { startsOn: "desc" } });
}
export async function saveWageFloor(input: Record<string, string>) {
  const { companyId } = workspace();
  const category = String(input.category || "").trim(), sector = String(input.sector || "").trim(),
    state = String(input.state || "").trim(), source = String(input.source || "").trim();
  if (!category || !sector || !state || !source || !["HOURLY", "DAILY", "MONTHLY"].includes(input.basis) ||
    !/^\d{1,12}(\.\d{1,2})?$/.test(input.amount) || !new Prisma.Decimal(input.amount).gt(0) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) || Number.isNaN(dateOnly(input.startsOn).getTime()) ||
    dateOnly(input.startsOn).toISOString().slice(0, 10) !== input.startsOn || input.reviewed !== "on")
    throw new Error("Enter the reviewed wage floor, effective date and source.");
  return db.$transaction(async tx => {
    const floor = await tx.wageFloor.create({ data: { companyId, jurisdiction: "STATE", state, sector, category,
      basis: input.basis as "HOURLY" | "DAILY" | "MONTHLY", amount: input.amount, startsOn: dateOnly(input.startsOn), source } });
    const period = dateOnly(input.startsOn.slice(0, 7) + "-01");
    await tx.calculatedRun.updateMany({ where: { companyId, periodStart: { gte: period }, staleAt: null },
      data: { staleAt: new Date(), staleReason: "Wage floor reference changed" } });
    await tx.payroll.updateMany({ where: { companyId, periodStart: { gte: period }, staleAt: null },
      data: { staleAt: new Date(), staleReason: "Wage floor reference changed" } });
    await audit(tx, "WageFloor", floor.id, "CREATE", null, floor, "Reviewed wage floor source");
    return floor;
  });
}
export async function checkHourlyFloors(client: Prisma.TransactionClient, scope: { companyId: string; contractorId: string }, month: string) {
  const { start, end } = monthBounds(month);
  const company = await client.company.findUniqueOrThrow({ where: { id: scope.companyId } });
  const floors = await client.wageFloor.findMany({ where: { companyId: scope.companyId, state: company.state,
    sector: company.sector, startsOn: { lt: end } }, orderBy: { startsOn: "desc" } });
  const workers = await client.worker.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId },
    include: { rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } },
    attendance: { where: { day: { gte: start, lt: end }, status: "PRESENT" } } } });
  let unchecked = 0; const below: string[] = [];
  for (const worker of workers) {
    let checked = worker.attendance.length > 0;
    for (const a of worker.attendance) {
      const rate = worker.rates.find(r => r.startsOn <= a.day);
      const floor = floors.find(f => f.category === worker.category && f.startsOn <= a.day && f.basis === rate?.basis);
      if (!rate || !floor) { checked = false; continue; }
      if (rate.amount.lt(floor.amount)) below.push(worker.workerCode);
    }
    if (!checked) unchecked++;
  }
  return { unchecked, below: [...new Set(below)] };
}
export async function requireWageReview(client: Prisma.TransactionClient, scope: { companyId: string; contractorId: string }, month: string, confirmed: boolean) {
  if (!confirmed) throw new Error("Confirm the month’s wage, overtime and deduction review before approving.");
  const result = await checkHourlyFloors(client, scope, month);
  if (result.below.length) throw new Error("Recorded rates are below the configured comparable wage floor for " + result.below.length + " workers. Review the rates and floor source.");
  return result;
}
