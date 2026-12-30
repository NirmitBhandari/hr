import "dotenv/config";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { db, dashboard } from "../backend/src/dashboard.js";
import { inWorkspace } from "../backend/src/workspace.js";
import { workerPortal } from "../backend/src/worker-portal.js";
import assert from "node:assert/strict";
if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 to create synthetic benchmark records.");
const count = Number(process.env.BENCH_WORKERS || 1000);
if (!Number.isInteger(count) || count < 1 || count > 5000) throw new Error("Choose 1–5000 synthetic workers.");
const repeats = Number(process.env.BENCH_REPEATS || 1);
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 100) throw new Error("Choose 1–100 dashboard runs.");
const portalRequests = Number(process.env.BENCH_PORTAL_REQUESTS || 0);
if (!Number.isInteger(portalRequests) || portalRequests < 0 || portalRequests > 2000) throw new Error("Choose 0–2000 portal requests.");
const companyId = randomUUID(), contractorId = randomUUID(), workers = Array.from({ length: count }, (_, i) => ({
  id: randomUUID(), companyId, contractorId, workerCode: `W-${i + 1}`, name: `Synthetic ${i + 1}`,
}));
const month = "2026-10", first = new Date(month + "-01T00:00:00Z");
try {
  await db.company.create({ data: { id: companyId, name: "Synthetic benchmark", state: "Punjab", sector: "Test" } });
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Synthetic contractor" } });
  await db.worker.createMany({ data: workers });
  await db.workerRate.createMany({ data: workers.map(w => ({ companyId, workerId: w.id, startsOn: first, basis: "HOURLY", amount: "100", reason: "Synthetic" })) });
  for (let day = 1; day <= 22; day++) await db.attendance.createMany({ data: workers.map(w => ({ companyId, workerId: w.id,
    day: new Date(`${month}-${String(day).padStart(2, "0")}T00:00:00Z`), status: "PRESENT" as const, hours: 8 })) });
  if (portalRequests) await db.workerQuery.createMany({ data: workers.filter((_, i) => i % 10 === 0).map(w => ({
    companyId, workerId: w.id, queriedOn: first, message: "Synthetic attendance question", kind: "QUERY",
  })) });
  await inWorkspace({ companyId, contractorId, archiveId: companyId }, async () => {
    const timings: number[] = [];
    for (let i = 0; i < repeats; i++) {
      const start = performance.now(), data = await dashboard(month);
      if (data.workers.length !== count) throw new Error("Unexpected dashboard worker count.");
      timings.push(Math.round(performance.now() - start));
    }
    const portalTimings: number[] = [];
    for (let i = 0; i < portalRequests; i += 5) {
      await Promise.all(Array.from({ length: Math.min(5, portalRequests - i) }, async (_, j) => {
        const worker = workers[(i + j) % count], start = performance.now();
        const result = await workerPortal(worker.id, month);
        assert.equal(result.worker.id, worker.id);
        assert.equal(result.worker.hours, "176.00");
        assert.equal(result.worker.attendance.length, 22);
        assert.equal(result.queries.length, ((i + j) % count) % 10 === 0 ? 1 : 0);
        portalTimings.push(Math.round(performance.now() - start));
      }));
    }
    portalTimings.sort((a, b) => a - b);
    const percentile = (p: number) => portalTimings[Math.max(0, Math.ceil(portalTimings.length * p) - 1)];
    console.log(JSON.stringify({ workers: count, attendanceRows: count * 22,
      dashboardMs: timings, portalRequests, portalConcurrency: 5,
      portalMs: portalRequests ? { p50: percentile(.5), p95: percentile(.95), max: percentile(1) } : null,
      heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) }));
  });
} finally {
  await db.workerQuery.deleteMany({ where: { companyId } });
  await db.attendance.deleteMany({ where: { companyId } });
  await db.workerRate.deleteMany({ where: { companyId } });
  await db.worker.deleteMany({ where: { companyId } });
  await db.contractor.deleteMany({ where: { companyId } });
  await db.company.deleteMany({ where: { id: companyId } });
  await db.$disconnect();
}
