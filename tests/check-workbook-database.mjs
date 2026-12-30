import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { inWorkspace } from "../backend/src/workspace.ts";
import { inspectWorkspaceExcel, previewCompanyImport } from "../backend/src/company-excel-setup.ts";
import { db as appDb } from "../backend/src/dashboard.ts";
const db = new PrismaClient();
try {
  const contractors = await db.contractor.findMany({ select: { id: true, companyId: true }, orderBy: { id: "asc" } });
  if (!contractors.length) { console.log("No contractor workspace exists."); process.exitCode = 1; }
  for (const [index, contractor] of contractors.entries()) {
    console.log("Workspace " + (index + 1));
    const { id: contractorId, companyId } = contractor;
    const start = new Date("2026-10-01T00:00:00Z"), end = new Date("2026-11-01T00:00:00Z");
    for (const [label, query] of [
      ["archives", () => db.workbookArchive.findMany({ where: { companyId, contractorId }, select: { id: true, month: true } })],
      ["payroll runs", () => db.calculatedRun.findFirst({ where: { companyId, contractorId, periodStart: start }, include: { lines: true } })],
      ["workers and attendance", () => db.worker.findMany({ where: { companyId, contractorId }, include: {
        attendance: { where: { day: { gte: start, lt: end } } }, rates: { where: { startsOn: { lt: end } } },
        lines: { where: { payroll: { periodStart: start, contractorId } } },
      } })],
    ]) {
      try { await query(); console.log(label + ": OK"); }
      catch (e) { console.log(label + ": " + e.name + (e.code ? " " + e.code : "")); process.exitCode = 1; }
    }
    try {
      let file;
      if (process.argv[2]) file = (await readFile(process.argv[2])).toString("base64");
      else {
        const book = new ExcelJS.Workbook(), a = book.addWorksheet("Attendance"), p = book.addWorksheet("Payroll");
        a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
        a.addRow(["TEST-" + randomUUID(), "Fictional test", 8, 6]);
        p.addRow(["Worker ID", "Gross pay", "Net pay"]);
        p.addRow([{ formula: "Attendance!A2", result: a.getCell("A2").value },
          { formula: "SUM(Attendance!C2:AG2)*100", result: 1400 }, { formula: "B2-100", result: 1300 }]);
        file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
      }
      await inWorkspace({ companyId, contractorId, archiveId: companyId }, async () => {
        const { mapping } = await inspectWorkspaceExcel(file, "2026-10");
        const result = await previewCompanyImport(file, "2026-10", mapping);
        console.log("Read-only import preview: " + (result.errors.length ? result.errors.length + " workbook validation errors" : "OK"));
      });
    } catch (e) {
      console.log("Read-only import preview: " + e.name + (e.code ? " " + e.code : ""));
      if (e.name === "PrismaClientValidationError") console.log(String(e.message).split("\n").filter(l => /Unknown (argument|field)|Invalid value|Argument .* is missing/.test(l)).slice(-3).join("\n"));
      process.exitCode = 1;
    }
  }
} catch (e) { console.log("Database connection: " + e.name + (e.code ? " " + e.code : "")); process.exitCode = 1; }
finally { await db.$disconnect(); await appDb.$disconnect(); }
