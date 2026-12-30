import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../backend/src/dashboard.js";
import { previewRule, approvePayroll } from "../backend/src/company-pay-rules.js";

const companyId = randomUUID(), contractorId = randomUUID();
const scope = { companyId, contractorId };
const date = new Date("2026-10-01T00:00:00Z");
let created = false;
try {
  await db.company.create({ data: { id: companyId, name: "Synthetic test", state: "Test", sector: "Test" } });
  created = true;
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Synthetic contractor" } });
  const worker = await db.worker.create({ data: { companyId, contractorId, workerCode: "TEST-1", name: "Synthetic worker" } });
  await db.workerRate.create({ data: { companyId, workerId: worker.id, startsOn: date, amount: "100", basis: "HOURLY", reason: "Test" } });
  const attendance = await db.attendance.create({ data: { companyId, workerId: worker.id, day: date, status: "PRESENT", hours: "8" } });
  await db.payRule.create({ data: { companyId, contractorId, name: "Reviewed hourly formula", startsOn: date, reason: "Test",
    settings: { kind: "HOURLY_PREVIEW", grossFormula: "BASE", netFormula: "GROSS" } } });
  const preview = await previewRule("2026-10", db, scope);
  assert.equal(preview.workers[0].gross, "800.00");
  await db.attendance.update({ where: { id: attendance.id }, data: { hours: "9" } });
  await assert.rejects(() => approvePayroll("2026-10", preview.fingerprint, "Test", "test", scope, false, true), /changed/);
  const current = await previewRule("2026-10", db, scope);
  await approvePayroll("2026-10", current.fingerprint, "Test", "test", scope, false, true);
  const line = await db.calculatedLine.findFirstOrThrow({ where: { companyId, workerId: worker.id } });
  assert.equal(line.net.toFixed(2), "900.00");
  await assert.rejects(() => approvePayroll("2026-10", current.fingerprint, "Test", "test", scope, false, true), /already/);
  console.log("Payroll smoke test passed: preview, stale rejection, approval and duplicate rejection.");
} finally {
  if (created) {
    await db.calculatedLine.deleteMany({ where: { companyId } });
    await db.calculatedRun.deleteMany({ where: { companyId } });
    await db.auditEvent.deleteMany({ where: { companyId } });
    await db.attendance.deleteMany({ where: { companyId } });
    await db.workerRate.deleteMany({ where: { companyId } });
    await db.payRule.deleteMany({ where: { companyId } });
    await db.worker.deleteMany({ where: { companyId } });
    await db.contractor.deleteMany({ where: { companyId } });
    await db.company.deleteMany({ where: { id: companyId } });
  }
  await db.$disconnect();
}
