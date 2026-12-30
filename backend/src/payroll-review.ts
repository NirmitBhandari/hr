import { Prisma } from "@prisma/client";
import { workspace } from "./workspace.js";
import { dateOnly } from "./demo.js";

export async function markPayrollForReview(tx: Prisma.TransactionClient, day: string, reason: string, onward = false) {
  const { companyId, contractorId } = workspace();
  const start = dateOnly(day.slice(0, 7) + "-01");
  await tx.calculatedRun.updateMany({ where: { companyId, contractorId, staleAt: null,
    periodStart: onward ? { gte: start } : start }, data: { staleAt: new Date(), staleReason: reason } });
  await tx.payroll.updateMany({ where: { companyId, contractorId, staleAt: null,
    periodStart: onward ? { gte: start } : start }, data: { staleAt: new Date(), staleReason: reason } });
}
