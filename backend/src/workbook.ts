import ExcelJS from "exceljs";
import { Decimal } from "decimal.js";

export function numeric(value: unknown): string | null {
  if (value && typeof value === "object" && "result" in value) {
    return numeric(value.result);
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const text = value.trim().replaceAll(",", "");
  if (text === "-") return "0";
  return /^-?\d+(\.\d+)?$/.test(text) ? text : null;
}

export function cellText(value: unknown): string {
  if (value && typeof value === "object") {
    if ("result" in value) return cellText(value.result);
    if ("text" in value) return String(value.text);
    return "";
  }
  return value == null ? "" : String(value).trim();
}

export function sumHours(hours: (number | null)[]): string {
  return hours.reduce<Decimal>((total, hour) => total.plus(hour ?? 0), new Decimal(0)).toFixed(2);
}

export function extraPay(rate: string, daysInMonth: number, hours: number): string {
  const amount = new Decimal(rate);
  const daily = amount.lt(1000) ? amount : amount.div(daysInMonth);
  return daily.div(8).mul(hours).toDecimalPlaces(2).toFixed(2);
}

export async function readWorkbook(path: string) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(path);
  const attendance = book.getWorksheet("ATTEND");
  const salary = book.getWorksheet("Salary Calcu.Sheet");
  if (!attendance || !salary) throw new Error("Expected ATTEND and Salary Calcu.Sheet sheets.");
  const workers = [];
  // The reference's main table ends before the additional working section at row 131.
  for (let row = 7; row <= Math.min(130, attendance.rowCount); row++) {
    const code = cellText(attendance.getCell(row, 2).value);
    const name = cellText(attendance.getCell(row, 8).value);
    const rate = numeric(attendance.getCell(row, 11).value);
    if (!code || !name || rate === null) continue;
    const hours = Array.from({ length: 31 }, (_, day) => {
      const value = numeric(attendance.getCell(row, 13 + day).value);
      return value === null ? null : Number(value);
    });
    const salaryRow = row - 1;
    const salaryCode = cellText(salary.getCell(salaryRow, 2).value);
    const matched = salaryCode === code;
    const money = (column: number) => matched ? numeric(salary.getCell(salaryRow, column).value) : null;
    const payable = money(25);
    const paid = money(27);
    workers.push({
      row, code, name, rate, hours,
      totalHours: sumHours(hours),
      salaryDays: money(13),
      overtimeHours: money(14),
      gross: money(20),
      pf: money(21),
      esi: money(22),
      netInHand: money(23),
      advances: money(24),
      payable,
      paid,
      balance: payable !== null && paid !== null ? new Decimal(payable).minus(paid).toFixed(2) : null,
    });
  }
  return workers;
}
