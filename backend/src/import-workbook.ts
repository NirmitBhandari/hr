import "dotenv/config";
import ExcelJS from "exceljs";
import { Prisma, PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { cellText, numeric } from "./workbook.js";
import { dateOnly } from "./demo.js";
import { ARCHIVE_ID, COMPANY_ID, CONTRACTOR_ID } from "./workspace.js";

export type ArchivedCell = { column: number; value: unknown; formula?: string; text: string };
export type ArchivedSheet = {
  name: string; rowCount: number; columnCount: number;
  rows: { row: number; cells: ArchivedCell[] }[];
};

export function archiveSheet(sheet: ExcelJS.Worksheet): ArchivedSheet {
  const rows: ArchivedSheet["rows"] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const cells: ArchivedCell[] = [];
    sheet.getRow(r).eachCell({ includeEmpty: false }, (cell, column) => {
      let formula: string | undefined;
      if (cell.type === ExcelJS.ValueType.Formula) formula = cell.formula;
      cells.push({ column, value: cell.value, ...(formula ? { formula } : {}), text: cell.text });
    });
    rows.push({ row: r, cells });
  }
  return { name: sheet.name, rowCount: sheet.rowCount, columnCount: sheet.columnCount, rows };
}

export async function importWorkbook(db: PrismaClient, path: string, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Use YYYY-MM for EXCEL_MONTH.");
  const existing = await db.workbookArchive.findUnique({ where: { id: ARCHIVE_ID } });
  if (existing) return { alreadyImported: true, workers: 0 };
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(path);
  const attend = book.getWorksheet("ATTEND");
  const salary = book.getWorksheet("Salary Calcu.Sheet");
  if (!attend || !salary) throw new Error("Expected ATTEND and Salary Calcu.Sheet.");
  const sheets = book.worksheets.map(archiveSheet);
  const start = dateOnly(month + "-01");
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const days = end.getUTCDate();
  let count = 0;
  await db.$transaction(async tx => {
    await tx.company.create({ data: { id: COMPANY_ID, name: "Alco workbook company", state: "Punjab", sector: "Unconfirmed" } });
    await tx.contractor.create({ data: {
      id: CONTRACTOR_ID, companyId: COMPANY_ID, name: "Alco workbook contractor", normalHours: 8,
    } });
    await tx.workbookArchive.create({ data: {
      id: ARCHIVE_ID, companyId: COMPANY_ID, name: "October attendance and salary workbook",
      month, sheets: JSON.parse(JSON.stringify(sheets)) as Prisma.InputJsonValue,
    } });
    const rule = await tx.payRule.create({ data: {
      companyId: COMPANY_ID, name: "Excel source snapshot", startsOn: start,
      settings: { normalHours: 8, status: "SOURCE_SNAPSHOT" }, reason: "Imported workbook results",
    } });
    const payroll = await tx.payroll.create({ data: {
      companyId: COMPANY_ID, contractorId: CONTRACTOR_ID, payRuleId: rule.id,
      periodStart: start, periodEnd: end, status: "DRAFT",
    } });
    const used = new Set<string>();
    for (let r = 7; r <= Math.min(130, attend.rowCount); r++) {
      const code = cellText(attend.getCell(r, 2).value);
      const name = cellText(attend.getCell(r, 8).value);
      const rate = numeric(attend.getCell(r, 11).value);
      if (!code || !name) continue;
      const uniqueCode = used.has(code) ? `${code}~${r}` : code;
      used.add(uniqueCode);
      const worker = await tx.worker.create({ data: {
        companyId: COMPANY_ID, contractorId: CONTRACTOR_ID, workerCode: uniqueCode, name,
        reference: cellText(attend.getCell(r, 3).value) || null,
        gender: cellText(attend.getCell(r, 10).value) || null,
      } });
      count++;
      if (rate !== null && Number(rate) > 0) await tx.workerRate.create({ data: {
        companyId: COMPANY_ID, workerId: worker.id, startsOn: start, amount: rate,
        basis: Number(rate) < 1000 ? "DAILY" : "MONTHLY",
        reason: "Excel threshold interpretation; pay basis requires review",
      } });
      const attendance: Prisma.AttendanceCreateManyInput[] = [];
      for (let d = 1; d <= days; d++) {
        const value = attend.getCell(r, 12 + d).value;
        const hours = numeric(value);
        const label = cellText(value).toUpperCase();
        const status = hours !== null ? "PRESENT" : label === "SUN" ? "WEEKLY_REST" : label === "HLD" ? "HOLIDAY" : null;
        if (status) attendance.push({
          companyId: COMPANY_ID, workerId: worker.id,
          day: dateOnly(`${month}-${String(d).padStart(2, "0")}`), status,
          hours: hours !== null && Number(hours) >= 0 && Number(hours) <= 24 ? hours : null,
        });
      }
      if (attendance.length) await tx.attendance.createMany({ data: attendance });
      const sr = r - 1;
      if (cellText(salary.getCell(sr, 2).value) !== code) continue;
      const at = (c: number) => numeric(salary.getCell(sr, c).value);
      const gross = at(20), net = at(25);
      if (gross === null || net === null) continue;
      const breakdown = Object.fromEntries(Array.from({ length: 13 }, (_, i) => {
        const col = i + 13;
        return [String.fromCharCode(64 + col), at(col)];
      }));
      await tx.payrollLine.create({ data: {
        companyId: COMPANY_ID, payrollId: payroll.id, workerId: worker.id,
        salaryDays: at(13) ?? "0", overtimeHours: at(14) ?? "0", gross, net,
        deductions: new Prisma.Decimal(gross).minus(net),
        breakdown: { sourceRow: sr, source: "Excel cached values", columns: breakdown },
      } });
    }
  }, { timeout: 120000, maxWait: 15000 });
  return { alreadyImported: false, workers: count, sheets: sheets.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.EXCEL_PATH) throw new Error("Set EXCEL_PATH in .env.");
  const db = new PrismaClient();
  try { console.log(await importWorkbook(db, process.env.EXCEL_PATH, process.env.EXCEL_MONTH || "2026-10")); }
  finally { await db.$disconnect(); }
}
