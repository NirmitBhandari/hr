import "dotenv/config";
import { spawn } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { db } from "../backend/src/dashboard.js";
import { hashPassword } from "../backend/src/auth.js";
import { COMPANY_ID } from "../backend/src/workspace.js";

// Uses disposable synthetic accounts and a synthetic policy in the local database.
const id = randomUUID(), username = "smoke-" + id, password = randomBytes(24).toString("base64url");
const port = 55000 + Math.floor(Math.random() * 9000);
const base = `http://127.0.0.1:${port}`;
let accountId = "", workerAccountId = "", documentId = "";
const child = spawn(process.execPath, ["--import", "tsx", "backend/src/index.ts"], {
  env: { ...process.env, PORT: String(port), RAG_AI_ENABLED: "false" }, stdio: "ignore",
});
async function request(path: string, body?: unknown, cookie?: string) {
  return fetch(base + path, { method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
try {
  for (let i = 0; i < 60; i++) {
    try { await request("/api/session"); break; } catch { await new Promise(r => setTimeout(r, 500)); }
    if (child.exitCode !== null) throw new Error("Test server exited.");
  }
  const account = await db.authAccount.create({ data: { companyId: COMPANY_ID, username, role: "ADMIN",
    password: await hashPassword(password), mustChange: false } });
  accountId = account.id;
  const worker = await db.authAccount.create({ data: { companyId: COMPANY_ID, username: username + "-worker",
    role: "WORKER", password: await hashPassword(password), mustChange: false } });
  workerAccountId = worker.id;
  assert.equal((await request("/api/knowledge")).status, 401);
  const login = await request("/api/login", { username, password });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const missing = await request("/api/missing-route", undefined, cookie);
  assert.equal(missing.status, 404);
  assert.match((await missing.json() as { error: string }).error, /route not found/i);
  const guide = await request("/api/assistant/guide", { messages: [{ role: "user", text: "hello" }] }, cookie);
  assert.equal(guide.status, 400);
  assert.match((await guide.json() as { error: string }).error, /Enable an AI provider/);
  const created = await request("/api/knowledge", { title: "Synthetic policy", source: "smoke:" + id,
    content: "Zebrapolicy records a fictional attendance review." }, cookie);
  if (created.status !== 200) throw new Error(await created.text());
  documentId = (await created.json() as { id: string }).id;
  assert.equal((await request(`/api/knowledge/${documentId}/approval`, { approved: true }, cookie)).status, 200);
  const answer = await request("/api/assistant/policy", { question: "Zebrapolicy", month: "2026-10" }, cookie);
  assert.equal(answer.status, 200);
  const result = await answer.json() as { sources: { source: string }[] };
  assert.ok(result.sources.some(s => s.source === "smoke:" + id));
  const workerLogin = await request("/api/login", { username: username + "-worker", password });
  assert.equal(workerLogin.status, 200);
  const workerCookie = workerLogin.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request("/api/dashboard", undefined, workerCookie)).status, 403);
  assert.equal((await request("/api/knowledge", undefined, workerCookie)).status, 403);
  assert.equal((await request("/api/assistant/contractor", { month: "2026-10", question: "Payroll summary" }, workerCookie)).status, 403);
  assert.equal((await request("/api/assistant/guide", { messages: [{ role: "user", text: "Set up pay" }] }, workerCookie)).status, 403);
  assert.equal((await request("/api/assistant/worker", { month: "2026-10", question: "My pay" }, cookie)).status, 400);
  console.log("RAG smoke test passed: login, approval, retrieval and role restrictions.");
} finally {
  child.kill();
  if (documentId) await db.knowledgeDocument.deleteMany({ where: { id: documentId, companyId: COMPANY_ID } });
  if (accountId) await db.auditEvent.deleteMany({ where: { companyId: COMPANY_ID, actorId: accountId } });
  const ids = [accountId, workerAccountId].filter(Boolean);
  if (ids.length) await db.authAccount.deleteMany({ where: { id: { in: ids }, companyId: COMPANY_ID } });
  await db.$disconnect();
}
