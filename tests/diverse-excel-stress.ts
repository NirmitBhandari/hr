import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import ExcelJS from "exceljs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectCompanyExcel, previewCompanyExcel } from "../backend/src/company-excel-setup.js";

const count = Number(process.env.STRESS_COMPANIES || 100);
if (!Number.isInteger(count) || count < 1 || count > 500) throw new Error("Choose 1–500 fictional companies.");
const letter = (n: number): string => n <= 26 ? String.fromCharCode(64 + n) : letter(Math.floor((n - 1) / 26)) + letter((n - 1) % 26 + 1);
const families = ["hourly", "hours cap", "tiered hours", "percentage", "fixed allowance", "lookup",
  "index match", "conditional bonus", "rounding", "minimum guarantee", "XLOOKUP", "SUMIF",
  "SUMIFS", "COUNTIF", "IFERROR", "ROUNDUP", "ROUNDDOWN", "SUMPRODUCT"];
const failures: { company: number; family: string; error: string }[] = [];
const exportDir = process.env.STRESS_EXPORT_DIR;
const manifest: { file: string; sheet: string; cells: { gross: string; net: string; appGross: number; appNet: number }[] }[] = [];
if (exportDir) await mkdir(exportDir, { recursive: true });
let checked = 0, rows = 0;
const start = performance.now();
for (let company = 0; company < count; company++) {
  const family = company % families.length;
  try {
    const book = new ExcelJS.Workbook();
    const attendanceName = ["Site Log", "Time Register", "Shift Log", "Factory Time", "Crew Hours"][company % 5] + " " + company;
    const sameSheet = company % 3 === 0;
    const a = book.addWorksheet(attendanceName), p = sameSheet ? a : book.addWorksheet("Wages " + company);
    const rates = book.addWorksheet("Rate Bands");
    rates.addRows([["Band", "Amount"], [1, 80], [2, 110], [3, 140]]);
    const header = 1 + company % 4, payHeader = sameSheet ? header : 1 + (company * 3) % 5;
    const prefix = company % 3;
    const headers = [...Array.from({ length: prefix }, (_, i) => "Site " + (i + 1)), "Worker ID", "Worker name",
      ...Array.from({ length: 31 }, (_, i) => i + 1)];
    headers.forEach((h, i) => a.getCell(header, i + 1).value = h);
    const fields = ["id", "rate", "band", "bonus", "deduction", "gross", "net"];
    const shift = company % fields.length;
    const order = [...fields.slice(shift), ...fields.slice(0, shift)].filter(f => !sameSheet || f !== "id");
    const labels: Record<string, string> = { id: "Worker ID", rate: "Unit amount", band: "Band",
      bonus: "Allowance", deduction: "Adjustment", gross: "Gross pay", net: "Net pay" };
    const offset = sameSheet ? prefix + 33 : 0;
    order.forEach((f, i) => p.getCell(payHeader, offset + i + 1).value = labels[f]);
    const col = (f: string) => sameSheet && f === "id" ? letter(prefix + 1) : letter(offset + order.indexOf(f) + 1);
    const firstDay = letter(prefix + 3), lastDay = letter(prefix + 4);
    const expected: { gross: number; net: number }[] = [];
    for (let w = 0; w < 4; w++) {
      const ar = header + 1 + w, pr = payHeader + 1 + w, h1 = 4 + (company + w) % 5, h2 = 3 + w;
      const rate = 80 + company % 7, band = 1 + w % 3, bonus = 20 + w, deduction = 10 + w;
      for (let j = 0; j < prefix; j++) a.getCell(ar, j + 1).value = "Area " + j;
      a.getCell(ar, prefix + 1).value = "W-" + (w + 1);
      a.getCell(ar, prefix + 2).value = "Fictional " + company + "-" + w;
      a.getCell(ar, prefix + 3).value = h1; a.getCell(ar, prefix + 4).value = h2;
      const H = `SUM('${attendanceName}'!${firstDay}${ar}:${lastDay}${ar})`;
      const range = `'${attendanceName}'!${firstDay}${ar}:${lastDay}${ar}`;
      const R = col("rate") + pr, B = col("bonus") + pr, D = col("deduction") + pr, K = col("band") + pr;
      const hours = h1 + h2;
      const threshold = 6 + company % 13, percentage = 101 + company % 23, minimum = 700 + company * 7;
      const formulas = [
        [`${H}*${R}`, hours * rate],
        [`MIN(${H},${threshold})*${R}`, Math.min(hours, threshold) * rate],
        [`IF(${H}>${threshold},${threshold}*${R}+(${H}-${threshold})*${R}*2,${H}*${R})`, Math.min(hours, threshold) * rate + Math.max(hours - threshold, 0) * rate * 2],
        [`${H}*${R}*${percentage}%`, hours * rate * percentage / 100],
        [`${H}*${R}+${B}`, hours * rate + bonus],
        [`${H}*VLOOKUP(${K},'Rate Bands'!A2:B4,2,FALSE)`, hours * [80,110,140][band-1]],
        [`${H}*INDEX('Rate Bands'!B2:B4,MATCH(${K},'Rate Bands'!A2:A4,0))`, hours * [80,110,140][band-1]],
        [`${H}*${R}+IF(${H}>=${threshold},${B},0)`, hours * rate + (hours >= threshold ? bonus : 0)],
        [`ROUND(${H}*${R}*97%,2)`, Math.round(hours * rate * .97 * 100) / 100],
        [`MAX(${H}*${R},${minimum})`, Math.max(hours * rate, minimum)],
        [`${H}*XLOOKUP(${K},'Rate Bands'!A2:A4,'Rate Bands'!B2:B4)`, hours * [80,110,140][band-1]],
        [`${H}*SUMIF('Rate Bands'!A2:A4,${K},'Rate Bands'!B2:B4)`, hours * [80,110,140][band-1]],
        [`${H}*SUMIFS('Rate Bands'!B2:B4,'Rate Bands'!A2:A4,${K})`, hours * [80,110,140][band-1]],
        [`${H}*${R}+COUNTIF(${range},">0")*${B}`, hours * rate + 2 * bonus],
        [`IFERROR(${H}*${R},0)`, hours * rate],
        [`ROUNDUP(${H}*${R}*1.05,0)`, Math.ceil(hours * rate * 1.05)],
        [`ROUNDDOWN(${H}*${R}*0.95,0)`, Math.floor(hours * rate * .95)],
        [`SUMPRODUCT('Rate Bands'!A2:A4,'Rate Bands'!B2:B4)+${H}*${R}`, 720 + hours * rate],
      ];
      const [expression, base] = formulas[family] as [string, number];
      // Each fictional company has its own site allowance.
      const formula = `(${expression})+${company}`, raw = base + company;
      const gross = Math.round(raw * 100) / 100, net = Math.round((gross - deduction) * 100) / 100;
      const values: Record<string, ExcelJS.CellValue> = { id: "W-" + (w + 1), rate, band, bonus, deduction,
        gross: { formula, result: gross }, net: { formula: `${col("gross")}${pr}-${D}`, result: net } };
      order.forEach((f, i) => p.getCell(pr, offset + i + 1).value = values[f]);
      expected.push({ gross, net });
    }
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    const file = buffer.toString("base64");
    const { mapping } = await inspectCompanyExcel(file, "2026-10");
    const preview = await previewCompanyExcel(file, "2026-10", mapping);
    assert.deepEqual(preview.errors, []);
    assert.equal(preview.rows.length, expected.length);
    preview.rows.forEach((row, i) => {
      assert.equal(Number(row.gross), expected[i].gross);
      assert.equal(Number(row.net), expected[i].net);
    });
    if (exportDir) {
      const filename = "company-" + company + ".xlsx";
      await writeFile(join(exportDir, filename), buffer);
      manifest.push({ file: filename, sheet: p.name, cells: expected.map((_, w) => ({
        gross: col("gross") + (payHeader + 1 + w), net: col("net") + (payHeader + 1 + w),
        appGross: Number(preview.rows[w].gross), appNet: Number(preview.rows[w].net),
      })) });
    }
    checked++; rows += expected.length;
  } catch (error) {
    failures.push({ company, family: families[family], error: error instanceof Error ? error.message.slice(0, 350) : String(error) });
  }
}
if (exportDir) await writeFile(join(exportDir, "manifest.json"), JSON.stringify(manifest));
console.log(JSON.stringify({ companies: count, passed: checked, workerRowsPassed: rows,
  formulaFamilies: families, failures, durationMs: Math.round(performance.now() - start) }, null, 2));
if (failures.length) process.exitCode = 1;
