import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../backend/src/dashboard.js";
import { inWorkspace } from "../backend/src/workspace.js";
import { recordAdvance, settleAdvance, reverseAdvanceSettlement } from "../backend/src/operations.js";
import { submitWorkerQuery, resolveQuery, reopenQuery } from "../backend/src/worker-portal.js";
import { saveWageFloor, requireWageReview } from "../backend/src/wage-review.js";
if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 for the synthetic test.");
const companyId = randomUUID(), contractorId = randomUUID(), workerId = randomUUID();
const start = new Date("2026-10-01T00:00:00Z");
try {
  await db.company.create({ data: { id: companyId, name: "Synthetic risk test", state: "Test", sector: "Test" } });
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Synthetic" } });
  await db.worker.create({ data: { id: workerId, companyId, contractorId, workerCode: "W-1", name: "Synthetic", category: "Test" } });
  await db.workerRate.create({ data: { companyId, workerId, startsOn: start, basis: "HOURLY", amount: "100", reason: "Test" } });
  await db.attendance.create({ data: { companyId, workerId, day: start, status: "PRESENT", hours: 8 } });
  await inWorkspace({ companyId, contractorId, archiveId: companyId, actorId: "synthetic" }, async () => {
    await saveWageFloor({ state: "Test", sector: "Test", category: "Test", basis: "HOURLY", amount: "110", startsOn: "2026-10-01", source: "Synthetic reference", reviewed: "on" });
    await assert.rejects(() => requireWageReview(db, { companyId, contractorId }, "2026-10", true), /below/);
    await db.workerRate.updateMany({ where: { companyId, workerId }, data: { amount: "120" } });
    await requireWageReview(db, { companyId, contractorId }, "2026-10", true);
    const rule = await db.payRule.create({ data: { companyId, contractorId, name: "Synthetic", startsOn: start, settings: {}, reason: "Test" } });
    const run = async (net: string, deduction: string, createdAt: Date) => {
      const r = await db.calculatedRun.create({ data: { companyId, contractorId, ruleId: rule.id, periodStart: start,
        fingerprint: randomUUID(), reason: "Test", actorId: "synthetic", createdAt } });
      await db.calculatedLine.create({ data: { companyId, workerId, runId: r.id, gross: "960", net,
        breakdown: { sourceColumns: [{ column: "X", label: "Advance", value: deduction }] } } });
      return r;
    };
    await run("860", "100", new Date(Date.now() - 5000));
    const advance = await recordAdvance({ workerId, amount: "100", day: "2026-10-01", reason: "Synthetic" });
    const input = { advanceId: advance.id, month: "2026-10", amount: "100", reason: "Synthetic", reviewed: "on" };
    await assert.rejects(() => settleAdvance({ ...input, mode: "PAYMENT_CREDIT" }), /unallocated/);
    const allocation = await settleAdvance({ ...input, mode: "PAYROLL_INCLUDED", evidenceColumn: "X" });
    await reverseAdvanceSettlement(allocation.id, "Synthetic reversal");
    const query = await submitWorkerQuery(workerId, "2026-10-01", "Synthetic discrepancy", "WAGE_DISPUTE");
    await assert.rejects(() => resolveQuery(query.id, "Corrected", "RESOLVED", "CORRECTED", "missing"));
    const corrected = await run("910", "50", new Date(Date.now() + 1000));
    await resolveQuery(query.id, "Synthetic correction", "RESOLVED", "CORRECTED", corrected.id);
    await reopenQuery(query.id, workerId, "Please review again");
  });
  console.log("Synthetic wage review, advance and dispute checks passed.");
} finally {
  await db.notification.deleteMany({ where: { companyId } });
  await db.workerQuery.deleteMany({ where: { companyId } });
  await db.advanceSettlement.deleteMany({ where: { companyId } });
  await db.advance.deleteMany({ where: { companyId } });
  await db.calculatedLine.deleteMany({ where: { companyId } });
  await db.calculatedRun.deleteMany({ where: { companyId } });
  await db.auditEvent.deleteMany({ where: { companyId } });
  await db.attendance.deleteMany({ where: { companyId } });
  await db.workerRate.deleteMany({ where: { companyId } });
  await db.wageFloor.deleteMany({ where: { companyId } });
  await db.payRule.deleteMany({ where: { companyId } });
  await db.worker.deleteMany({ where: { companyId } });
  await db.contractor.deleteMany({ where: { companyId } });
  await db.company.deleteMany({ where: { id: companyId } });
  await db.$disconnect();
}
