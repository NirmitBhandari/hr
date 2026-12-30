import type ExcelJS from "exceljs";

const supported = new Set(("IF IFERROR ROUND MIN MAX AND OR DATE YEAR MONTH DAY EOMONTH INDEX MATCH XLOOKUP VLOOKUP " +
  "SUM COUNT COUNTA ABS INT TRUNC ROUNDUP ROUNDDOWN FLOOR CEILING MOD POWER SQRT AVERAGE SUMIF SUMIFS " +
  "COUNTIF COUNTIFS SUMPRODUCT LEN TRIM LEFT RIGHT MID CONCATENATE ISNUMBER").split(" "));

export function excelFeatureReport(book: ExcelJS.Workbook) {
  const unknown = new Set<string>(), warnings = new Set<string>();
  let arrays = 0, tables = 0, formulas = 0, structured = 0;
  for (const sheet of book.worksheets) {
    tables += sheet.getTables().length;
    sheet.eachRow(row => row.eachCell(cell => {
      if (!cell.formula) return;
      formulas++;
      const value = cell.value;
      if (value && typeof value === "object" && "shareType" in value && value.shareType === "array") arrays++;
      const formula = cell.formula.replace(/"(?:[^"]|"")*"/g, "");
      if (/\[[^\]]+\]/.test(formula) && !/\[[^\]]+\][^!]+!/.test(formula)) structured++;
      for (const m of formula.matchAll(/\b(?:_xlfn\.(?:_xlws\.)?)?([A-Z_][A-Z0-9_.]*)\s*\(/gi)) {
        if (!supported.has(m[1].toUpperCase())) unknown.add(m[1].toUpperCase());
      }
    }));
  }
  if (arrays) warnings.add("Array formulas need review and cannot be recalculated by the built-in engine.");
  if (structured) warnings.add("Simple table column and current-row references are supported. Other table syntax requires review.");
  if (unknown.size) warnings.add("Functions outside the built-in engine: " + [...unknown].sort().join(", "));
  return { formulas, tables, arrayFormulas: arrays, structuredReferences: structured,
    definedNames: book.definedNames.model.length, warnings: [...warnings] };
}
