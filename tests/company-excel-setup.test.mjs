import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { inspectCompanyExcel, previewCompanyExcel, templatePayroll } from "../backend/src/company-excel-setup.ts";
import { archiveWorkbook } from "../backend/src/import-workbook.ts";
import { paidDayFraction, partialDayLoss } from "../backend/src/attendance-proration.ts";
import { inWorkspace, workspace } from "../backend/src/workspace.ts";

async function sample() {
  const book = new ExcelJS.Workbook();
  const a = book.addWorksheet("Attendance");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  a.addRow(["W-1", "Sample worker", 8, 6]);
  const p = book.addWorksheet("Payroll");
  p.addRow(["Worker ID", "Gross pay", "Net pay"]);
  p.addRow([{ formula: "Attendance!A2", result: "W-1" },
    { formula: "SUM(Attendance!C2:AG2)*100", result: 1400 },
    { formula: "B2-100", result: 1300 }]);
  return Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
}

test("recalculates payroll and rejects stale saved Excel amounts", async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await sample(), "base64"));
  const attendance = book.getWorksheet("Attendance");
  attendance.getCell("C2").value = 4;
  const stale = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const { mapping } = await inspectCompanyExcel(stale, "2026-10");
  const rejected = await previewCompanyExcel(stale, "2026-10", mapping);
  assert.match(rejected.errors.join(" "), /recalculated gross differs from the saved Excel result/);

  const payroll = book.getWorksheet("Payroll");
  payroll.getCell("B2").value = { formula: "SUM(Attendance!C2:AG2)*100", result: 1000 };
  payroll.getCell("C2").value = { formula: "B2-100", result: 900 };
  const updated = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const accepted = await previewCompanyExcel(updated, "2026-10", mapping);
  assert.deepEqual(accepted.errors, []);
  assert.equal(accepted.rows[0].gross, "1000");
  assert.equal(accepted.rows[0].net, "900");
});
test("detects a new company layout and checks its own formulas", async () => {
  const file = await sample();
  const { mapping } = await inspectCompanyExcel(file, "2026-10");
  assert.equal(mapping.firstDayColumn, "C");
  assert.equal(mapping.paySheet, "Payroll");
  const preview = await previewCompanyExcel(file, "2026-10", mapping);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.rows[0].gross, "1400");
  assert.equal(preview.rows[0].net, "1300");
});
test("company preview calculates supplied links and blocks missing workbooks", async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await sample(), "base64"));
  book.getWorksheet("Payroll").getCell("B2").value = {
    formula: "SUM(Attendance!C2:AG2)*VLOOKUP(1,'[1]Rates'!A1:B2,2,0)", result: 1400
  };
  const rates = new ExcelJS.Workbook();
  rates.addWorksheet("Rates").addRows([[1, 100], [2, 200]]);
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const link = Buffer.from(await rates.xlsx.writeBuffer()).toString("base64");
  const { mapping } = await inspectCompanyExcel(file, "2026-10");
  const missing = await previewCompanyExcel(file, "2026-10", mapping);
  assert.ok(missing.errors.length);
  const connected = await previewCompanyExcel(file, "2026-10", mapping, [{ id: "1", file: link }]);
  assert.deepEqual(connected.errors, []);
  assert.equal(connected.rows[0].gross, "1400");
});
test("workspace context stays isolated across concurrent requests", async () => {
  const a = { companyId: "a", contractorId: "a1", archiveId: "a2" };
  const b = { companyId: "b", contractorId: "b1", archiveId: "b2" };
  const results = await Promise.all([a, b].map(scope => inWorkspace(scope, async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
    return workspace().companyId;
  })));
  assert.deepEqual(results, ["a", "b"]);
});

test("repeated source IDs match by name and remain distinct in template calculations", async () => {
  const book = new ExcelJS.Workbook();
  const a = book.addWorksheet("Attendance");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  a.addRow(["W-1", "Synthetic A", 8, 6]);
  a.addRow(["W-1", "Synthetic B", 7, 5]);
  const p = book.addWorksheet("Payroll");
  p.addRow(["Worker ID", "Worker name", "Gross pay", "Net pay"]);
  for (const [row, name, gross] of [[2, "Synthetic A", 1400], [3, "Synthetic B", 1200]]) {
    p.addRow(["W-1", name, { formula: `SUM(Attendance!C${row}:AG${row})*100`, result: gross },
      { formula: `C${row}-100`, result: gross - 100 }]);
  }
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const { mapping } = await inspectCompanyExcel(file, "2026-10");
  assert.equal(mapping.identityMode, "CODE_NAME");
  const preview = await previewCompanyExcel(file, "2026-10", mapping);
  assert.deepEqual(preview.errors, []);
  assert.equal(new Set(preview.rows.map(r => r.code)).size, 2);
  assert.deepEqual(preview.rows.map(r => r.sourceCode), ["W-1", "W-1"]);
  const workers = preview.rows.map((r, i) => ({ id: `synthetic-${i}`, workerCode: r.code,
    attendance: [{ day: new Date("2026-10-01T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 8 } }] }));
  const client = { workbookArchive: { findFirst: async () => ({ month: "2026-10", sheets: archiveWorkbook(book) }) },
    contractor: { findUniqueOrThrow: async () => ({ normalHours: 8 }) },
    worker: { findMany: async () => workers } };
  const result = await templatePayroll("2026-10", "archive", mapping, { companyId: "c", contractorId: "t" }, false, client);
  assert.deepEqual(result.map(r => r.error), [null, null]);
  assert.deepEqual(result.map(r => r.gross), ["800.00", "800.00"]);
});

test("per-day columns are imported and dated daily rates drive later calculations", async () => {
  const book = new ExcelJS.Workbook();
  const a = book.addWorksheet("Attendance");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  a.addRow(["W-1", "Synthetic worker", 8]);
  const p = book.addWorksheet("Payroll");
  p.addRow(["Worker ID", "Gross pay", "Net pay", "Per day"]);
  p.addRow(["W-1", { formula: "SUM(Attendance!C2:AG2)/8*D2", result: 100 },
    { formula: "B2-100", result: 0 }, 100]);
  const file = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const { mapping } = await inspectCompanyExcel(file, "2026-10");
  assert.equal(mapping.dailyRateColumn, "D");
  const preview = await previewCompanyExcel(file, "2026-10", mapping);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.rows[0].dailyRate, "100");
  const client = { workbookArchive: { findFirst: async () => ({ month: "2026-10", sheets: archiveWorkbook(book) }) },
    contractor: { findUniqueOrThrow: async () => ({ normalHours: 8 }) },
    worker: { findMany: async () => [{ id: "synthetic", workerCode: "W-1",
      attendance: [{ day: new Date("2026-10-01T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 8 } }],
      rates: [{ startsOn: new Date("2026-10-01T00:00:00Z"), basis: "DAILY", amount: { toString: () => "120", toNumber: () => 120 } }] }] } };
  const result = await templatePayroll("2026-10", "archive", mapping, { companyId: "c", contractorId: "t" }, false, client);
  assert.equal(result[0].gross, "120.00", result[0].error ?? "");
});

test("daily pay prorates 6 hours and stays bounded across synthetic hour inputs", () => {
  assert.equal(paidDayFraction(6, 8).toFixed(2), "0.75");
  assert.equal(paidDayFraction(8, 8).toFixed(2), "1.00");
  assert.equal(paidDayFraction(0, 8).toFixed(2), "0.00");
  assert.equal(paidDayFraction(11, 8).toFixed(2), "1.00");
  const loss = partialDayLoss([
    { status: "PRESENT", hours: { toString: () => "8" } },
    { status: "PRESENT", hours: { toString: () => "6" } },
    { status: "PRESENT", hours: { toString: () => "4" } },
    { status: "ABSENT", hours: { toString: () => "0" } },
  ], 8);
  assert.equal(loss.toFixed(2), "0.75");
});

test("a reusable workbook starts each new month's advance input at zero", async () => {
  const book = new ExcelJS.Workbook(), a = book.addWorksheet("Attendance"), p = book.addWorksheet("Payroll");
  a.addRow(["Worker ID", "Worker name", ...Array.from({ length: 31 }, (_, i) => i + 1)]);
  a.getCell("A2").value = "SYN-1"; a.getCell("B2").value = "Synthetic worker";
  a.getCell("AW1").value = "Salary days"; a.getCell("AX1").value = "Overtime total"; a.getCell("AY1").value = "Advance input";
  a.getCell("AW2").value = 31; a.getCell("AX2").value = 0; a.getCell("AY2").value = 1000;
  p.addRow(["Worker ID", "Salary Days", "OT (Hrs)", "Gross pay", "Net pay", "ADV & A.Chgrs"]);
  p.addRow(["SYN-1", { formula: "Attendance!AW2", result: 31 }, { formula: "Attendance!AX2", result: 0 },
    { formula: "B2*100-F2", result: 2100 }, { formula: "D2", result: 2100 },
    { formula: "Attendance!AY2", result: 1000 }]);
  const mapping = { attendanceSheet: "Attendance", firstRow: 2, codeColumn: "A", nameColumn: "B", firstDayColumn: "C",
    days: 31, capacity: 31, restLabel: "", holidayLabel: "", paySheet: "Payroll", payFirstRow: 2, payLastRow: 2,
    payCodeColumn: "A", grossColumn: "D", netColumn: "E" };
  const workers = [{ id: "worker-1", workerCode: "SYN-1", attendance: [
    { day: new Date("2026-11-01T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 8 }, overtimeHours: 0 },
  ], rates: [] }];
  const client = { workbookArchive: { findFirst: async () => ({ month: "2026-10", sheets: archiveWorkbook(book) }) },
    contractor: { findUniqueOrThrow: async () => ({ normalHours: 8 }) }, worker: { findMany: async () => workers } };
  const result = await templatePayroll("2026-11", "archive", mapping,
    { companyId: "synthetic", contractorId: "synthetic" }, true, client);
  assert.equal(result[0].error, null, result[0].error ?? "");
  assert.equal(result[0].sourceColumns.find(c => c.column === "F")?.value, "0");
  assert.equal(result[0].gross, "3100.00");
});

test("synthetic 250-worker Excel payroll applies partial days and separate OT hours", async () => {
  const count = 250, book = new ExcelJS.Workbook();
  const a = book.addWorksheet("Attendance"), p = book.addWorksheet("Payroll");
  const dayColumn = d => { let n = d + 2, s = ""; while (n) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; };
  a.getCell("A1").value = "Worker ID"; a.getCell("B1").value = "Worker name";
  for (let d = 1; d <= 31; d++) a.getCell(`${dayColumn(d)}1`).value = d;
  a.getCell("AW1").value = "Salary days"; a.getCell("AX1").value = "Overtime total";
  p.addRow(["Worker ID", "Salary Days", "OT (Hrs)", "Gross pay", "Net pay"]);
  const workers = [];
  for (let i = 0; i < count; i++) {
    const r = i + 2, code = `SYN-${String(i).padStart(4, "0")}`;
    a.getCell(`A${r}`).value = code; a.getCell(`B${r}`).value = `Synthetic ${i}`;
    a.getCell(`AW${r}`).value = 3; a.getCell(`AX${r}`).value = 0;
    p.addRow([code, { formula: `Attendance!AW${r}`, result: 3 }, { formula: `Attendance!AX${r}`, result: 0 },
      { formula: `B${r}*338.71+(338.71/8)*C${r}`, result: 0 }, { formula: `D${r}`, result: 0 }]);
    workers.push({ id: `worker-${i}`, workerCode: code, attendance: [
      { day: new Date("2026-10-01T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 8 }, overtimeHours: 0 },
      { day: new Date("2026-10-02T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 6 }, overtimeHours: 1 },
      { day: new Date("2026-10-03T00:00:00Z"), status: "PRESENT", hours: { toNumber: () => 4 }, overtimeHours: 2 },
    ], rates: [] });
  }
  const mapping = { attendanceSheet: "Attendance", firstRow: 2, codeColumn: "A", nameColumn: "B", firstDayColumn: "C",
    days: 31, capacity: 31, restLabel: "", holidayLabel: "", paySheet: "Payroll", payFirstRow: 2, payLastRow: count + 1,
    payCodeColumn: "A", grossColumn: "D", netColumn: "E" };
  const client = { workbookArchive: { findFirst: async () => ({ month: "2026-10", sheets: archiveWorkbook(book) }) },
    contractor: { findUniqueOrThrow: async () => ({ normalHours: 8 }) }, worker: { findMany: async () => workers } };
  const result = await templatePayroll("2026-10", "archive", mapping, { companyId: "synthetic", contractorId: "synthetic" }, false, client);
  assert.equal(result.length, count);
  assert.equal(result.filter(row => row.error).length, 0);
  assert.ok(result.every(row => row.gross === "889.11"), result.find(row => row.gross !== "889.11")?.error ?? "unexpected gross");
  assert.ok(result.every(row => row.sourceColumns.find(c => c.column === "B")?.value === "2.25"));
  assert.ok(result.every(row => row.sourceColumns.find(c => c.column === "C")?.value === "3"));
});
