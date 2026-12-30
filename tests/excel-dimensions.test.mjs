import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { inspectCompanyExcel } from "../backend/src/company-excel-setup.ts";
import { archiveWorkbook } from "../backend/src/import-workbook.ts";

test("formatting far below data does not exceed workbook setup limits", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Attendance");
  sheet.addRow(["Worker ID", "Worker name", 1, 2]);
  sheet.addRow(["W-1", "Synthetic worker", 8, 6]);
  sheet.getCell("A5000").font = { bold: true };
  const pay = book.addWorksheet("Payroll");
  pay.addRow(["Worker ID", "Gross pay", "Net pay"]);
  pay.addRow(["W-1", { formula: "SUM(Attendance!C2:D2)", result: 14 }, { formula: "B2", result: 14 }]);
  const buffer = await book.xlsx.writeBuffer();
  const inspected = await inspectCompanyExcel(Buffer.from(buffer).toString("base64"), "2026-10");
  assert.equal(inspected.sheets[0].rows, 2);
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  assert.equal(archiveWorkbook(loaded)[0].rowCount, 2);
});

test("real data beyond the row limit is still rejected", async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet("Data");
  sheet.getCell("A10001").value = "Synthetic value";
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  await assert.rejects(() => inspectCompanyExcel(file, "2026-10"), /row 10001/);
});
