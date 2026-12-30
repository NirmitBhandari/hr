import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import ExcelJS from "exceljs";
import { evaluatePayFormula } from "../backend/src/pay-formula.js";
import { applyComponents } from "../backend/src/pay-components.js";
import { inspectCompanyExcel, previewCompanyExcel } from "../backend/src/company-excel-setup.js";
import { sumHours } from "../backend/src/workbook.js";

const cases = Number(process.env.STRESS_CASES || 500);
const books = Number(process.env.STRESS_BOOKS || 10);
const workers = Number(process.env.STRESS_WORKERS || 50);
if (![cases, books, workers].every(n => Number.isInteger(n) && n > 0) ||
    cases > 100000 || books > 100 || workers > 500) throw new Error("Use positive bounded workload sizes.");
const start = performance.now();
let checked = 0;
for (let i = 0; i < cases; i++) {
  const hours = (i % 25) / 2, rate = 50 + i % 350;
  const gross = evaluatePayFormula("ROUND(HOURS*RATE,2)", { HOURS: String(hours), RATE: String(rate) });
  assert.equal(Number(gross), hours * rate);
  const deductions = applyComponents([{ label: "Synthetic deduction", kind: "PERCENT", value: "10",
    base: "GROSS", source: "Fictional test rule" }], gross, gross);
  assert.equal(Number(deductions[0].value), Math.round(hours * rate * 10) / 100);
  assert.equal(Number(sumHours([hours, null, 0, 8])), hours + 8);
  checked++;
}
const calcMs = performance.now() - start;
for (let b = 0; b < books; b++) {
  const book = new ExcelJS.Workbook();
  const attendance = book.addWorksheet("Attendance"), payroll = book.addWorksheet("Payroll");
  attendance.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, d) => d + 1)]);
  payroll.addRow(["Worker ID", "Gross pay", "Net pay"]);
  for (let w = 0; w < workers; w++) {
    const row = w + 2, code = "W-" + (w + 1), hours = 4 + (w + b) % 5;
    attendance.addRow([code, "Synthetic " + (w + 1), ...Array(22).fill(hours)]);
    payroll.addRow([code, { formula: `SUM(Attendance!C${row}:AG${row})*100`, result: hours * 2200 },
      { formula: `B${row}-100`, result: hours * 2200 - 100 }]);
  }
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const { mapping } = await inspectCompanyExcel(file, "2026-10");
  const result = await previewCompanyExcel(file, "2026-10", mapping);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, workers);
  result.rows.forEach((row, w) => {
    assert.equal(Number(row.gross), (4 + (w + b) % 5) * 2200);
    assert.equal(Number(row.net), (4 + (w + b) % 5) * 2200 - 100);
  });
}
console.log(JSON.stringify({ calculationCases: checked, workbookRuns: books, workbookWorkerRows: books * workers,
  attendanceCells: books * workers * 22, calculationMs: Math.round(calcMs),
  totalMs: Math.round(performance.now() - start), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
  failures: 0 }, null, 2));
