import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { excelFeatureReport } from "../backend/src/excel-features.ts";
import { archiveWorkbook } from "../backend/src/import-workbook.ts";
import { ExcelCalculator } from "../backend/src/excel-calculator.ts";

test("reports unsupported functions and rejects them when used in payroll", () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Pay");
  sheet.getCell("A1").value = { formula: "INDIRECT(\"B1\")", result: 100 };
  const report = excelFeatureReport(book);
  assert.match(report.warnings.join(" "), /INDIRECT/);
  const calc = new ExcelCalculator(archiveWorkbook(book));
  assert.throws(() => calc.cell("Pay", "A1"), /Unsupported Excel function/);
});
