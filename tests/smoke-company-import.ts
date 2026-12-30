import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { db } from "../backend/src/dashboard.js";
import { inWorkspace } from "../backend/src/workspace.js";
import { startTrial } from "../backend/src/subscriptions.js";
import { inspectWorkspaceExcel, previewCompanyImport, importCompanyExcel } from "../backend/src/company-excel-setup.js";

if (process.env.RUN_DB_SMOKE !== "1" || !process.env.DATABASE_URL?.includes("workforce_bench_"))
  throw new Error("Run only through the isolated database runner.");
const companyId = randomUUID(), contractorId = randomUUID();
try {
  await db.company.create({ data: { id: companyId, name: "Fictional import", state: "Test", sector: "Test" } });
  await db.contractor.create({ data: { id: contractorId, companyId, name: "Fictional contractor" } });
  await startTrial(db, companyId);
  const book = new ExcelJS.Workbook(), a = book.addWorksheet("Attendance"), p = book.addWorksheet("Payroll");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  p.addRow(["Worker ID", "Gross pay", "Net pay"]);
  for (let i = 0; i < 120; i++) {
    const row = i + 2, code = "W-" + (i + 1);
    a.addRow([code, "Fictional " + i, ...Array(22).fill(8)]);
    p.addRow([code, { formula: `SUM(Attendance!C${row}:AG${row})*100`, result: 17600 },
      { formula: `B${row}-100`, result: 17500 }]);
  }
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64"), month = "2026-10";
  await inWorkspace({ companyId, contractorId, archiveId: companyId, actorId: "test" }, async () => {
    const { mapping } = await inspectWorkspaceExcel(file, month);
    for (let i = 0; i < 2; i++) {
      const preview = await previewCompanyImport(file, month, mapping);
      assert.deepEqual(preview.errors, []);
      const result = await importCompanyExcel(file, month, mapping, preview.fingerprint, "test", false, i > 0, false, [], false, true);
      assert.equal(result.workers, 120);
      assert.equal(await db.worker.count({ where: { companyId } }), 120);
      console.log(i ? "Replacement import: OK" : "Initial import: OK");
    }
  });
} catch (e) {
  console.log("Import failed:", e.name, e.code ?? "");
  if (e.name === "PrismaClientValidationError")
    console.log(String(e.stack).split("\n").slice(0, 12).join("\n"));
  process.exitCode = 1;
} finally { await db.$disconnect(); }
