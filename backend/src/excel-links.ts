import { Prisma } from "@prisma/client";
import { db } from "./dashboard.js";
import { workspace } from "./workspace.js";
import { linkedSheets, type LinkedFile } from "./company-excel-setup.js";
import { excelPayroll } from "./excel-payroll.js";
import type { ArchivedSheet } from "./import-workbook.js";

export async function legacyLinkInfo() {
  const scope = workspace();
  const source = await db.workbookArchive.findFirst({ where: { id: scope.archiveId, companyId: scope.companyId, contractorId: scope.contractorId } });
  const sheets = source?.sheets as unknown as ArchivedSheet[] | undefined;
  if (!sheets?.some(s => s.name === "ATTEND") || !sheets.some(s => s.name === "Salary Calcu.Sheet"))
    return { available: false, ids: [] };
  const ids = new Set<string>();
  for (const s of sheets.filter(s => !s.name.startsWith("__link_")))
    for (const r of s.rows) for (const c of r.cells)
      for (const m of (c.formula || "").matchAll(/\[([^\]]+)\]/g)) ids.add(m[1]);
  return { available: true, ids: [...ids] };
}
export async function attachLegacyLinks(links: LinkedFile[], reviewed: boolean, actorId: string) {
  if (!reviewed || !links?.length || links.some(l => !l.file)) throw new Error("Upload and confirm the linked workbooks.");
  const scope = workspace(), info = await legacyLinkInfo();
  if (!info.available) throw new Error("This is not the reference workbook layout.");
  const source = await db.workbookArchive.findFirstOrThrow({ where: { id: scope.archiveId, companyId: scope.companyId, contractorId: scope.contractorId } });
  const original = (source.sheets as unknown as ArchivedSheet[]).filter(s => !s.name.startsWith("__link_"));
  const sheets = [...original, ...await linkedSheets(links)];
  return db.$transaction(async tx => {
    const archive = await tx.workbookArchive.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId, month: source.month,
      name: source.name + " with linked workbooks", sheets: JSON.parse(JSON.stringify(sheets)) as Prisma.InputJsonValue } });
    const results = await excelPayroll(tx, source.month, scope, archive.id);
    if (!results.length || results.some(r => r.error)) throw new Error("Linked workbook calculation failed.");
    await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "WorkbookArchive",
      entityId: archive.id, action: "LINK", before: { archiveId: source.id }, after: { archiveId: archive.id },
      reason: "Reviewed linked Excel workbooks" } });
    return { id: archive.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
}
