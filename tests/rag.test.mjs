import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { chunkText, cosine } from "../backend/src/rag.ts";
import { compareRule } from "../backend/src/compare-rule.ts";

test("knowledge chunks retain content and cosine handles empty vectors", () => {
  const chunks = chunkText("policy ".repeat(500));
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(c => c.length <= 1000));
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1], []), 0);
});
test("compares reviewed hourly formulas against a fictional workbook", async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet("Hours");
  sheet.getCell("A2").value = "TEST-1";
  sheet.getCell("B2").value = 100;
  sheet.getCell("C2").value = 800;
  sheet.getCell("D2").value = 800;
  sheet.getCell("E2").value = 8;
  const input = { file: Buffer.from(await book.xlsx.writeBuffer()).toString("base64"),
    mapping: { sheet: "Hours", firstRow: 2, codeColumn: "A", firstDayColumn: "E", restLabel: "SUN", holidayLabel: "HLD" },
    grossFormula: "BASE", netFormula: "GROSS", rateColumn: "B", grossColumn: "C", netColumn: "D",
    normalHours: 8, days: 1, hourlyConfirmed: true };
  const result = await compareRule(input);
  assert.equal(result.matches, 1);
  assert.equal(result.rows[0].actualNet, "800.00");
  assert.equal((await compareRule({ ...input, netFormula: "GROSS-10" })).rows[0].status, "Mismatch");
});
