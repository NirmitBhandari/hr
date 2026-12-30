import { workspace } from "./workspace.js";
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db, monthBounds, attendanceVersion, writeAttendance } from "./dashboard.js";
import { cellText, numeric } from "./workbook.js";
import { getMapping, columnNumber } from "./company-mapping.js";

type Change = { day: string; workerId: string; code: string; status: string; hours: number; expected: string };
export async function inspectWorkbook(base64: string) {
  if (typeof base64 !== "string" || base64.length > 8_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64))
    throw new Error("Upload an Excel file smaller than 6 MB.");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(base64, "base64") as unknown as ExcelJS.Buffer);
  return book.worksheets.map(sheet => {
    const formulas: { address: string; formula: string }[] = [];
    let count = 0;
    sheet.eachRow(row => row.eachCell(cell => {
      if (cell.type === ExcelJS.ValueType.Formula) {
        count++;
        if (formulas.length < 50) formulas.push({ address: cell.address, formula: cell.formula });
      }
    }));
    return { name: sheet.name, rows: sheet.rowCount, columns: sheet.columnCount, formulaCount: count, formulas };
  });
}
export async function previewAttendance(base64: string, month: string) {
  const { start, end } = monthBounds(month);
  if (typeof base64 !== "string" || base64.length > 8_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64))
    throw new Error("Upload an Excel file smaller than 6 MB.");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(base64, "base64") as unknown as ExcelJS.Buffer);
  const mapping = await getMapping();
  const sheet = book.getWorksheet(mapping.sheet);
  if (!sheet || sheet.rowCount > 2000) throw new Error("Mapped sheet missing or exceeds 2,000 rows.");
  const codeColumn = columnNumber(mapping.codeColumn), firstDay = columnNumber(mapping.firstDayColumn);
  const workers = await db.worker.findMany({ where: { companyId: workspace().companyId, contractorId: workspace().contractorId },
    include: { attendance: { where: { day: { gte: start, lt: end } } } } });
  const byCode = new Map(workers.map(w => [w.workerCode, w]));
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  const errors: string[] = [], changes: Change[] = [];
  const seen = new Set<string>();
  for (let r = mapping.firstRow; r <= sheet.rowCount; r++) {
    const code = cellText(sheet.getCell(r, codeColumn).value);
    if (!code) continue;
    const w = byCode.get(code);
    if (!w || seen.has(code)) { errors.push(`Row ${r}: unknown or duplicate worker code ${code}.`); continue; }
    seen.add(code);
    for (let d = 1; d <= days; d++) {
      const value = sheet.getCell(r, firstDay + d - 1).value;
      const label = cellText(value).toUpperCase(), n = numeric(value);
      if (value && typeof value === "object" && n === null && !label) {
        errors.push(`Row ${r}, day ${d}: formula or cell error has no usable cached value.`); continue;
      }
      if (!label && n === null) continue;
      const status = n !== null ? "PRESENT" : label === mapping.restLabel ? "WEEKLY_REST" : label === mapping.holidayLabel ? "HOLIDAY" : null;
      const hours = n === null ? 0 : Number(n);
      if (!status || !Number.isFinite(hours) || hours < 0 || hours > 24) {
        errors.push(`Row ${r}, day ${d}: expected hours, SUN or HLD.`); continue;
      }
      const day = `${month}-${String(d).padStart(2, "0")}`;
      const before = w.attendance.find(a => a.day.toISOString().slice(0, 10) === day);
      const expected = attendanceVersion(before?.status, before?.hours?.toString());
      if (expected === attendanceVersion(status, hours)) continue;
      changes.push({ day, workerId: w.id, code, status, hours, expected });
    }
  }
  if (changes.length > 4000) throw new Error("Upload at most 4,000 changed cells at a time.");
  const fingerprint = createHash("sha256").update(JSON.stringify({ month, mapping, changes, errors })).digest("hex");
  return { changes, errors, fingerprint };
}
export async function applyAttendance(base64: string, month: string, fingerprint: string) {
  const preview = await previewAttendance(base64, month);
  if (preview.errors.length || preview.fingerprint !== fingerprint) throw new Error("Preview changed or contains errors. Preview again.");
  await db.$transaction(async tx => {
    for (const day of new Set(preview.changes.map(c => c.day))) {
      await writeAttendance(tx, day, preview.changes.filter(c => c.day === day));
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
  return { updated: preview.changes.length };
}
