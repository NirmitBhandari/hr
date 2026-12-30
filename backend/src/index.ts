import "dotenv/config";
import express from "express";
import { resolve } from "node:path";
import { createServer } from "vite";
import { dashboard, recordPayment, saveAttendance, updateBudget } from "./dashboard.js";
import { indiaToday } from "./demo.js";
import ExcelJS from "exceljs";
import { Prisma } from "@prisma/client";
import { archivePage, workspaceInfo } from "./archive-view.js";
import { workerList, workerPortal, submitWorkerQuery, queryInbox, resolveQuery, reopenQuery } from "./worker-portal.js";
import { db } from "./dashboard.js";
import { setWhatsAppConsent, notificationList } from "./notifications.js";
import { previewAttendance, applyAttendance, inspectWorkbook } from "./attendance-import.js";
import { getMapping, saveMapping } from "./company-mapping.js";
import { listRules, saveRule, testRule, reconcilePayroll, approvePayroll, saveExcelRule, previewExcelRule } from "./company-pay-rules.js";
import { authenticate, sameOrigin, login, logout, changePassword, accounts, createAccount, resetAccount, registerCompany, setRecoveryEmail, requestRecovery, finishRecovery, workerAccess, workerAccessList, createMissingWorkerLogins } from "./auth.js";
import { documents, addDocument, approveDocument, reindexDocument, answer } from "./rag.js";
import { indexReviewedRules } from "./knowledge-rules.js";
import { compareRule } from "./compare-rule.js";
import { workerPayAssistant, contractorAssistant } from "./role-assistants.js";
import { verifyWebhook, receiveWebhook } from "./whatsapp-webhook.js";
import { inspectWorkspaceExcel, previewCompanyImport, importCompanyExcel, previewRoster, importRoster, companyExcelProfile } from "./company-excel-setup.js";
import { legacyLinkInfo, attachLegacyLinks } from "./excel-links.js";
import { onboardWorker, assignImportedWorkerTypes, convertWorkerToPermanent, workerEmploymentHistory, addDailyRate, advanceList, recordAdvance, settleAdvance, reverseAdvanceSettlement, importHistory, restoreImport, monthlyReport } from "./operations.js";
import { startShift, stopShift } from "./work-shifts.js";
import { advanceEvidence } from "./advance-evidence.js";
import { wageFloors, saveWageFloor, checkHourlyFloors } from "./wage-review.js";
import { workspace } from "./workspace.js";
import { listenWithFallback } from "./listen.js";
import { companyActivity } from "./audit-log.js";
import { platformLogin, platformAuth, platformLogout, platformOverview, updatePlan, recordSubscriptionPayment,
  suspendSubscription, startPilot, submitPilotFeedback, resolvePilotFeedback, companyFeedback, companyBilling, requestPlan, listContractors, addContractor, companyOverview, publicPlans } from "./subscriptions.js";

const app = express();
app.use(express.json({ limit: "10mb", verify: (req, _res, buf) => { (req as express.Request).rawBody = Buffer.from(buf); } }));
app.get("/webhooks/whatsapp", verifyWebhook);
app.post("/webhooks/whatsapp", (req, res) => { void receiveWebhook(req, res); });
const route = (fn: (req: express.Request) => Promise<unknown>): express.RequestHandler =>
  async (req, res) => {
    try { res.json(await fn(req) ?? { ok: true }); }
    catch (e) {
      const databaseError = e instanceof Prisma.PrismaClientKnownRequestError || e instanceof Prisma.PrismaClientValidationError;
      const schemaMismatch = e instanceof Prisma.PrismaClientKnownRequestError && ["P2021", "P2022"].includes(e.code);
      const code = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : "";
      const databaseMessages: Record<string, string> = {
        P2002: "A matching record already exists. Refresh the preview and review replacement or duplicate worker IDs.",
        P2003: "A linked record is missing. Refresh the workspace and preview again.",
        P2028: "The database transaction timed out. No changes were saved. Your offline attendance draft is still on this device; restart the app and retry sync.",
        P2034: "Another update changed the records. Refresh the preview and try again.",
      };
      if (databaseError) console.error("Database request failed", { route: req.path, code: code || "CLIENT_VALIDATION" });
      res.status(schemaMismatch ? 503 : 400).json({ error: schemaMismatch ? "Database migration required. Run npm run db:deploy and restart the server." :
        databaseError ? databaseMessages[code] ?? "The database could not process this request. Restart the app and retry the preview." :
        e instanceof Error ? e.message : "Request failed." });
    }
  };

app.use("/api", sameOrigin);
const authRoute = (fn: (req: express.Request, res: express.Response) => Promise<void>): express.RequestHandler =>
  (req, res) => { void fn(req, res).catch(() => res.status(503).json({ error: "Authentication unavailable." })); };
app.post("/api/login", authRoute(login));
app.post("/api/register-company", authRoute(registerCompany));
app.get("/api/public/plans", route(() => publicPlans()));
app.post("/api/platform/login", authRoute(platformLogin));
app.use("/api/platform", (req, res, next) => { void platformAuth(req, res, next).catch(() => res.status(503).json({ error: "Platform unavailable." })); });
app.post("/api/platform/logout", authRoute(platformLogout));
app.get("/api/platform/overview", route(() => platformOverview()));
app.post("/api/platform/plans", route(req => updatePlan(req.body)));
app.post("/api/platform/payments", route(req => recordSubscriptionPayment(req.body)));
app.post("/api/platform/suspend", route(req => suspendSubscription(String(req.body.companyId))));
app.post("/api/platform/pilot", route(req => startPilot(String(req.body.companyId), String(req.body.planId))));
app.post("/api/platform/feedback/:id/resolve", route(req => resolvePilotFeedback(String(req.params.id), req.body.resolution)));
app.post("/api/recovery/request", authRoute(requestRecovery));
app.post("/api/recovery/finish", authRoute(finishRecovery));
app.use("/api", authenticate);
app.post("/api/recovery/email", authRoute(setRecoveryEmail));
app.get("/api/session", route(async req => req.principal));
function adminOnly(req: express.Request) {
  if (req.principal?.role !== "ADMIN") throw new Error("Company administrator access required.");
}
app.get("/api/subscription", route(req => { adminOnly(req); return companyBilling(); }));
app.post("/api/subscription/request", route(req => { adminOnly(req); return requestPlan(String(req.body.planId), req.body.cycle); }));
app.get("/api/subscription/feedback", route(req => { adminOnly(req); return companyFeedback(); }));
app.post("/api/subscription/feedback", route(req => { adminOnly(req); return submitPilotFeedback(req.body.category, req.body.message); }));
app.get("/api/contractors", route(req => { adminOnly(req); return listContractors(); }));
app.post("/api/contractors", route(req => { adminOnly(req); return addContractor(req.body); }));
app.get("/api/company-overview", route(req => { adminOnly(req); return companyOverview(String(req.query.month)); }));
app.get("/api/activity", route(req => { adminOnly(req); return companyActivity(req.principal!.companyId); }));
app.post("/api/company-setup/inspect", route(req => inspectWorkspaceExcel(req.body.file, String(req.body.month))));
app.get("/api/company-setup/profile", route(() => companyExcelProfile()));
app.post("/api/company-setup/roster-preview", route(req => previewRoster(req.body.file, req.body.mapping)));
app.post("/api/company-setup/roster-import", route(req => importRoster(req.body.file, req.body.mapping, String(req.body.fingerprint), req.principal!.id)));
app.post("/api/company-setup/preview", route(req => previewCompanyImport(req.body.file, String(req.body.month), req.body.mapping, req.body.links)));
app.post("/api/company-setup/import", route(req => {
  if (req.body.reviewed !== true) throw new Error("Confirm the Excel setup first.");
  return importCompanyExcel(req.body.file, String(req.body.month), req.body.mapping, String(req.body.fingerprint), req.principal!.id,
    req.body.reusable === true, req.body.replaceExisting === true, req.body.acceptUnmatchedPayroll === true, req.body.links,
    req.body.rateConfirmed === true, req.body.wageReview === true, req.body.monthlyInputsReviewed === true);
}));
app.post("/api/logout", authRoute(logout));
app.post("/api/password", authRoute(changePassword));
app.get("/api/accounts", route(() => accounts()));
app.post("/api/accounts", route(req => createAccount(req.body.username, req.body.role, req.body.workerId, req.body.contractorId)));
app.post("/api/accounts/:id/reset", route(req => resetAccount(String(req.params.id))));
app.get("/api/worker-access", route(() => workerAccessList()));
app.post("/api/worker-access/bulk", route(() => createMissingWorkerLogins()));
app.post("/api/worker-access/:id", route(req => workerAccess(String(req.params.id),
  typeof req.body.username === "string" ? req.body.username : undefined)));
app.get("/api/knowledge", route(() => documents()));
app.post("/api/knowledge", route(req => addDocument(req.body)));
app.post("/api/knowledge/:id/approval", route(req => approveDocument(String(req.params.id), req.body.approved === true, req.principal!.id)));
app.post("/api/knowledge/:id/reindex", route(req => reindexDocument(String(req.params.id))));
app.post("/api/knowledge/index-rules", route(req => indexReviewedRules(req.principal!.id)));
app.post("/api/assistant/worker", route(req => {
  const p = req.principal!;
  if (p.role !== "WORKER" || !p.workerId) throw new Error("Worker sign-in required.");
  return workerPayAssistant(p.workerId, String(req.body.month), String(req.body.question || ""), req.body.language);
}));
app.post("/api/assistant/worker-preview/:id", route(req =>
  workerPayAssistant(String(req.params.id), String(req.body.month), String(req.body.question || ""), req.body.language)));
app.post("/api/assistant/contractor", route(req =>
  contractorAssistant(String(req.body.month), String(req.body.question || ""))));
app.post("/api/assistant/policy", route(req => {
  const month = String(req.body.month);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month.");
  return answer(String(req.body.question || ""), undefined, month + "-01");
}));
app.post("/api/assistant/compare", route(req => compareRule(req.body)));
app.get("/api/dashboard", route(req => dashboard(String(req.query.month || indiaToday().slice(0, 7)))));
app.get("/api/workspace", route(() => workspaceInfo()));
app.get("/api/worker-preview", route(async req => {
  const list = await workerList();
  return req.principal?.role === "WORKER" ? list.filter(w => w.id === req.principal?.workerId) : list;
}));
app.get("/api/query-inbox", route(() => queryInbox()));
app.post("/api/query-inbox/:id/resolve", route(req => resolveQuery(String(req.params.id), req.body.response, req.body.status, req.body.resolutionType, req.body.correctionRunId)));
app.post("/api/worker-preview/:id/queries/:queryId/reopen", route(req => reopenQuery(String(req.params.queryId), String(req.params.id), req.body.reason)));
app.get("/api/notifications", route(() => notificationList(db)));
app.get("/api/attendance-mapping", route(() => getMapping()));
app.post("/api/attendance-mapping", route(req => saveMapping(req.body, req.principal!.id)));
app.get("/api/pay-rules", route(() => listRules()));
app.get("/api/wage-floors", route(() => wageFloors()));
app.post("/api/wage-floors", route(req => saveWageFloor(req.body)));
app.get("/api/wage-floor-check", route(req => checkHourlyFloors(db, workspace(), String(req.query.month))));
app.get("/api/pay-rules/excel-links", route(() => legacyLinkInfo()));
app.post("/api/pay-rules/excel-links", route(req => attachLegacyLinks(req.body.links, req.body.reviewed === true, req.principal!.id)));
app.get("/api/pay-rules/excel-preview", route(req => previewExcelRule(String(req.query.month))));
app.post("/api/pay-rules/excel", route(req => saveExcelRule(String(req.body.month), req.body.reason,
  req.body.reviewed === true, req.principal!.id, req.body.reusable === true)));
app.post("/api/pay-rules/test", route(req => Promise.resolve(testRule(req.body.grossFormula, req.body.netFormula, req.body.components, req.body.overtime, req.body.allowances, req.body.contributions))));
app.post("/api/pay-rules", route(req => saveRule(req.body, req.principal!.id)));
app.get("/api/pay-rules/preview", route(req => reconcilePayroll(String(req.query.month))));
app.post("/api/pay-rules/approve-payroll", route(req =>
  approvePayroll(String(req.body.month), String(req.body.fingerprint), req.body.reason, req.principal!.id, undefined, req.body.inputReview === true, req.body.wageReview === true)));
app.post("/api/worker-preview/:id/whatsapp-consent", route(req =>
  setWhatsAppConsent(db, String(req.params.id), req.body.phone, req.body.consent === true)));
app.get("/api/worker-preview/:id", route(req => workerPortal(String(req.params.id), String(req.query.month))));
app.post("/api/worker-preview/:id/queries", route(req =>
  submitWorkerQuery(String(req.params.id), req.body.day, req.body.message, req.body.kind)));
app.get("/api/workbook", route(req => archivePage(
  Number(req.query.sheet || 0), Number(req.query.row || 1), Number(req.query.column || 1),
)));
app.post("/api/workers", route(req => onboardWorker(req.body)));
app.post("/api/workers/classify", route(req => assignImportedWorkerTypes(req.body)));
app.post("/api/workers/:id/convert-to-permanent", route(req => convertWorkerToPermanent({ ...req.body, workerId: String(req.params.id) })));
app.get("/api/workers/:id/employment-history", route(req => workerEmploymentHistory(String(req.params.id))));
app.post("/api/worker-rates", route(req => addDailyRate(req.body)));
app.get("/api/advances", route(() => advanceList()));
app.get("/api/advance-evidence", route(req => advanceEvidence(String(req.query.workerId), String(req.query.month))));
app.post("/api/advances", route(req => recordAdvance(req.body)));
app.post("/api/advance-settlements", route(req => settleAdvance(req.body)));
app.post("/api/advance-settlements/:id/reverse", route(req => reverseAdvanceSettlement(String(req.params.id), req.body.reason)));
app.get("/api/import-history", route(() => importHistory()));
app.post("/api/import-history/:id/restore", route(req => restoreImport(String(req.params.id), req.body.reason)));
app.get("/api/reports/monthly", async (req, res) => {
  try {
    const month = String(req.query.month || indiaToday().slice(0, 7));
    const book = await monthlyReport(month);
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.attachment("company-report-" + month + ".xlsx");
    await book.xlsx.write(res); res.end();
  } catch { if (!res.headersSent) res.status(400).json({ error: "Report could not be generated." }); }
});
app.post("/api/attendance", route(req => saveAttendance(req.body.day, req.body.entries)));
app.post("/api/work-shifts/start", route(req => startShift(String(req.body.workerId))));
app.post("/api/work-shifts/stop", route(req => stopShift(String(req.body.workerId))));
app.post("/api/attendance-import/preview", route(req => previewAttendance(req.body.file, req.body.month)));
app.post("/api/workbook/inspect", route(req => inspectWorkbook(req.body.file)));
app.post("/api/attendance-import/apply", route(req => applyAttendance(req.body.file, req.body.month, req.body.fingerprint)));
app.post("/api/payments", route(req => recordPayment(req.body)));
app.post("/api/budget", route(req => updateBudget(req.body.amount)));
app.get("/api/export", async (req, res) => {
  try {
    const month = String(req.query.month || indiaToday().slice(0, 7));
    const data = await dashboard(month);
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Payroll estimate");
    sheet.addRow(["Worker ID", "Worker", "Hours", "Gross INR", "Deductions INR", "Payable INR", "Recorded paid INR", "Balance INR"]);
    data.workers.forEach((w, i) => {
      const row = i + 2;
      sheet.addRow([w.code, w.name, Number(w.hours), w.earned === null ? null : Number(w.earned),
        w.adjustments === null ? null : Number(w.adjustments),
        w.payable === null ? null : { formula: `D${row}-E${row}`, result: Number(w.payable) },
        Number(w.paid), w.due === null ? null : { formula: `F${row}-G${row}`, result: Number(w.due) }]);
    });
    sheet.addRow(["Total", "", "", "", "", ""]);
    const last = data.workers.length + 1;
    if (last >= 2) {
      const total = last + 1;
      for (const col of ["C", "D", "E", "F", "G", "H"]) {
        sheet.getCell(`${col}${total}`).value = { formula: `SUM(${col}2:${col}${last})` };
      }
    }
    sheet.getRow(1).font = { bold: true };
    sheet.columns.forEach(c => { c.width = 22; });
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.attachment(`payroll-estimate-${month}.xlsx`);
    await book.xlsx.write(res);
    res.end();
  } catch { if (!res.headersSent) res.status(400).json({ error: "Export failed." }); }
});

app.use("/api", (_req, res) => { res.status(404).json({ error: "API route not found. Restart the dashboard server." }); });
const apiErrors: express.ErrorRequestHandler = (err, req, res, next) => {
  if (!req.path.startsWith("/api/")) { next(err); return; }
  const status = err?.type === "entity.too.large" ? 413 : 400;
  res.status(status).json({ error: status === 413 ? "Upload is too large." : "Invalid request body." });
};
app.use(apiErrors);

if (process.env.NODE_ENV === "production") {
  const dist = resolve("frontend/dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => { res.sendFile(resolve(dist, "index.html")); });
} else {
  const vite = await createServer({
    root: resolve("frontend"), server: { middlewareMode: true }, appType: "spa",
  });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT || 5173);
await listenWithFallback(app, process.env.HOST || "127.0.0.1", port);

