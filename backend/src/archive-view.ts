import { workspace } from "./workspace.js";
import { db } from "./dashboard.js";
import type { ArchivedSheet } from "./import-workbook.js";
import { indiaToday } from "./demo.js";
import { subscription } from "./subscriptions.js";

async function archive() {
  const record = await db.workbookArchive.findFirst({ where: { id: workspace().archiveId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
  if (!record) throw new Error("Run npm run workbook:import first.");
  return { ...record, sheets: record.sheets as unknown as ArchivedSheet[] };
}

export async function workspaceInfo() {
  const record = await db.workbookArchive.findFirst({ where: { id: workspace().archiveId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
  const billing = await subscription();
  return { month: record?.month ?? indiaToday().slice(0, 7), name: record?.name ?? "Company workspace", setupComplete: Boolean(record), subscriptionStatus: billing.status,
    contractorId: workspace().contractorId };
}

export function columnName(n: number) {
  let name = "";
  while (n > 0) { n--; name = String.fromCharCode(65 + n % 26) + name; n = Math.floor(n / 26); }
  return name;
}

export async function archivePage(sheetIndex: number, rowStart: number, columnStart: number) {
  const record = await archive();
  const sheet = record.sheets[sheetIndex];
  if (!sheet || !Number.isInteger(rowStart) || !Number.isInteger(columnStart) || rowStart < 1 || columnStart < 1)
    throw new Error("Invalid sheet or page.");
  const rowEnd = Math.min(sheet.rowCount, rowStart + 24);
  const columnEnd = Math.min(sheet.columnCount, columnStart + 11);
  const headerRow = sheet.name === "ATTEND" ? 6 : sheet.name === "Salary Calcu.Sheet" ? 5 : 1;
  const headers = sheet.rows.find(r => r.row === headerRow)?.cells ?? [];
  return {
    name: sheet.name, sheets: record.sheets.map(s => ({ name: s.name, rows: s.rowCount, columns: s.columnCount })),
    rowCount: sheet.rowCount, columnCount: sheet.columnCount, rowStart, rowEnd, columnStart, columnEnd,
    columns: Array.from({ length: Math.max(0, columnEnd - columnStart + 1) }, (_, i) => ({
      number: columnStart + i, name: columnName(columnStart + i),
      label: headers.find(c => c.column === columnStart + i)?.text || "",
    })),
    headerRow,
    rows: sheet.rows.filter(r => r.row >= rowStart && r.row <= rowEnd).map(r => ({
      row: r.row, cells: r.cells.filter(c => c.column >= columnStart && c.column <= columnEnd),
    })),
  };
}
