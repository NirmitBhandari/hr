import { Prisma } from "@prisma/client";
import { ExcelCalculator } from "./excel-calculator.js";
import { numeric } from "./workbook.js";
import type { ArchivedSheet } from "./import-workbook.js";
import { workspace } from "./workspace.js";
import { advanceInputColumn, overtimeInputColumn, salaryDaysInputColumn } from "./excel-overtime.js";
import { partialDayLoss } from "./attendance-proration.js";

type Scope = { companyId: string; contractorId: string };
const amount = (v: unknown) => {
  const n = numeric(typeof v === "object" && v !== null && "toString" in v ? String(v) : v);
  if (n === null) throw new Error("Excel result is not numeric.");
  return new Prisma.Decimal(n);
};
function sourceCell(s: ArchivedSheet, row: number, col: number) {
  return s.rows.find(r => r.row === row)?.cells.find(c => c.column === col);
}
export async function excelPayroll(client: Prisma.TransactionClient, month: string, scope: Scope, archiveId = workspace().archiveId, reusable = false) {
  const archive = await client.workbookArchive.findFirst({ where: { id: archiveId, companyId: scope.companyId, contractorId: scope.contractorId } });
  if (!archive || (archive.month !== month && !reusable)) throw new Error("Upload a workbook or confirm template reuse.");
  const sheets = archive.sheets as unknown as ArchivedSheet[];
  const attend = sheets.find(s => s.name === "ATTEND"), salary = sheets.find(s => s.name === "Salary Calcu.Sheet");
  if (!attend || !salary) throw new Error("Required Excel sheets are missing.");
  const calc = new ExcelCalculator(sheets, new Map(), "strict");
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const workers = await client.worker.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId },
    orderBy: { workerCode: "asc" }, include: { attendance: { where: {
      day: { gte: new Date(month + "-01T00:00:00Z"), lt: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)) },
    }, select: { day: true, status: true, hours: true, overtimeHours: true } } } });
  const contractor = await client.contractor.findUniqueOrThrow({ where: { companyId_id: { companyId: scope.companyId, id: scope.contractorId } },
    select: { normalHours: true } });
  const rows = new Map<string, number>();
  const salaryRows = new Map<number, number>();
  for (const r of salary.rows) {
    const link = r.cells.find(c => c.column === 2)?.formula;
    const match = /^\+?\$?ATTEND!\$?B\$?(\d+)$/i.exec(link || "");
    if (!match) continue;
    const attendanceRow = Number(match[1]);
    if (attendanceRow < 7 || attendanceRow > 130) continue;
    if (salaryRows.has(attendanceRow)) throw new Error("Multiple salary rows link to attendance row " + attendanceRow + ".");
    salaryRows.set(attendanceRow, r.row);
  }
  for (let r = 7; r <= 130; r++) {
    const code = sourceCell(attend, r, 2)?.text.trim();
    if (code) { if (!rows.has(code)) rows.set(code, r); rows.set(code + "~" + r, r); }
  }
  const mapped = workers.map(w => ({ worker: w, row: rows.get(w.workerCode) }));
  // Validate the untouched source before applying any attendance changes.
  for (const { row } of mapped) {
    if (!row) continue;
    const salaryRow = salaryRows.get(row);
    if (!salaryRow) throw new Error("No linked salary row for attendance row " + row + ".");
    for (const [col, column] of [["T", 20], ["Y", 25]] as const) {
      const cell = sourceCell(salary, salaryRow, column);
      if (!cell?.formula || numeric(cell.value) === null) throw new Error("Missing source formula or cached result at " + col + salaryRow);
      const result = amount(calc.cell(salary.name, col + salaryRow));
      if (result.minus(numeric(cell.value)!).abs().gt("0.51"))
        throw new Error("Source formula differs from the saved Excel result at " + col + salaryRow + ". Review the workbook.");
    }
  }
  for (const { worker, row } of mapped) {
    if (!row) continue;
    if (archive.month !== month) {
      for (let d = 1; d <= 31; d++) calc.setCell(attend.name, columnLetter(12 + d) + row, null);
      const salaryRow = salaryRows.get(row);
      const advanceColumn = salaryRow ? advanceInputColumn(salary, salaryRow, 5, attend.name) : null;
      if (advanceColumn) calc.setCell(attend.name, advanceColumn + row, 0);
    }
    for (const a of worker.attendance) {
      const d = a.day.getUTCDate();
      if (d > days) continue;
      const col = 12 + d;
      const original = sourceCell(attend, row, col);
      const value = a.status === "PRESENT" ? a.hours?.toString() ?? null :
        a.status === "WEEKLY_REST" ? "SUN" : a.status === "HOLIDAY" ? "HLD" : null;
      // The workbook has no confirmed code for absence or leave.
      if (value === null) throw new Error("Confirm the Excel code for " + a.status + " before recalculating.");
      if (numeric(value) !== null) calc.setCell(attend.name, columnLetter(col) + row, Number(value));
      else calc.setCell(attend.name, columnLetter(col) + row, value);
      void original;
    }
    const salaryRow = salaryRows.get(row)!;
    const salaryDaysColumn = salaryDaysInputColumn(salary, salaryRow, 5, attend.name);
    if (salaryDaysColumn) {
      const excelDays = amount(calc.cell(attend.name, salaryDaysColumn + row));
      const lostDayUnits = partialDayLoss(worker.attendance, contractor.normalHours);
      calc.setCell(attend.name, salaryDaysColumn + row, Prisma.Decimal.max(excelDays.minus(lostDayUnits), 0).toNumber());
    }
    const otColumn = overtimeInputColumn(salary, salaryRow, 5, attend.name);
    if (otColumn && worker.attendance.some(a => a.overtimeHours !== null)) {
      const totalOvertime = worker.attendance.reduce((sum, a) => sum.plus(a.overtimeHours ?? 0), new Prisma.Decimal(0));
      calc.setCell(attend.name, otColumn + row, totalOvertime.toNumber());
    }
  }
  const results = mapped.map(({ worker, row }) => {
    const code = worker.workerCode, workerId = worker.id;
    try {
      if (!row) throw new Error("Worker has no source Excel row.");
      const salaryRow = salaryRows.get(row);
      if (!salaryRow) throw new Error("Worker has no linked salary row.");
      const gross = amount(calc.cell(salary.name, "T" + salaryRow)).toDecimalPlaces(2).toFixed(2);
      const net = amount(calc.cell(salary.name, "Y" + salaryRow)).toDecimalPlaces(2).toFixed(2);
      const sourceColumns = Array.from({ length: salary.columnCount }, (_, index) => {
        const column = columnLetter(index + 1), source = sourceCell(salary, salaryRow, index + 1);
        let label = "", value = "";
        try { label = String(calc.cell(salary.name, column + "5") ?? "").trim(); } catch { /* keep the source fallback */ }
        try { value = String(calc.cell(salary.name, column + salaryRow) ?? "").trim(); }
        catch { value = source?.text ?? ""; }
        return { column, label, value };
      }).filter(item => item.label || item.value);
      return { workerId, code, gross, net, error: null, variables: { sourceRow: String(salaryRow), source: "Excel formulas" }, sourceColumns };
    } catch (e) { return { workerId, code, gross: null, net: null, error: String(e) }; }
  });
  return results;
}
function columnLetter(n: number) {
  let s = "";
  while (n) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); }
  return s;
}
