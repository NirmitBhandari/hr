import type { ArchivedSheet } from "./import-workbook.js";

// Resolve the overtime input from the payroll workbook instead of assuming a
// column. Its OT-hours header and linked formula identify the attendance cell.
function linkedColumn(pay: ArchivedSheet, payRow: number, headerRow: number, attendanceSheet: string, labelPattern: RegExp) {
  const data = pay.rows.find(row => row.row === payRow), headers = pay.rows.find(row => row.row === headerRow);
  for (const cell of data?.cells ?? []) {
    const label = headers?.cells.find(item => item.column === cell.column)?.text.trim() ?? "";
    if (!labelPattern.test(label) || !cell.formula) continue;
    const ref = /(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z_0-9. ]*))!\$?([A-Z]+)\$?\d+/i.exec(cell.formula);
    const sheet = (ref?.[1] ?? ref?.[2])?.replace(/''/g, "'").trim();
    if (sheet?.toLowerCase() === attendanceSheet.toLowerCase()) return ref![3].toUpperCase();
  }
  return null;
}
export const overtimeInputColumn = (pay: ArchivedSheet, payRow: number, headerRow: number, attendanceSheet: string) =>
  linkedColumn(pay, payRow, headerRow, attendanceSheet, /(?:\bot\b.*\bhrs?\b|overtime.*(?:hrs?|hours))/i);
export const salaryDaysInputColumn = (pay: ArchivedSheet, payRow: number, headerRow: number, attendanceSheet: string) =>
  linkedColumn(pay, payRow, headerRow, attendanceSheet, /salary\s*days?/i);
export const advanceInputColumn = (pay: ArchivedSheet, payRow: number, headerRow: number, attendanceSheet: string) =>
  linkedColumn(pay, payRow, headerRow, attendanceSheet, /\badv(?:ance)?\b|a\.?\s*chgrs?/i);
