import ExcelJS from "exceljs";
import { Decimal } from "decimal.js";
import { validateMapping, columnNumber, type AttendanceMapping } from "./company-mapping.js";
import { cellText, numeric } from "./workbook.js";
import { evaluatePayFormula } from "./pay-formula.js";

type Input = { file: string; mapping: AttendanceMapping; grossFormula: string; netFormula: string;
  rateColumn: string; grossColumn: string; netColumn: string; normalHours: number; days: number; hourlyConfirmed: boolean };
export async function compareRule(input: Input) {
  if (!input.hourlyConfirmed || !Number.isFinite(input.normalHours) || input.normalHours <= 0 || input.normalHours > 24 ||
      !Number.isInteger(input.days) || input.days < 1 || input.days > 31) throw new Error("Confirm hourly pay and enter valid day counts.");
  if (typeof input.file !== "string" || input.file.length > 8_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.file))
    throw new Error("Invalid Excel file.");
  const m = validateMapping(input.mapping);
  const code = columnNumber(m.codeColumn), first = columnNumber(m.firstDayColumn);
  const rateCol = columnNumber(input.rateColumn.toUpperCase()), grossCol = columnNumber(input.grossColumn.toUpperCase()),
    netCol = columnNumber(input.netColumn.toUpperCase());
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(input.file, "base64") as unknown as ExcelJS.Buffer);
  const sheet = book.getWorksheet(m.sheet);
  if (!sheet || sheet.rowCount > 2000) throw new Error("Mapped sheet missing or too large.");
  const rows: { code: string; status: string; expectedGross?: string; actualGross?: string; expectedNet?: string; actualNet?: string }[] = [];
  for (let r = m.firstRow; r <= sheet.rowCount; r++) {
    const id = cellText(sheet.getCell(r, code).value);
    if (!id) continue;
    const value = (col: number) => numeric(sheet.getCell(r, col).value);
    const rate = value(rateCol), expectedGross = value(grossCol), expectedNet = value(netCol);
    if (rate === null || expectedGross === null || expectedNet === null) { rows.push({ code: id, status: "Missing cached rate or salary" }); continue; }
    let hours = new Decimal(0), days = 0, valid = true;
    for (let d = 0; d < input.days; d++) {
      const cell = sheet.getCell(r, first + d), n = numeric(cell.value), label = cellText(cell.value).toUpperCase();
      if (n !== null) {
        if (Number(n) < 0 || Number(n) > 24) { valid = false; break; }
        hours = hours.plus(n); days++;
      } else if (label && ![m.restLabel, m.holidayLabel].includes(label)) { valid = false; break; }
      else if (cell.type === ExcelJS.ValueType.Formula) { valid = false; break; }
    }
    if (!valid) { rows.push({ code: id, status: "Unrecognized attendance" }); continue; }
    const vars = { HOURS: hours.toString(), RATE: rate, DAYS: String(days), NORMAL_HOURS: String(input.normalHours),
      BASE: hours.mul(rate).toString() };
    try {
      const gross = evaluatePayFormula(input.grossFormula, vars);
      const net = evaluatePayFormula(input.netFormula, { ...vars, GROSS: gross });
      const match = new Decimal(gross).eq(expectedGross) && new Decimal(net).eq(expectedNet);
      rows.push({ code: id, status: match ? "Match" : "Mismatch", expectedGross, actualGross: gross, expectedNet, actualNet: net });
    } catch { rows.push({ code: id, status: "Formula error" }); }
  }
  return { total: rows.length, matches: rows.filter(r => r.status === "Match").length, rows: rows.slice(0, 200) };
}
