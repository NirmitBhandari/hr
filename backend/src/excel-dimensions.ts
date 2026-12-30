import type ExcelJS from "exceljs";

// Excel's used range can extend thousands of rows through formatting alone.
// Count the last cell with a value or formula without changing cell addresses.
const extents = new WeakMap<ExcelJS.Worksheet, { rows: number; columns: number }>();
export function sheetExtent(sheet: ExcelJS.Worksheet) {
  const cached = extents.get(sheet);
  if (cached) return cached;
  let rows = 0, columns = 0;
  sheet.eachRow((row, rowNumber) => row.eachCell((cell, column) => {
    if (cell.value === null || cell.value === undefined) return;
    rows = Math.max(rows, rowNumber); columns = Math.max(columns, column);
  }));
  const result = { rows, columns };
  extents.set(sheet, result);
  return result;
}
