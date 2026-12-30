import ExcelJS from "exceljs";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { db, monthBounds } from "./dashboard.js";
import { workspace } from "./workspace.js";
import { archiveSheet, archiveWorkbook, type ArchivedSheet } from "./import-workbook.js";
import { ExcelCalculator, matchesSavedExcel } from "./excel-calculator.js";
import { cellText, numeric } from "./workbook.js";
import { columnNumber } from "./company-mapping.js";
import { excelFeatureReport } from "./excel-features.js";
import { sheetExtent } from "./excel-dimensions.js";
import { assertCapacity } from "./subscriptions.js";
import { markPayrollForReview } from "./payroll-review.js";
import { validateAdvanceAllocations } from "./advance-evidence.js";
import { requireWageReview } from "./wage-review.js";
import { advanceInputColumn, overtimeInputColumn, salaryDaysInputColumn } from "./excel-overtime.js";
import { partialDayLoss } from "./attendance-proration.js";

export type ExcelMapping = {
  attendanceSheet: string; firstRow: number; codeColumn: string; nameColumn: string;
  firstDayColumn: string; days: number; restLabel: string; holidayLabel: string;
  capacity?: number;
  paySheet: string; payFirstRow: number; payCodeColumn: string; grossColumn: string; netColumn: string;
  identityMode?: "CODE_NAME"; payNameColumn?: string; lastRow?: number; payLastRow?: number; sourceHeaderSignature?: string;
  dailyRateColumn?: string; formulaOverrides?: Record<string, string>;
};
export type LinkedFile = { id: string; file: string };
const aliases: Record<string, RegExp> = {
  code: /^(worker\s*(id|code|no\.?|number)|employee\s*(id|code|no\.?|number)|emp\.?\s*(id|code|no\.?)|code(?:\s*no\.?)?|id)$/i,
  name: /^(worker\s*name|employee\s*name|empl?\.?\s*name|name|name of (worker|employee))$/i,
  gross: /^(gross|gross (pay|salary|earnings)|total earnings|total\s+payable)$/i,
  net: /^(net|net (pay|salary|in hand)|payable|net payable|amount payable)$/i,
};
export async function companyExcelProfile() {
  const scope = workspace();
  const rule = await db.payRule.findFirst({ where: { companyId: scope.companyId, contractorId: scope.contractorId,
    name: { startsWith: "Reviewed Excel template " } }, orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }],
    select: { settings: true, startsOn: true } });
  if (!rule) return null;
  const settings = rule.settings as { mapping?: ExcelMapping; archiveId?: string };
  return settings.mapping ? { mapping: settings.mapping, startsOn: rule.startsOn.toISOString().slice(0, 10) } : null;
}
function letter(n: number) {
  let s = ""; while (n) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s;
}
function dayHeading(value: unknown): number | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getUTCDate();
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 31) return value;
  const match = /^(?:day\s*)?(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:\s*[-/., ]|$)/i.exec(cellText(value).trim());
  return match ? Number(match[1]) : null;
}
async function read(file: string) {
  if (typeof file !== "string" || file.length > 8_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file))
    throw new Error("Upload an .xlsx file under 6 MB.");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(file, "base64") as unknown as ExcelJS.Buffer);
  if (!book.worksheets.length || book.worksheets.length > 20) throw new Error("Use a workbook with 1–20 sheets.");
  for (const sheet of book.worksheets) {
    const { rows, columns } = sheetExtent(sheet), limit = 10000;
    if (rows > limit || columns > 500)
      throw new Error(`Sheet "${sheet.name}" has data through row ${rows} and column ${columns}. The limit is ${limit} rows and 500 columns.`);
  }
  return book;
}
export async function linkedSheets(links: LinkedFile[] = [], sourceSize = 0): Promise<ArchivedSheet[]> {
  if (!Array.isArray(links) || links.length > 3 ||
      links.some(l => !l || !/^[A-Za-z0-9_. -]{1,80}$/.test(l.id) || typeof l.file !== "string") ||
      new Set(links.map(l => l.id)).size !== links.length ||
      links.reduce((n, l) => n + l.file.length, sourceSize) > 8_000_000)
    throw new Error("Use up to three linked workbooks, with a combined size under 6 MB.");
  const out: ArchivedSheet[] = [];
  for (const link of links) {
    const book = await read(link.file), names = new Map(book.worksheets.map(s => [s.name.toLowerCase(), s.name]));
    const prefix = "__link_" + link.id + "__";
    for (const sheet of book.worksheets) {
      const archived = archiveSheet(sheet);
      archived.name = prefix + sheet.name;
      for (const row of archived.rows) for (const cell of row.cells) {
        if (!cell.formula) continue;
        cell.formula = cell.formula.replace(/(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z_0-9.]*))!/g, (all, quoted, plain) => {
          const name = (quoted || plain).replace(/''/g, "'");
          const canonical = names.get(name.toLowerCase());
          return canonical ? "'" + (prefix + canonical).replace(/'/g, "''") + "'!" : all;
        });
      }
      out.push(archived);
    }
  }
  return out;
}
export async function inspectCompanyExcel(file: string, month: string) {
  const { start, end } = monthBounds(month);
  const book = await read(file);
  const externalIds = new Set<string>();
  const sheets = book.worksheets.map(s => {
    const headers: { row: number; column: string; text: string }[] = [];
    let formulas = 0;
    s.eachRow((r, i) => r.eachCell((c, n) => {
      if (c.type === ExcelJS.ValueType.Formula) {
        formulas++;
        for (const match of (c.formula || "").matchAll(/\[([^\]]+)\][^!]+!/g)) externalIds.add(match[1]);
      }
      if (i <= 15 && c.type !== ExcelJS.ValueType.Formula && c.text.trim().length < 60 && c.text.trim())
        headers.push({ row: i, column: letter(n), text: c.text.trim() });
    }));
    const extent = sheetExtent(s);
    return { name: s.name, ...extent, formulas, headers };
  });
  const find = (s: typeof sheets[number], key: string) => s.headers.find(h => aliases[key].test(h.text));
  const attendance = sheets.find(s => find(s, "name") && find(s, "code"));
  const pay = sheets.find(s => find(s, "gross") && find(s, "net"));
  const code = attendance && find(attendance, "code"), name = attendance && find(attendance, "name");
  const gross = pay && find(pay, "gross"), net = pay &&
    (pay.headers.find(h => /^net\s+payable$/i.test(h.text)) ?? find(pay, "net")), payCode = pay && find(pay, "code");
  const mapping: ExcelMapping = {
    attendanceSheet: attendance?.name ?? sheets[0].name, firstRow: Math.max(code?.row ?? 1, name?.row ?? 1) + 1,
    codeColumn: code?.column ?? "", nameColumn: name?.column ?? "", firstDayColumn: "",
    days: Math.round((end.getTime() - start.getTime()) / 86400000), restLabel: "", holidayLabel: "",
    paySheet: pay?.name ?? sheets[0].name, payFirstRow: Math.max(gross?.row ?? 1, net?.row ?? 1, payCode?.row ?? 1) + 1,
    payCodeColumn: payCode?.column ?? "", grossColumn: gross?.column ?? "", netColumn: net?.column ?? "",
  };
  const payName = pay && find(pay, "name");
  const daily = pay?.headers.find(h => h.row === mapping.payFirstRow - 1 && /^(per\s*day|daily\s*(rate|wage|salary)|day\s*rate)$/i.test(h.text));
  if (daily) mapping.dailyRateColumn = daily.column;
  // The supplied Alco workbook contains a separate working section after the main table.
  if (attendance?.name === "ATTEND" && pay?.name === "Salary Calcu.Sheet" &&
      code?.column === "B" && name?.column === "H" && mapping.firstRow === 7 && mapping.payFirstRow === 6) {
    mapping.lastRow = 130; mapping.payLastRow = 129;
  }
  if (attendance && payName && code && name) {
    const sheet = book.getWorksheet(attendance.name)!;
    const seenCodes = new Set<string>(), seenPairs = new Set<string>();
    let duplicate = false, ambiguous = false;
    for (let r = mapping.firstRow; r <= (mapping.lastRow ?? sheetExtent(sheet).rows); r++) {
      const id = cellText(sheet.getCell(r, columnNumber(code.column)).value);
      const person = cellText(sheet.getCell(r, columnNumber(name.column)).value).toLowerCase().trim();
      if (!id || !person) continue;
      const pair = JSON.stringify([id, person]);
      if (seenCodes.has(id)) duplicate = true;
      if (seenPairs.has(pair)) ambiguous = true;
      seenCodes.add(id); seenPairs.add(pair);
    }
    if (duplicate && !ambiguous) { mapping.identityMode = "CODE_NAME"; mapping.payNameColumn = payName.column; }
  }
  if (attendance) {
    const sheet = book.getWorksheet(attendance.name)!;
    for (let c = 1; c < sheetExtent(sheet).columns; c++) {
      const h = sheet.getCell(mapping.firstRow - 1, c).value;
      const next = sheet.getCell(mapping.firstRow - 1, c + 1).value;
      if (dayHeading(h) === 1 && dayHeading(next) === 2) { mapping.firstDayColumn = letter(c); break; }
    }
    if (mapping.firstDayColumn) {
      const first = columnNumber(mapping.firstDayColumn);
      for (let r = mapping.firstRow; r <= sheetExtent(sheet).rows; r++) for (let c = first; c < first + mapping.days; c++) {
        const label = cellText(sheet.getCell(r, c).value).toUpperCase();
        if (label === "SUN") mapping.restLabel = label;
        if (label === "HLD") mapping.holidayLabel = label;
      }
    }
  }
  const headerAt = (sheetName: string, row: number, col: string) =>
    book.getWorksheet(sheetName)?.getCell(row, columnNumber(col)).text.trim().toLowerCase() ?? "";
  mapping.sourceHeaderSignature = createHash("sha256").update(JSON.stringify([
    mapping.attendanceSheet, mapping.firstRow, mapping.codeColumn, mapping.nameColumn, mapping.firstDayColumn,
    mapping.paySheet, mapping.payFirstRow, mapping.payCodeColumn, mapping.grossColumn, mapping.netColumn,
    headerAt(mapping.attendanceSheet, mapping.firstRow - 1, mapping.codeColumn || "A"),
    headerAt(mapping.attendanceSheet, mapping.firstRow - 1, mapping.nameColumn || "A"),
    headerAt(mapping.attendanceSheet, mapping.firstRow - 1, mapping.firstDayColumn || "A"),
    headerAt(mapping.paySheet, mapping.payFirstRow - 1, mapping.payCodeColumn || "A"),
    headerAt(mapping.paySheet, mapping.payFirstRow - 1, mapping.grossColumn || "A"),
    headerAt(mapping.paySheet, mapping.payFirstRow - 1, mapping.netColumn || "A"),
  ])).digest("hex");
  return { sheets, mapping, externalIds: [...externalIds], features: excelFeatureReport(book) };
}
export async function inspectWorkspaceExcel(file: string, month: string) {
  const result = await inspectCompanyExcel(file, month);
  const previous = await db.payRule.findFirst({ where: { companyId: workspace().companyId, contractorId: workspace().contractorId, name: { startsWith: "Reviewed Excel template" } },
    orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }] });
  const mapping = (previous?.settings as { mapping?: ExcelMapping } | undefined)?.mapping;
  if (mapping?.sourceHeaderSignature && mapping.sourceHeaderSignature === result.mapping.sourceHeaderSignature)
    return { ...result, mapping: { ...mapping, days: result.mapping.days } };
  return result;
}

type RosterMapping = { sheet: string; firstRow: number; nameColumn: string; codeColumn?: string };
async function rosterPlan(file: string, mapping: RosterMapping, client: Prisma.TransactionClient) {
  const book = await read(file), sheet = book.getWorksheet(mapping.sheet);
  if (!sheet || !Number.isInteger(mapping.firstRow) || mapping.firstRow < 1 || mapping.firstRow > 10000)
    throw new Error("Choose a worksheet and first worker row.");
  const nameCol = columnNumber(mapping.nameColumn), codeCol = mapping.codeColumn ? columnNumber(mapping.codeColumn) : null;
  if (nameCol === codeCol) throw new Error("Choose separate name and ID columns.");
  const scope = workspace(), existing = await client.worker.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId },
    select: { id: true, workerCode: true, name: true }, orderBy: { workerCode: "asc" } });
  const used = new Set(existing.map(w => normalizeCode(w.workerCode)));
  const reserved = new Set<string>(), nameCounts = new Map<string, number>();
  for (let row = mapping.firstRow; row <= sheetExtent(sheet).rows; row++) {
    const name = cellText(sheet.getCell(row, nameCol).value).trim().toLowerCase();
    const code = codeCol ? cellText(sheet.getCell(row, codeCol).value).trim() : "";
    if (name) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    if (code) reserved.add(normalizeCode(code));
  }
  let next = Math.max(0, ...existing.map(w => /^W-(\d+)$/i.exec(w.workerCode)).map(m => m ? Number(m[1]) : 0)) + 1;
  const seen = new Set<string>(), rows: { row: number; code: string; name: string; action: "CREATE" | "EXISTING" }[] = [], errors: string[] = [];
  for (let row = mapping.firstRow; row <= sheetExtent(sheet).rows; row++) {
    const name = cellText(sheet.getCell(row, nameCol).value).trim();
    const supplied = codeCol ? cellText(sheet.getCell(row, codeCol).value).trim() : "";
    if (!name && !supplied) continue;
    if (!name || name.length > 150 || supplied.length > 100) { errors.push(`Row ${row} needs a valid worker name and ID.`); continue; }
    const sameName = existing.filter(w => w.name.trim().toLowerCase() === name.toLowerCase());
    let code = supplied;
    if (!code && (nameCounts.get(name.toLowerCase()) ?? 0) > 1) {
      errors.push(`Row ${row} repeats a name without an ID. Supply distinct worker IDs.`); continue;
    }
    if (!code && sameName.length === 1) code = sameName[0].workerCode;
    else if (!code && sameName.length > 1) { errors.push(`Row ${row} matches multiple workers. Supply an ID.`); continue; }
    if (!code) { do { code = `W-${next++}`; } while (used.has(normalizeCode(code)) || reserved.has(normalizeCode(code))); }
    const key = normalizeCode(code);
    if (seen.has(key)) { errors.push(`Row ${row} repeats a worker ID.`); continue; }
    seen.add(key); used.add(key);
    const match = existing.find(w => normalizeCode(w.workerCode) === key);
    if (match && match.name.trim().toLowerCase() !== name.toLowerCase()) { errors.push(`Row ${row} has an ID assigned to a different name.`); continue; }
    rows.push({ row, code: match?.workerCode ?? code, name, action: match ? "EXISTING" : "CREATE" });
  }
  if (!rows.length) errors.push("No worker rows found.");
  const fingerprint = createHash("sha256").update(file).update(JSON.stringify({ mapping, existing, rows })).digest("hex");
  return { rows, errors, fingerprint };
}
export async function previewRoster(file: string, mapping: RosterMapping) { return rosterPlan(file, mapping, db); }
export async function importRoster(file: string, mapping: RosterMapping, fingerprint: string, actorId: string) {
  const scope = workspace();
  return db.$transaction(async tx => {
    const plan = await rosterPlan(file, mapping, tx);
    if (plan.fingerprint !== fingerprint || plan.errors.length) throw new Error("Worker list changed or contains errors. Preview it again.");
    const fresh = plan.rows.filter(r => r.action === "CREATE");
    await assertCapacity(tx, scope.companyId, "workers", fresh.length);
    for (const r of fresh) await tx.worker.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId,
      workerCode: r.code, name: r.name } });
    await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "WorkerRoster", entityId: scope.contractorId,
      action: "IMPORT", after: { created: fresh.length, existing: plan.rows.length - fresh.length }, reason: "Reviewed worker list import" } });
    return { created: fresh.length, existing: plan.rows.length - fresh.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 30000, timeout: 600000 });
}
function validate(m: ExcelMapping, book: ExcelJS.Workbook, month: string) {
  const { start, end } = monthBounds(month);
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  const capacity = m?.capacity ?? days;
  if (!m || m.days !== days || !Number.isInteger(m.firstRow) || !Number.isInteger(m.payFirstRow) ||
      m.firstRow < 1 || m.payFirstRow < 1 || !Number.isInteger(capacity) || capacity < days || capacity > 31 ||
      !book.getWorksheet(m.attendanceSheet) || !book.getWorksheet(m.paySheet))
    throw new Error("Choose valid sheets, first rows and the number of days in the selected month.");
  for (const col of [m.codeColumn, m.nameColumn, m.firstDayColumn, m.payCodeColumn, m.grossColumn, m.netColumn]) columnNumber(col);
  if (m.identityMode && (m.identityMode !== "CODE_NAME" || !m.payNameColumn)) throw new Error("Choose a payroll name column.");
  if (m.payNameColumn) columnNumber(m.payNameColumn);
  if (m.dailyRateColumn) columnNumber(m.dailyRateColumn);
  const formulaOverrides = m.formulaOverrides ?? {};
  if (!formulaOverrides || typeof formulaOverrides !== "object" || Array.isArray(formulaOverrides) || Object.keys(formulaOverrides).length > 500)
    throw new Error("Formula corrections must be a valid list of at most 500 Excel cells.");
  for (const [reference, formula] of Object.entries(formulaOverrides)) {
    const bang = reference.lastIndexOf("!");
    if (bang < 1 || !/^[A-Z]{1,3}\d{1,7}$/i.test(reference.slice(bang + 1)) || typeof formula !== "string" ||
        formula.length > 4096 || !formula.trim().startsWith("="))
      throw new Error("Each formula correction needs a sheet, cell address and Excel formula beginning with =.");
  }
  if ((m.lastRow !== undefined && (!Number.isInteger(m.lastRow) || m.lastRow < m.firstRow || m.lastRow > 10000)) ||
      (m.payLastRow !== undefined && (!Number.isInteger(m.payLastRow) || m.payLastRow < m.payFirstRow || m.payLastRow > 10000)))
    throw new Error("Choose valid last rows.");
  if (columnNumber(m.firstDayColumn) + capacity - 1 > 702 || m.grossColumn === m.netColumn ||
      columnNumber(m.codeColumn) >= columnNumber(m.firstDayColumn) && columnNumber(m.codeColumn) < columnNumber(m.firstDayColumn) + capacity ||
      columnNumber(m.nameColumn) >= columnNumber(m.firstDayColumn) && columnNumber(m.nameColumn) < columnNumber(m.firstDayColumn) + capacity)
    throw new Error("Mapped columns overlap.");
}
type SourceWorker = { code: string; sourceCode: string; name: string; row: number; payRow: number;
  attendance: { day: number; status: "PRESENT" | "WEEKLY_REST" | "HOLIDAY"; hours: string }[];
  gross: string; net: string; dailyRate: string | null;
  attendanceColumns: { column: string; label: string; value: string }[];
  sourceColumns: { column: string; label: string; value: string }[] };
type UnmatchedPayroll = { row: number; code: string; name: string; reason: string; gross: string | null; net: string | null };
type FormulaIssue = { workerCode: string; sheet: string; cell: string; row: number; column: string; formula: string; message: string };
function normalizeCode(code: string) {
  const clean = code.trim();
  return /^\d+(?:\.0+)?$/.test(clean) ? clean.replace(/\.0+$/, "").replace(/^0+(?=\d)/, "") : clean.toLowerCase();
}
const personKey = (code: string, name: string) => JSON.stringify([normalizeCode(code), name.trim().toLowerCase()]);
function findExistingWorker<T extends { id: string; workerCode: string; name: string }>(workers: T[], source: SourceWorker, byName: boolean) {
  return workers.find(w => w.workerCode === source.code) ?? (byName ? workers.find(w =>
    (w.workerCode === source.sourceCode || w.workerCode.startsWith(source.sourceCode + "~")) &&
    w.name.trim().toLowerCase() === source.name.trim().toLowerCase()) : undefined);
}
function storedCode(code: string, name: string, counts: Map<string, number>, byName: boolean) {
  if (!byName || (counts.get(code) ?? 0) < 2) return code;
  return code + "~" + createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 12);
}
function analyse(book: ExcelJS.Workbook, mapping: ExcelMapping, month: string, links: ArchivedSheet[] = []) {
  validate(mapping, book, month);
  if (book.worksheets.some(s => s.name.startsWith("__link_"))) throw new Error("Source sheet names cannot start with __link_.");
  const sheets = [...archiveWorkbook(book), ...links], calc = new ExcelCalculator(sheets, new Map(), "strict",
    new Map(Object.entries(mapping.formulaOverrides ?? {})));
  const a = book.getWorksheet(mapping.attendanceSheet)!, p = book.getWorksheet(mapping.paySheet)!;
  const errors: string[] = [], formulaIssues: FormulaIssue[] = [], workers: SourceWorker[] = [], payRows = new Map<string, number>();
  const unmatchedPayroll: UnmatchedPayroll[] = [];
  const get = (s: ExcelJS.Worksheet, r: number, col: string) => String(calc.cell(s.name, col + r) ?? "").trim();
  const byName = mapping.identityMode === "CODE_NAME", counts = new Map<string, number>();
  const attendanceNamesById = new Map<string, { code: string; name: string }[]>();
  const last = Math.min(mapping.lastRow ?? sheetExtent(a).rows, sheetExtent(a).rows);
  for (let r = mapping.firstRow; r <= last; r++) {
    const id = cellText(a.getCell(r, columnNumber(mapping.codeColumn)).value);
    const name = cellText(a.getCell(r, columnNumber(mapping.nameColumn)).value);
    if (id && name) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      const matches = attendanceNamesById.get(normalizeCode(id)) ?? [];
      matches.push({ code: id, name }); attendanceNamesById.set(normalizeCode(id), matches);
    }
  }
  const savedPayValue = (row: number, col: string) => { try { return numeric(get(p, row, col)); } catch { return null; } };
  for (let r = mapping.payFirstRow; r <= Math.min(mapping.payLastRow ?? sheetExtent(p).rows, sheetExtent(p).rows); r++) {
    let code = "";
    try { code = get(p, r, mapping.payCodeColumn); }
    catch { errors.push("Cannot evaluate payroll code at row " + r + "."); continue; }
    if (!code) continue;
    let payName = "";
    if (byName) {
      try { payName = get(p, r, mapping.payNameColumn!); }
      catch { unmatchedPayroll.push({ row: r, code, name: "", reason: "Could not read payroll worker name.",
        gross: savedPayValue(r, mapping.grossColumn), net: savedPayValue(r, mapping.netColumn) }); continue; }
      if (!payName) {
        const candidates = attendanceNamesById.get(normalizeCode(code)) ?? [];
        if (candidates.length === 1) payName = candidates[0].name;
        else {
          unmatchedPayroll.push({ row: r, code, name: "", reason: candidates.length
            ? "Worker ID appears more than once in attendance. Add the payroll name."
            : "No attendance worker uses this ID. Add or correct the worker in Excel.",
          gross: savedPayValue(r, mapping.grossColumn), net: savedPayValue(r, mapping.netColumn) });
          continue;
        }
      }
    }
    const key = byName ? personKey(code, payName) : normalizeCode(code);
    if (payRows.has(key)) {
      unmatchedPayroll.push({ row: r, code, name: payName, reason: "Duplicate payroll worker identity.",
        gross: numeric(get(p, r, mapping.grossColumn)), net: numeric(get(p, r, mapping.netColumn)) });
    } else payRows.set(key, r);
  }
  const seen = new Set<string>(), matchedPayrollRows = new Set<number>();
  for (let r = mapping.firstRow; r <= last; r++) {
    const code = cellText(a.getCell(r, columnNumber(mapping.codeColumn)).value);
    const name = cellText(a.getCell(r, columnNumber(mapping.nameColumn)).value);
    if (!code || !name) continue;
    const key = byName ? personKey(code, name) : normalizeCode(code);
    if (seen.has(key)) { errors.push("Duplicate worker identity at attendance row " + r + "."); continue; }
    seen.add(key);
    const pr = payRows.get(key);
    if (!pr) { errors.push("No payroll row for attendance row " + r + "."); continue; }
    matchedPayrollRows.add(pr);
    try {
      const grossAddress = mapping.grossColumn + pr, netAddress = mapping.netColumn + pr;
      const grossCell = p.getCell(grossAddress), netCell = p.getCell(netAddress);
      const grossOverride = mapping.formulaOverrides?.[mapping.paySheet + "!" + grossAddress];
      const netOverride = mapping.formulaOverrides?.[mapping.paySheet + "!" + netAddress];
      if (!grossCell.formula && !grossOverride) throw new Error("Formula error at " + mapping.paySheet + "!" + grossAddress + ": gross cell has no formula.");
      if (!netCell.formula && !netOverride) throw new Error("Formula error at " + mapping.paySheet + "!" + netAddress + ": payable cell has no formula.");
      const overridesBefore = calc.formulaOverrideCount();
      const gross = numeric(get(p, pr, mapping.grossColumn)), net = numeric(get(p, pr, mapping.netColumn));
      const usedFormulaOverride = calc.formulaOverrideCount() > overridesBefore;
      const savedGross = numeric(grossCell.value), savedNet = numeric(netCell.value);
      if (gross === null) throw new Error("Formula error at " + mapping.paySheet + "!" + grossAddress + ": calculated gross is not numeric.");
      if (net === null) throw new Error("Formula error at " + mapping.paySheet + "!" + netAddress + ": calculated payable is not numeric.");
      if (!grossOverride && !usedFormulaOverride && savedGross !== null && !matchesSavedExcel(gross, grossCell.value))
        throw new Error("Formula error at " + mapping.paySheet + "!" + grossAddress + ": recalculated gross differs from the saved Excel result.");
      if (!netOverride && !usedFormulaOverride && savedNet !== null && !matchesSavedExcel(net, netCell.value))
        throw new Error("Formula error at " + mapping.paySheet + "!" + netAddress + ": recalculated payable differs from the saved Excel result.");
      if (mapping.capacity) {
        for (let d = 0; d < mapping.capacity; d++) {
          const address = letter(columnNumber(mapping.firstDayColumn) + d) + r;
          if (d >= mapping.days && a.getCell(address).value != null)
            throw new Error("Extra day columns contain data. Choose a clean template.");
          if (!calc.wasRead(a.name, address))
            throw new Error("The payroll formulas do not reference every configured day. Reduce template capacity.");
        }
      }
      const attendance: SourceWorker["attendance"] = [];
      for (let d = 0; d < mapping.days; d++) {
        const value = a.getCell(r, columnNumber(mapping.firstDayColumn) + d).value;
        const n = numeric(value), label = cellText(value).toUpperCase();
        if (n !== null && Number(n) >= 0 && Number(n) <= 24) attendance.push({ day: d + 1, status: "PRESENT", hours: n });
        else if (label && mapping.restLabel && label === mapping.restLabel.trim().toUpperCase())
          attendance.push({ day: d + 1, status: "WEEKLY_REST", hours: "0" });
        else if (label && mapping.holidayLabel && label === mapping.holidayLabel.trim().toUpperCase())
          attendance.push({ day: d + 1, status: "HOLIDAY", hours: "0" });
        else if (label || value !== null && typeof value === "object") throw new Error("Unrecognized attendance on day " + (d + 1) + ".");
      }
      const sourceColumns = Array.from({ length: sheetExtent(p).columns }, (_, index) => {
        const column = letter(index + 1), cell = p.getCell(pr, index + 1);
        const label = p.getCell(mapping.payFirstRow - 1, index + 1).text.trim();
        let value: unknown = cell.value;
        if (cell.formula) {
          try { value = calc.cell(p.name, column + pr); }
          catch { value = cell.value && typeof cell.value === "object" && "result" in cell.value ? cell.value.result : null; }
        }
        const text = value == null ? "" : cellText(value);
        const normalized = text || (value && typeof value === "object" && String(value) !== "[object Object]" ? String(value) : "");
        return { column, label, value: normalized };
      }).filter(c => c.label || c.value);
      const attendanceColumns = Array.from({ length: sheetExtent(a).columns }, (_, index) => {
        const column = letter(index + 1), cell = a.getCell(r, index + 1);
        const label = a.getCell(mapping.firstRow - 1, index + 1).text.trim();
        return { column, label, value: cell.text };
      }).filter(c => c.label || c.value);
      const dailyRate = mapping.dailyRateColumn ? numeric(get(p, pr, mapping.dailyRateColumn)) : null;
      if (mapping.dailyRateColumn && (dailyRate === null || !new Prisma.Decimal(dailyRate).gt(0)))
        throw new Error("The selected per-day rate must be a positive number.");
      workers.push({ code: storedCode(code, name, counts, byName), sourceCode: code, name, row: r, payRow: pr, attendance,
        gross, net, dailyRate, attendanceColumns, sourceColumns });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Calculation failed.";
      errors.push("Attendance row " + r + ": " + message);
      const located = /Formula error at (.+)!([A-Z]+\d+): (.+)$/.exec(message);
      if (located) {
        const [, sheet, cell, detail] = located, column = /^([A-Z]+)/.exec(cell)![1], row = Number(/\d+$/.exec(cell)![0]);
        const existing = book.getWorksheet(sheet)?.getCell(cell).formula;
        const formula = mapping.formulaOverrides?.[sheet + "!" + cell] ?? (existing ? "=" + existing : "");
        formulaIssues.push({ workerCode: code, sheet, cell, row, column, formula, message: detail });
      }
    }
  }
  for (const row of payRows.values()) if (!matchedPayrollRows.has(row)) {
    const code = get(p, row, mapping.payCodeColumn);
    const name = byName ? get(p, row, mapping.payNameColumn!) : "";
    unmatchedPayroll.push({ row, code, name, reason: "No matching worker ID" + (byName ? " and name" : "") + " in attendance.",
      gross: numeric(get(p, row, mapping.grossColumn)), net: numeric(get(p, row, mapping.netColumn)) });
  }
  if (!workers.length) errors.push("No matching workers found.");
  return { sheets, workers, errors, formulaIssues, unmatchedPayroll: unmatchedPayroll.sort((a, b) => a.row - b.row) };
}
export async function previewCompanyExcel(file: string, month: string, mapping: ExcelMapping, links: LinkedFile[] = []) {
  const book = await read(file), result = analyse(book, mapping, month, await linkedSheets(links, file.length));
  return { count: result.workers.length, errors: result.errors, formulaIssues: result.formulaIssues, unmatchedPayroll: result.unmatchedPayroll,
    rows: result.workers.map(w => ({ code: w.code, sourceCode: w.sourceCode, name: w.name, gross: w.gross,
      net: w.net, dailyRate: w.dailyRate, attendanceColumns: w.attendanceColumns, sourceColumns: w.sourceColumns })),
    dailyRateCount: result.workers.filter(w => w.dailyRate !== null).length,
    formulas: result.workers.slice(0, 3).map(w => {
      const s = book.getWorksheet(mapping.paySheet)!;
      return { row: w.payRow, gross: s.getCell(mapping.grossColumn + w.payRow).formula, net: s.getCell(mapping.netColumn + w.payRow).formula };
    }), fingerprint: createHash("sha256").update(file).update(JSON.stringify({ month, mapping, links })).digest("hex") };
}
async function setupState(client: Prisma.TransactionClient, month: string) {
  const scope = workspace(), { start, end } = monthBounds(month);
  const archives = await client.workbookArchive.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId }, select: { id: true, month: true }, orderBy: { importedAt: "asc" } });
  const currentRun = await client.calculatedRun.findFirst({ where: { companyId: scope.companyId,
    contractorId: scope.contractorId, periodStart: start }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { lines: true } });
  const workers = await client.worker.findMany({ where: { companyId: scope.companyId, contractorId: scope.contractorId },
    orderBy: { workerCode: "asc" }, include: {
      attendance: { where: { day: { gte: start, lt: end } }, orderBy: { day: "asc" } },
      rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } },
      lines: { where: { payroll: { periodStart: start, contractorId: scope.contractorId } } },
    } });
  return { archives, workers, currentRun };
}
function setupFingerprint(file: string, month: string, mapping: ExcelMapping, state: Awaited<ReturnType<typeof setupState>>, links: LinkedFile[]) {
  return createHash("sha256").update(file).update(JSON.stringify({ month, mapping, state, links })).digest("hex");
}
export async function previewCompanyImport(file: string, month: string, mapping: ExcelMapping, links: LinkedFile[] = []) {
  const preview = await previewCompanyExcel(file, month, mapping, links);
  const state = await setupState(db, month);
  const result = analyse(await read(file), mapping, month, await linkedSheets(links, file.length));
  const replaceExisting = state.archives.some(a => a.month === month) || !!state.currentRun || state.workers.some(w => w.lines.length);
  const changes: { code: string; day: number; before: string; after: string }[] = [];
  for (const w of result.workers) {
    const existing = findExistingWorker(state.workers, w, mapping.identityMode === "CODE_NAME");
    if (existing && existing.name.trim() !== w.name.trim()) preview.errors.push("Name differs for worker " + w.code + ".");
    const sameDate = existing?.rates.find(r => r.startsOn.getTime() === new Date(month + "-01T00:00:00Z").getTime());
    if (w.dailyRate !== null && sameDate && (sameDate.basis !== "DAILY" || !sameDate.amount.eq(w.dailyRate)) && !replaceExisting)
      preview.errors.push("A different rate already starts this month for worker " + w.code + ".");
    for (const a of w.attendance) {
      const old = existing?.attendance.find(x => x.day.getUTCDate() === a.day);
      const before = old ? old.status + " · " + (old.hours?.toString() ?? "0") + "h" : "Not recorded";
      const after = a.status + " · " + a.hours + "h";
      if (!old || old.status !== a.status || !new Prisma.Decimal(old.hours ?? 0).eq(a.hours))
        changes.push({ code: w.code, day: a.day, before, after });
    }
  }
  const currentByWorker = new Map(state.currentRun?.lines.map(line => [line.workerId, { gross: line.gross.toFixed(2), net: line.net.toFixed(2) }]) ?? []);
  const rows = preview.rows.map(row => {
    const source = result.workers.find(w => w.code === row.code);
    const existing = source && findExistingWorker(state.workers, source, mapping.identityMode === "CODE_NAME");
    const current = existing && (currentByWorker.get(existing.id) ?? state.workers.find(w => w.id === existing.id)?.lines[0]);
    return { ...row, previousGross: current?.gross.toString() ?? null, previousNet: current?.net.toString() ?? null };
  });
  return { ...preview, fingerprint: setupFingerprint(file, month, mapping, state, links),
    rows, existingWorkers: state.workers.length,
    replaceExisting,
    changeCount: changes.length, changes: changes.slice(0, 100) };
}
export async function importCompanyExcel(file: string, month: string, mapping: ExcelMapping, fingerprint: string, actorId: string,
  reusable = false, replaceExisting = false, acceptUnmatchedPayroll = false, links: LinkedFile[] = [], rateConfirmed = false,
  wageReview = false, monthlyInputsReviewed = false) {
  const scope = workspace();
  if (!monthlyInputsReviewed) throw new Error("Review the uploaded month’s advances and other non-attendance payroll inputs before importing.");
  if (mapping.dailyRateColumn && !rateConfirmed) throw new Error("Confirm the per-day rate column before importing rates.");
  const book = await read(file), result = analyse(book, mapping, month, await linkedSheets(links, file.length));
  if (result.errors.length) throw new Error("Preview again and resolve all errors before importing.");
  if (result.unmatchedPayroll.length && !acceptUnmatchedPayroll)
    throw new Error("Review the unmatched payroll rows and confirm whether to import only matched workers.");
  return db.$transaction(async tx => {
    const state = await setupState(tx, month);
    const { start, end } = monthBounds(month);
    if (await tx.workShift.findFirst({ where: { companyId: scope.companyId, worker: { contractorId: scope.contractorId },
      day: { gte: start, lt: end }, activeKey: { not: null } } }))
      throw new Error("Stop active shifts in this month before importing attendance.");
    if (setupFingerprint(file, month, mapping, state, links) !== fingerprint) throw new Error("Records changed. Preview again.");
    if ((state.archives.some(a => a.month === month) || state.currentRun || state.workers.some(w => w.lines.length)) && !replaceExisting)
      throw new Error("This month already has imported data. Review the replacement preview and confirm it first.");
    const newWorkers = result.workers.filter(w => !findExistingWorker(state.workers, w, mapping.identityMode === "CODE_NAME")).length;
    await assertCapacity(tx, scope.companyId, "workers", newWorkers);
    const archive = await tx.workbookArchive.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId, name: "Company payroll source",
      month, sheets: JSON.parse(JSON.stringify(result.sheets)) as Prisma.InputJsonValue } });
    const attendanceMapping = { sheet: mapping.attendanceSheet, firstRow: mapping.firstRow, codeColumn: mapping.codeColumn,
      firstDayColumn: mapping.firstDayColumn, restLabel: mapping.restLabel, holidayLabel: mapping.holidayLabel };
    const mappingName = "Active attendance " + scope.contractorId;
    await tx.columnMapping.upsert({ where: { companyId_name: { companyId: scope.companyId, name: mappingName } },
      create: { companyId: scope.companyId, name: mappingName, mapping: attendanceMapping },
      update: { mapping: attendanceMapping } });
    const changes: { workerId: string; day: string; before: { status: string; hours: string | null } | null;
      after: { status: string; hours: string } }[] = [];
    const importedWorkerIds = new Map<string, string>();
    for (const w of result.workers) {
      const existing = findExistingWorker(state.workers, w, mapping.identityMode === "CODE_NAME");
      if (existing && existing.name.trim() !== w.name.trim()) throw new Error("Worker name differs for code " + w.code + ". Review the workbook.");
      let worker = existing ?? await tx.worker.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId,
        workerCode: w.code, name: w.name } });
      if (existing && existing.workerCode !== w.code) worker = await tx.worker.update({ where: { id: existing.id }, data: { workerCode: w.code } });
      importedWorkerIds.set(w.code, worker.id);
      if (w.dailyRate !== null) {
        const startsOn = new Date(month + "-01T00:00:00Z"), amount = new Prisma.Decimal(w.dailyRate);
        const sameDate = existing?.rates.find(r => r.startsOn.getTime() === startsOn.getTime());
        if (sameDate && (sameDate.basis !== "DAILY" || !sameDate.amount.eq(amount))) {
          if (!replaceExisting) throw new Error("A different rate already starts this month for " + w.code + ". Review the dated rate first.");
          await tx.workerRate.update({ where: { id: sameDate.id }, data: { amount, basis: "DAILY", reason: "Reviewed Excel per-day rate" } });
          await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "WorkerRate", entityId: sameDate.id,
            action: "UPDATE", before: { amount: sameDate.amount.toString(), basis: sameDate.basis },
            after: { amount: amount.toString(), basis: "DAILY" }, reason: "Updated from reviewed Excel import" } });
        }
        const prior = existing?.rates.find(r => r.startsOn <= startsOn);
        if (!sameDate && (!prior || prior.basis !== "DAILY" || !prior.amount.eq(amount)))
          await tx.workerRate.create({ data: { companyId: scope.companyId, workerId: worker.id, startsOn, amount,
            basis: "DAILY", reason: "Reviewed Excel per-day rate" } });
      }
      for (const a of w.attendance) {
        const old = existing?.attendance.find(x => x.day.getUTCDate() === a.day);
        if (!old || old.status !== a.status || !new Prisma.Decimal(old.hours ?? 0).eq(a.hours))
          changes.push({ workerId: worker.id, day: month + "-" + String(a.day).padStart(2, "0"),
            before: old ? { status: old.status, hours: old.hours?.toString() ?? null } : null,
            after: { status: a.status, hours: a.hours } });
      }
      if (!existing && w.attendance.length) {
        await tx.attendance.createMany({ data: w.attendance.map(a => ({ companyId: scope.companyId, workerId: worker.id,
          day: new Date(month + "-" + String(a.day).padStart(2, "0") + "T00:00:00Z"), status: a.status, hours: a.hours })) });
        continue;
      }
      for (const a of w.attendance) {
        const day = new Date(month + "-" + String(a.day).padStart(2, "0") + "T00:00:00Z");
        await tx.attendance.upsert({ where: { companyId_workerId_day: { companyId: scope.companyId, workerId: worker.id, day } },
          create: { companyId: scope.companyId, workerId: worker.id, day, status: a.status, hours: a.hours },
          update: { status: a.status, hours: a.hours } });
      }
    }
    await markPayrollForReview(tx, month + "-01", "Company workbook or attendance changed", true);
    const rule = await tx.payRule.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId, name: "Reviewed Excel template " + archive.id,
      startsOn: new Date(month + "-01T00:00:00Z"), reason: "Company Excel setup reviewed",
      settings: JSON.parse(JSON.stringify({ kind: "EXCEL_TEMPLATE", archiveId: archive.id, month, mapping, reusable })) as Prisma.InputJsonValue } });
    const payrollResults = result.workers.map(w => ({ workerId: importedWorkerIds.get(w.code)!, code: w.code,
      gross: new Prisma.Decimal(w.gross).toFixed(2), net: new Prisma.Decimal(w.net).toFixed(2), error: null,
      variables: { sourceRow: String(w.payRow), source: "Excel template" } })).sort((a, b) => a.code.localeCompare(b.code));
    await validateAdvanceAllocations(tx, scope, month, payrollResults.map(w => ({ workerId: w.workerId,
      sourceColumns: result.workers.find(r => r.code === w.code)?.sourceColumns ?? [] })));
    await requireWageReview(tx, scope, month, wageReview);
    const payrollFingerprint = createHash("sha256").update(JSON.stringify({ month, ruleId: rule.id, results: payrollResults })).digest("hex");
    const run = await tx.calculatedRun.create({ data: { companyId: scope.companyId, contractorId: scope.contractorId,
      ruleId: rule.id, periodStart: new Date(month + "-01T00:00:00Z"), fingerprint: payrollFingerprint,
      reason: "Imported from reviewed company Excel", actorId } });
    for (const w of payrollResults) {
      await tx.calculatedLine.create({ data: { companyId: scope.companyId, runId: run.id, workerId: w.workerId,
        gross: w.gross, net: w.net, breakdown: { variables: w.variables, ruleId: rule.id,
          sourceColumns: result.workers.find(source => source.code === w.code)?.sourceColumns ?? [] } } });
    }
    await tx.importHistory.create({ data: { companyId: scope.companyId, archiveId: archive.id, month, actorId,
      changes: JSON.parse(JSON.stringify(changes)) as Prisma.InputJsonValue } });
    await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "PayRule", entityId: rule.id,
      action: "CREATE", reason: "Company Excel setup reviewed" } });
    const before = state.workers.map(w => ({ workerId: w.id, attendance: w.attendance.map(a => ({
      day: a.day.toISOString().slice(0, 10), status: a.status, hours: a.hours?.toString() ?? null,
    })) }));
    await tx.auditEvent.create({ data: { companyId: scope.companyId, actorId, entity: "WorkbookArchive",
      entityId: archive.id, action: "IMPORT", before: JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue,
      after: { month, workers: result.workers.length, ruleId: rule.id, calculatedRunId: run.id }, reason: "Reviewed company Excel import" } });
    return { workers: result.workers.length, payroll: result.workers.length, excludedPayrollRows: result.unmatchedPayroll.length,
      archiveId: archive.id, calculatedRunId: run.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
}

export async function templatePayroll(month: string, archiveId: string, mapping: ExcelMapping,
  scope: { companyId: string; contractorId: string }, reusable = false, client: Prisma.TransactionClient = db,
  options: { workerId?: string; asOf?: string; includeColumns?: boolean } = {}) {
  const { start, end } = monthBounds(month);
  const archive = await client.workbookArchive.findFirst({ where: { id: archiveId, companyId: scope.companyId, contractorId: scope.contractorId } });
  const days = Math.round((end.getTime() - start.getTime()) / 86400000);
  const capacity = mapping.capacity ?? mapping.days;
  if (!archive || (archive.month !== month && (!reusable || days > capacity)))
    throw new Error("Upload a workbook for this month or use a confirmed template with enough day columns.");
  const sheets = archive.sheets as unknown as ArchivedSheet[];
  const attendance = sheets.find(s => s.name === mapping.attendanceSheet), pay = sheets.find(s => s.name === mapping.paySheet);
  if (!attendance || !pay) throw new Error("Source sheets are missing.");
  const calc = new ExcelCalculator(sheets, new Map(), "strict");
  const workers = await client.worker.findMany({ where: scope, orderBy: { workerCode: "asc" },
    include: { attendance: { where: { day: { gte: start, lt: end } }, select: { day: true, status: true, hours: true, overtimeHours: true } },
      rates: { where: { startsOn: { lt: end } }, orderBy: { startsOn: "desc" } } } });
  const contractor = await client.contractor.findUniqueOrThrow({ where: { companyId_id: { companyId: scope.companyId, id: scope.contractorId } },
    select: { normalHours: true } });
  const get = (s: ArchivedSheet, row: number, col: string) => String(calc.cell(s.name, col + row) ?? "").trim();
  const rows = new Map<string, number>(), payRows = new Map<string, number>();
  const byName = mapping.identityMode === "CODE_NAME", counts = new Map<string, number>();
  const sourceRows = attendance.rows.filter(r => r.row >= mapping.firstRow && r.row <= (mapping.lastRow ?? attendance.rowCount));
  const textAt = (r: ArchivedSheet["rows"][number], col: string) =>
    r.cells.find(c => c.column === columnNumber(col))?.text.trim() ?? "";
  const attendanceNamesById = new Map<string, string[]>();
  for (const r of sourceRows) {
    const code = textAt(r, mapping.codeColumn), name = textAt(r, mapping.nameColumn);
    if (code && name) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
      const matches = attendanceNamesById.get(normalizeCode(code)) ?? [];
      matches.push(name); attendanceNamesById.set(normalizeCode(code), matches);
    }
  }
  for (const r of sourceRows) {
    const c = r.cells.find(c => c.column === columnNumber(mapping.codeColumn))?.text.trim();
    const name = textAt(r, mapping.nameColumn);
    if (c && name) rows.set(storedCode(c, name, counts, byName), r.row);
  }
  for (const r of pay.rows.filter(r => r.row >= mapping.payFirstRow && r.row <= (mapping.payLastRow ?? pay.rowCount))) {
    let name = "";
    if (byName) {
      try { name = get(pay, r.row, mapping.payNameColumn!); } catch { continue; }
      if (!name) {
        const candidates = attendanceNamesById.get(normalizeCode(get(pay, r.row, mapping.payCodeColumn))) ?? [];
        if (candidates.length !== 1) continue;
        name = candidates[0];
      }
    }
    const c = get(pay, r.row, mapping.payCodeColumn);
    if (c) payRows.set(byName ? personKey(c, name) : normalizeCode(c), r.row);
  }
  const payKey = (code: string) => {
    const row = rows.get(code);
    if (!byName || !row) return normalizeCode(code);
    const source = sourceRows.find(r => r.row === row)!;
    return personKey(textAt(source, mapping.codeColumn), textAt(source, mapping.nameColumn));
  };
  for (const w of workers) {
    const row = rows.get(w.workerCode);
    if (!row) continue;
    for (let d = 0; d < capacity; d++) calc.setCell(attendance.name, letter(columnNumber(mapping.firstDayColumn) + d) + row, null);
    for (const a of w.attendance) {
      if (options.asOf && a.day > new Date(options.asOf + "T00:00:00Z")) continue;
      const value = a.status === "PRESENT" ? a.hours?.toNumber() ?? null :
        a.status === "WEEKLY_REST" ? mapping.restLabel : a.status === "HOLIDAY" ? mapping.holidayLabel : null;
      if (value === null || value === "") throw new Error("Confirm the Excel code for " + a.status + " before calculating.");
      calc.setCell(attendance.name, letter(columnNumber(mapping.firstDayColumn) + a.day.getUTCDate() - 1) + row, value);
    }
    const payRow = payRows.get(payKey(w.workerCode));
    if (payRow) {
      if (archive.month !== month) {
        const advanceColumn = advanceInputColumn(pay, payRow, mapping.payFirstRow - 1, attendance.name);
        if (advanceColumn) calc.setCell(attendance.name, advanceColumn + row, 0);
      }
      const relevantAttendance = w.attendance.filter(a => !options.asOf || a.day <= new Date(options.asOf + "T00:00:00Z"));
      const dayColumn = salaryDaysInputColumn(pay, payRow, mapping.payFirstRow - 1, attendance.name);
      if (dayColumn) {
        const excelDays = new Prisma.Decimal(get(attendance, row, dayColumn) || 0);
        const lostDayUnits = partialDayLoss(relevantAttendance, contractor.normalHours);
        calc.setCell(attendance.name, dayColumn + row, Prisma.Decimal.max(excelDays.minus(lostDayUnits), 0).toNumber());
      }
      const otColumn = overtimeInputColumn(pay, payRow, mapping.payFirstRow - 1, attendance.name);
      const overtimeDays = relevantAttendance.filter(a => a.overtimeHours !== null);
      if (otColumn && overtimeDays.length) {
        const totalOvertime = overtimeDays.reduce((sum, a) => sum.plus(a.overtimeHours ?? 0), new Prisma.Decimal(0));
        calc.setCell(attendance.name, otColumn + row, totalOvertime.toNumber());
      }
    }
  }
  return workers.filter(w => !options.workerId || w.id === options.workerId).map(w => {
    try {
      const row = payRows.get(payKey(w.workerCode));
      if (!rows.has(w.workerCode) || !row) throw new Error("Worker has no source Excel row.");
      if (mapping.dailyRateColumn) {
        const days = w.attendance.filter(a => a.status === "PRESENT" && (!options.asOf || a.day <= new Date(options.asOf + "T00:00:00Z")));
        const relevant = days.length ? days.map(a => w.rates.find(r => r.startsOn <= a.day)) :
          [w.rates.find(r => r.startsOn <= (options.asOf ? new Date(options.asOf + "T00:00:00Z") : new Date(end.getTime() - 86400000)))];
        if (relevant.some(r => !r || r.basis !== "DAILY")) throw new Error("A dated per-day rate is missing.");
        const amounts = new Set(relevant.map(r => r!.amount.toString()));
        if (amounts.size !== 1) throw new Error("This template has one rate column. Review the rate change within the month.");
        calc.setCell(pay.name, mapping.dailyRateColumn + row, relevant[0]!.amount.toNumber());
      }
      const gross = numeric(get(pay, row, mapping.grossColumn)), net = numeric(get(pay, row, mapping.netColumn));
      if (gross === null || net === null) throw new Error("Excel result is not numeric.");
      const sourceColumns = options.includeColumns === false ? [] : Array.from({ length: pay.columnCount }, (_, index) => {
        const column = letter(index + 1);
        let label = "", value = "";
        try { label = get(pay, mapping.payFirstRow - 1, column); } catch { /* preserve other readable fields */ }
        try { value = get(pay, row, column); } catch {
          const cell = pay.rows.find(source => source.row === row)?.cells.find(source => source.column === index + 1);
          value = cell?.text ?? "";
        }
        return { column, label, value };
      }).filter(c => c.label || c.value);
      return { workerId: w.id, code: w.workerCode, gross: new Prisma.Decimal(gross).toFixed(2),
        net: new Prisma.Decimal(net).toFixed(2), error: null, sourceColumns,
        variables: { sourceRow: String(row), source: "Excel template" } };
    } catch (e) { return { workerId: w.id, code: w.workerCode, gross: null, net: null, error: String(e) }; }
  });
}
