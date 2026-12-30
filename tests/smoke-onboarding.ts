import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import ExcelJS from "exceljs";
import { db } from "../backend/src/dashboard.js";

// Opt in explicitly. Only synthetic companies created by this run are removed.
if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 to run the disposable database test.");
const ids: string[] = [];
const marker = randomUUID();
const password = randomBytes(24).toString("base64url");
const port = 55000 + Math.floor(Math.random() * 9000);
const base = "http://127.0.0.1:" + port;
let child: ReturnType<typeof spawn> | undefined;
async function request(path: string, body?: unknown, cookie?: string) {
  return fetch(base + path, { method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) });
}
async function ok(path: string, body?: unknown, cookie?: string): Promise<any> {
  const r = await request(path, body, cookie);
  if (!r.ok) throw new Error(path + " returned HTTP " + r.status);
  return r.json();
}
async function signIn(companyId: string) {
  const r = await request("/api/login", { companyId, username: "smoke-admin", password, portal: "contractor" });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}
async function cleanup(companyId: string) {
  // Restrict cleanup to the exact generated ID and matching synthetic name.
  const company = await db.company.findFirst({ where: { id: companyId, name: "Smoke " + marker } });
  if (!company) return;
  await db.$transaction(async tx => {
    const where = { companyId };
    await tx.advanceSettlement.deleteMany({ where });
    await tx.advance.deleteMany({ where });
    await tx.importHistory.deleteMany({ where });
    await tx.notification.deleteMany({ where });
    await tx.workerQuery.deleteMany({ where });
    await tx.payment.deleteMany({ where });
    await tx.attendance.deleteMany({ where });
    await tx.workerRate.deleteMany({ where });
    await tx.auditEvent.deleteMany({ where });
    await tx.authAccount.deleteMany({ where });
    await tx.columnMapping.deleteMany({ where });
    await tx.payRule.deleteMany({ where });
    await tx.workbookArchive.deleteMany({ where });
    await tx.worker.deleteMany({ where });
    await tx.contractor.deleteMany({ where });
    await tx.company.delete({ where: { id: companyId } });
  });
}
try {
  // Fail before starting the server if PostgreSQL or migrations are unavailable.
  await db.$connect();
  await db.authAccount.findFirst({ select: { recoveryEmail: true, resetTokenHash: true } });
  child = spawn(process.execPath, ["--import", "tsx", "backend/src/index.ts"], {
    env: { ...process.env, NODE_ENV: "development", HOST: "127.0.0.1", PORT: String(port), WHATSAPP_SEND_ENABLED: "false", RAG_AI_ENABLED: "false" },
    stdio: "ignore",
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error("Smoke server exited.");
    try { await request("/api/session"); ready = true; break; } catch { await new Promise(r => setTimeout(r, 500)); }
  }
  if (!ready) throw new Error("Smoke server did not start.");
  for (let i = 0; i < 2; i++) {
    const created = await ok("/api/register-company", { name: "Smoke " + marker, state: "Test", sector: "Test",
      username: "smoke-admin", email: "smoke@example.invalid", password });
    ids.push(created.companyId);
  }
  const first = await signIn(ids[0]), second = await signIn(ids[1]);
  const book = new ExcelJS.Workbook();
  const a = book.addWorksheet("Attendance");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  a.addRow(["W-1", "Synthetic Worker", 8, 6]);
  const p = book.addWorksheet("Payroll");
  p.addRow(["Worker ID", "Gross pay", "Net pay"]);
  p.addRow([{ formula: "Attendance!A2", result: "W-1" },
    { formula: "SUM(Attendance!C2:AG2)*100", result: 1400 }, { formula: "B2-100", result: 1300 }]);
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64"), month = "2026-10";
  const inspect = await ok("/api/company-setup/inspect", { file, month }, first);
  const preview = await ok("/api/company-setup/preview", { file, month, mapping: inspect.mapping }, first);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.rows[0].gross, "1400");
  const imported = await ok("/api/company-setup/import", { file, month, mapping: inspect.mapping,
    fingerprint: preview.fingerprint, reviewed: true, wageReview: true }, first);
  assert.equal(imported.workers, 1);
  const worker = await db.worker.findFirstOrThrow({ where: { companyId: ids[0], workerCode: "W-1" } });
  assert.equal(await db.worker.count({ where: { companyId: ids[1] } }), 0);
  assert.equal((await request("/api/worker-access/" + worker.id, { username: "worker-1" }, second)).status, 400);
  const access = await ok("/api/worker-access/" + worker.id, { username: "worker-1" }, first);
  const login = await request("/api/login", { companyId: ids[0], username: access.username, password: access.temporary, portal: "worker" });
  assert.equal(login.status, 200);
  assert.equal((await login.json() as { mustChange: boolean }).mustChange, true);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request("/api/dashboard?month=" + month, undefined, cookie)).status, 403);
  const changed = await request("/api/password", { password: "12345678" }, cookie);
  assert.equal(changed.status, 200);
  const workerCookie = changed.headers.get("set-cookie")!.split(";")[0];
  const portal = await request("/api/worker-preview/" + worker.id + "?month=" + month, undefined, workerCookie);
  assert.equal(portal.status, 200);
  await ok("/api/worker-preview/" + worker.id + "/queries", { day: "2026-10-01", message: "Please review my pay.", kind: "WAGE_DISPUTE" }, workerCookie);
  const inbox = await ok("/api/query-inbox", undefined, first);
  assert.equal(inbox[0].kind, "WAGE_DISPUTE");
  await ok("/api/query-inbox/" + inbox[0].id + "/resolve", { response: "Reviewed", status: "RESOLVED" }, first);
  await ok("/api/payments", { workerId: worker.id, amount: "100", day: "2026-10-02", month, method: "Test" }, first);
  const advance = await ok("/api/advances", { workerId: worker.id, amount: "50", day: "2026-10-02", reason: "Test advance" }, first);
  await ok("/api/advance-settlements", { advanceId: advance.id, amount: "20", month, mode: "PAYMENT_CREDIT", reason: "Test allocation", reviewed: "on" }, first);
  const dash = await ok("/api/dashboard?month=" + month, undefined, first);
  assert.equal(dash.workers[0].paid, "120.00");
  assert.equal((await request("/api/advances", undefined, workerCookie)).status, 403);
  const report = await request("/api/reports/monthly?month=" + month, undefined, first);
  assert.equal(report.status, 200);
  const reportBook = new ExcelJS.Workbook();
  await reportBook.xlsx.load(Buffer.from(await report.arrayBuffer()) as unknown as ExcelJS.Buffer);
  assert.ok(reportBook.getWorksheet("Attendance"));
  const history = await ok("/api/import-history", undefined, first);
  await ok("/api/import-history/" + history[0].historyId + "/restore", { reason: "Test restore" }, first);
  assert.equal(await db.attendance.count({ where: { companyId: ids[0], workerId: worker.id } }), 0);
  const onboarded = await ok("/api/workers", { name: "Second synthetic worker", code: "W-2", category: "Test",
    rate: "100", startsOn: "2026-10-01", createLogin: "on" }, first);
  assert.match(onboarded.temporaryPin, /^\d{8}$/);
  console.log("PostgreSQL onboarding and operations passed: isolation, Excel import/restore, worker access, disputes, advances, payments and reports.");
} finally {
  child?.kill();
  try { for (const id of ids) await cleanup(id); } finally { await db.$disconnect(); }
}
