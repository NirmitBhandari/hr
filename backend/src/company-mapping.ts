import { workspace } from "./workspace.js";
import { db } from "./dashboard.js";

export type AttendanceMapping = { sheet: string; firstRow: number; codeColumn: string; firstDayColumn: string;
  restLabel: string; holidayLabel: string };
export const defaultMapping: AttendanceMapping = { sheet: "ATTEND", firstRow: 7, codeColumn: "B",
  firstDayColumn: "M", restLabel: "SUN", holidayLabel: "HLD" };
export function columnNumber(s: string) {
  if (!/^[A-Z]{1,2}$/.test(s)) throw new Error("Use a column letter from A to ZZ.");
  return [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
}
export function validateMapping(input: AttendanceMapping): AttendanceMapping {
  const m = { sheet: String(input.sheet || "").trim(), firstRow: Number(input.firstRow),
    codeColumn: String(input.codeColumn || "").trim().toUpperCase(),
    firstDayColumn: String(input.firstDayColumn || "").trim().toUpperCase(),
    restLabel: String(input.restLabel || "").trim().toUpperCase(),
    holidayLabel: String(input.holidayLabel || "").trim().toUpperCase() };
  if (!m.sheet || m.sheet.length > 31 || !Number.isInteger(m.firstRow) || m.firstRow < 1 || m.firstRow > 2000 ||
      (m.restLabel && m.restLabel === m.holidayLabel) ||
      m.restLabel.length > 30 || m.holidayLabel.length > 30) throw new Error("Invalid attendance mapping.");
  const code = columnNumber(m.codeColumn), first = columnNumber(m.firstDayColumn);
  if (first + 30 > 702 || (code >= first && code <= first + 30)) throw new Error("Daily columns must fit before ZZ and exclude the worker code.");
  return m;
}
export async function getMapping() {
  const row = await db.columnMapping.findUnique({ where: { companyId_name: { companyId: workspace().companyId, name: "Active attendance " + workspace().contractorId } } });
  return row ? validateMapping(row.mapping as AttendanceMapping) : defaultMapping;
}
export async function saveMapping(input: AttendanceMapping, actorId: string) {
  const mapping = validateMapping(input);
  await db.$transaction(async tx => {
    const key = { companyId_name: { companyId: workspace().companyId, name: "Active attendance " + workspace().contractorId } };
    const before = await tx.columnMapping.findUnique({ where: key });
    const after = await tx.columnMapping.upsert({ where: key, create: {
      companyId: workspace().companyId, name: key.companyId_name.name, mapping,
    }, update: { mapping } });
    await tx.auditEvent.create({ data: { companyId: workspace().companyId, actorId, entity: "ColumnMapping",
      entityId: after.id, action: before ? "UPDATE" : "CREATE", before: before?.mapping ?? undefined,
      after: mapping, reason: "Company attendance mapping reviewed" } });
  });
  return mapping;
}
