import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { archiveWorkbook } from "../backend/src/import-workbook.ts";
import { ExcelCalculator } from "../backend/src/excel-calculator.ts";

const sheet = (name, cells) => ({ name, rowCount: 2, columnCount: 6, rows: [
  { row: 1, cells: cells.map(([column, value, formula]) => ({ column, value, formula, text: "" })) }
] });
test("recalculates linked Excel formulas after attendance changes", () => {
  const calc = new ExcelCalculator([
    sheet("Attendance", [[1, 8], [2, 6], [3, { result: 14 }, "SUM(A1:B1)"]]),
    sheet("Pay", [[1, { result: 14 }, "+Attendance!C1"], [2, 100],
      [3, { result: 1400 }, "IF(A1>0,ROUND(A1*B1,0),0)"]])
  ]);
  assert.equal(String(calc.cell("Pay", "C1")), "1400");
  calc.setCell("Attendance", "A1", 4);
  assert.equal(String(calc.cell("Pay", "C1")), "1000");
});
test("keeps external lookup results fixed and rejects unsupported formulas", () => {
  const calc = new ExcelCalculator([sheet("Pay", [
    [1, { result: 25 }, "VLOOKUP(A2,'[external]Rates'!A1:B2,2,0)"],
    [2, { result: 0 }, "UNSUPPORTED(A1)"]
  ])]);
  assert.equal(String(calc.cell("Pay", "A1")), "25");
  assert.throws(() => calc.cell("Pay", "B1"), /Unsupported Excel function/);
});
test("strict mode resolves supplied linked sheets and rejects missing links", () => {
  const sheets = [
    sheet("Pay", [[1, { result: 20 }, "VLOOKUP(2,'[1]Rates'!A1:B2,2,0)"]]),
    { name: "__link_1__Rates", rowCount: 2, columnCount: 2, rows: [
      { row: 1, cells: [{ column: 1, value: 1 }, { column: 2, value: 10 }] },
      { row: 2, cells: [{ column: 1, value: 2 }, { column: 2, value: 20 }] }
    ] }
  ];
  assert.equal(String(new ExcelCalculator(sheets, new Map(), "strict").cell("Pay", "A1")), "20");
  assert.throws(() => new ExcelCalculator(sheets.slice(0, 1), new Map(), "strict").cell("Pay", "A1"), /Missing worksheet/);
});
test("supports conditional totals, dates, percentages and lookups", () => {
  const calc = new ExcelCalculator([sheet("Data", [
    [1, 10], [2, 20], [3, { result: 2 }, "COUNTIF(A1:B1,\">5\")"],
    [4, { result: 5 }, "SUMIF(A1:B1,\">15\")*25%"],
    [5, { result: 10 }, "INDEX(A1:B1,1,1)"],
    [6, { result: 1 }, "MONTH(DATE(2026,1,15))"]
  ])]);
  assert.equal(String(calc.cell("Data", "C1")), "2");
  assert.equal(String(calc.cell("Data", "D1")), "5");
  assert.equal(String(calc.cell("Data", "E1")), "10");
  assert.equal(String(calc.cell("Data", "F1")), "1");
});
test("static named ranges and numeric approximate lookups survive workbook import", async () => {
  const book = new ExcelJS.Workbook();
  const rates = book.addWorksheet("Pay Rates");
  rates.addRows([[10, 100], [20, 200], [30, 300]]);
  book.definedNames.add("'Pay Rates'!$A$1:$B$3", "PayBands");
  const sheet = book.addWorksheet("Payroll");
  sheet.getCell("A1").value = { formula: "VLOOKUP(25,PayBands,2,TRUE)", result: 200 };
  sheet.getCell("A2").value = { formula: "MATCH(25,'Pay Rates'!A1:A3,1)", result: 2 };
  sheet.getCell("A3").value = { formula: "XLOOKUP(25,'Pay Rates'!A1:A3,'Pay Rates'!B1:B3,0,1)", result: 300 };
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await book.xlsx.writeBuffer());
  const calc = new ExcelCalculator(archiveWorkbook(loaded));
  assert.equal(String(calc.cell("Payroll", "A1")), "200");
  assert.equal(String(calc.cell("Payroll", "A2")), "2");
  assert.equal(String(calc.cell("Payroll", "A3")), "300");
});

test("simple structured table column and row references recalculate", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Data");
  sheet.addTable({ name: "PayTable", ref: "C4", headerRow: true,
    columns: [{ name: "Hours" }, { name: "Rate" }], rows: [[8, 100], [6, 120]] });
  sheet.getCell("F5").value = { formula: "SUM(PayTable[Hours])", result: 14 };
  sheet.getCell("F6").value = { formula: "PayTable[@Rate]*2", result: 240 };
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await book.xlsx.writeBuffer());
  const calc = new ExcelCalculator(archiveWorkbook(loaded));
  assert.equal(String(calc.cell("Data", "F5")), "14");
  assert.equal(String(calc.cell("Data", "F6")), "240");
  calc.setCell("Data", "C5", 10);
  assert.equal(String(calc.cell("Data", "F5")), "16");
});
