import "dotenv/config";
import express from "express";
import { resolve } from "node:path";
import { createServer } from "vite";
import { addWorker, dashboard, recordPayment, saveAttendance, updateBudget } from "./dashboard.js";
import { indiaToday } from "./demo.js";
import ExcelJS from "exceljs";
import { archivePage, workspaceInfo } from "./archive-view.js";
import { workerList, workerPortal, submitWorkerQuery, queryInbox } from "./worker-portal.js";

const app = express();
app.use(express.json());
const route = (fn: (req: express.Request) => Promise<unknown>): express.RequestHandler =>
  async (req, res) => {
    try { res.json(await fn(req) ?? { ok: true }); }
    catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Request failed." }); }
  };

app.get("/api/dashboard", route(req => dashboard(String(req.query.month || indiaToday().slice(0, 7)))));
app.get("/api/workspace", route(() => workspaceInfo()));
app.get("/api/worker-preview", route(() => workerList()));
app.get("/api/query-inbox", route(() => queryInbox()));
app.get("/api/worker-preview/:id", route(req => workerPortal(String(req.params.id), String(req.query.month))));
app.post("/api/worker-preview/:id/queries", route(req =>
  submitWorkerQuery(String(req.params.id), req.body.day, req.body.message)));
app.get("/api/workbook", route(req => archivePage(
  Number(req.query.sheet || 0), Number(req.query.row || 1), Number(req.query.column || 1),
)));
app.post("/api/workers", route(req => addWorker(req.body)));
app.post("/api/attendance", route(req => saveAttendance(req.body.day, req.body.entries)));
app.post("/api/payments", route(req => recordPayment(req.body)));
app.post("/api/budget", route(req => updateBudget(req.body.amount)));
app.get("/api/export", async (req, res) => {
  try {
    const month = String(req.query.month || indiaToday().slice(0, 7));
    const data = await dashboard(month);
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Payroll estimate");
    sheet.addRow(["Worker ID", "Worker", "Hours", "Base estimate INR", "Paid INR", "Balance INR"]);
    data.workers.forEach((w, i) => {
      const row = i + 2;
      sheet.addRow([w.code, w.name, Number(w.hours), w.earned === null ? null : Number(w.earned), Number(w.paid),
        w.due === null ? null : { formula: `D${row}-E${row}`, result: Number(w.due) }]);
    });
    sheet.addRow(["Total", "", "", "", "", ""]);
    const last = data.workers.length + 1;
    if (last >= 2) {
      const total = last + 1;
      for (const col of ["C", "D", "E", "F"]) {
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

const vite = await createServer({
  root: resolve("frontend"), server: { middlewareMode: true }, appType: "spa",
});
app.use(vite.middlewares);
const port = Number(process.env.PORT || 5173);
app.listen(port, "127.0.0.1", () => console.log(`Contractor dashboard running at http://127.0.0.1:${port}`));
