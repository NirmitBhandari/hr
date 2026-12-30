import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../backend/src/dashboard.js";
import { inWorkspace } from "../backend/src/workspace.js";
import { saveRule, previewRule, approvePayroll } from "../backend/src/company-pay-rules.js";
import { workerPortal } from "../backend/src/worker-portal.js";

if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Use the isolated database runner with RUN_DB_SMOKE=1.");
const companyId = randomUUID(), contractorId = randomUUID(), workerId = randomUUID();
const start = new Date("2026-10-01T00:00:00Z");
try {
  await db.company.create({ data: { id: companyId, name: "Fictional extras", state: "Test", sector: "Test" } });
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Fictional contractor" } });
  await db.worker.create({ data: { id: workerId, companyId, contractorId, workerCode: "W-1", name: "Fictional worker" } });
  await db.workerRate.create({ data: { companyId, workerId, startsOn: start, basis: "HOURLY", amount: "100", reason: "Test" } });
  await db.attendance.create({ data: { companyId, workerId, day: start, status: "PRESENT", hours: 8 } });
  await inWorkspace({ companyId, contractorId, archiveId: companyId, actorId: "test" }, async () => {
    await saveRule({ startsOn: "2026-10-01", grossFormula: "BASE", netFormula: "GROSS", reviewed: true,
      reason: "Fictional rule", allowances: [{ label: "Site allowance", kind: "FIXED", value: "100", base: "BASE", source: "Test" }],
      contributions: [
        { scheme: "PF", basis: "BASE", employeeRate: "10", employerRate: "12", cap: "600", rounding: "PAISE", scope: "ALL", source: "Test" },
        { scheme: "ESI", basis: "GROSS", employeeRate: "0.5", employerRate: "3", rounding: "CEIL_RUPEE", scope: "ALL", source: "Test" },
      ] });
    const preview = await previewRule("2026-10");
    assert.equal(preview.workers[0].gross, "900.00");
    assert.equal(preview.workers[0].net, "835.00");
    await approvePayroll("2026-10", preview.fingerprint, "Fictional approval", "test", { companyId, contractorId }, true, true);
    const portal = await workerPortal(workerId, "2026-10");
    assert.equal(portal.worker.earned, "900.00");
    assert.equal(portal.worker.payable, "835.00");
    assert.deepEqual(portal.worker.employerContributions.map(c => c.amount), ["72.00", "27.00"]);
    assert.deepEqual(portal.worker.earningsItems.map(c => c.amount), ["100.00"]);
    assert.deepEqual(portal.worker.components.map(c => c.amount), ["60.00", "5.00"]);
  });
  console.log("Fictional allowance and contribution payroll approval and portal checks passed.");
} finally {
  await db.$disconnect();
}
