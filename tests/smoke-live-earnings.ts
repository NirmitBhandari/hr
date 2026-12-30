import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, saveAttendance } from "../backend/src/dashboard.js";
import { inWorkspace } from "../backend/src/workspace.js";
import { indiaToday, dateOnly } from "../backend/src/demo.js";
import { startShift, stopShift } from "../backend/src/work-shifts.js";
import { workerPortal } from "../backend/src/worker-portal.js";

if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 for the local database smoke test.");
const companyId = randomUUID(), contractorId = randomUUID(), workerId = randomUUID();
try {
  await db.company.create({ data: { id: companyId, name: "Synthetic shift smoke", state: "Punjab", sector: "Test" } });
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Synthetic contractor" } });
  await db.worker.create({ data: { id: workerId, companyId, contractorId, workerCode: "W-1", name: "Synthetic worker" } });
  const day = indiaToday();
  await db.workerRate.create({ data: { companyId, workerId, startsOn: dateOnly(day), amount: "100", basis: "HOURLY", reason: "Synthetic rate" } });
  await inWorkspace({ companyId, contractorId, archiveId: companyId, actorId: "synthetic-test" }, async () => {
    await startShift(workerId);
    const running = await workerPortal(workerId, day.slice(0, 7));
    assert.ok(running.runningShift);
    assert.equal(running.runningShift.rate, "100.00");
    await assert.rejects(() => saveAttendance(day, [{ workerId, status: "PRESENT", hours: 2.5 }]));
    await stopShift(workerId);
    await saveAttendance(day, [{ workerId, status: "PRESENT", hours: 2.5, expected: "NOT_RECORDED:" }]);
    const confirmed = await workerPortal(workerId, day.slice(0, 7));
    assert.equal(confirmed.runningShift, null);
    assert.equal(confirmed.live?.gross, "250.00");
  });
  console.log("Synthetic live earnings smoke test passed.");
} finally {
  await db.notification.deleteMany({ where: { companyId } });
  await db.auditEvent.deleteMany({ where: { companyId } });
  await db.workShift.deleteMany({ where: { companyId } });
  await db.attendance.deleteMany({ where: { companyId } });
  await db.workerRate.deleteMany({ where: { companyId } });
  await db.worker.deleteMany({ where: { companyId } });
  await db.contractor.deleteMany({ where: { companyId } });
  await db.company.deleteMany({ where: { id: companyId } });
  await db.$disconnect();
}
