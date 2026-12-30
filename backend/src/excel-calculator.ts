import { Decimal } from "decimal.js";
import * as formulas from "@formulajs/formulajs";
import type { ArchivedSheet } from "./import-workbook.js";

type Value = Decimal | string | null | boolean;
type Range = Value[];
type Result = Value | Range;
type Expr = () => Result;
class ExcelValueError extends Error {}
export function matchesSavedExcel(calculated: string, saved: unknown): boolean {
  const raw = saved && typeof saved === "object" && "result" in saved ? saved.result : saved;
  if (typeof raw !== "number" && typeof raw !== "string") return false;
  const text = String(raw).trim().replaceAll(",", "");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return false;
  // Some imported workbooks store formatted whole-rupee results as text.
  const tolerance = typeof raw === "string" && !text.includes(".") ? "0.51" : "0.005";
  return new Decimal(calculated).minus(text).abs().lte(tolerance);
}
const number = (v: Result): Decimal => {
  if (Array.isArray(v)) throw new Error("Unexpected range.");
  if (v === null || v === "") return new Decimal(0);
  if (typeof v === "boolean") return new Decimal(v ? 1 : 0);
  const normalized = typeof v === "string" ? v.trim().replaceAll(",", "") : v;
  if (normalized === "" || normalized === "-") return new Decimal(0);
  try { return new Decimal(normalized); } catch { throw new ExcelValueError("Non-numeric Excel value."); }
};
const colNumber = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function colLetters(n: number): string {
  let s = "";
  while (n > 0) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); }
  return s;
}
function literal(v: unknown): Value {
  if (v == null) return null;
  if (typeof v === "number") return new Decimal(v);
  if (v instanceof Date) return excelDate(v);
  if (typeof v === "string") {
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)) return excelDate(new Date(v));
    const n = v.trim().replaceAll(",", "");
    return /^-?\d+(\.\d+)?$/.test(n) ? new Decimal(n) : n === "-" ? new Decimal(0) : v.trim();
  }
  if (typeof v === "boolean") return v;
  if (typeof v === "object" && "result" in v) return literal(v.result);
  if (typeof v === "object" && "text" in v) return String(v.text);
  throw new Error("Unsupported Excel cell value.");
}
const epoch = Date.UTC(1899, 11, 30);
function excelDate(d: Date) {
  if (!Number.isFinite(d.getTime())) throw new ExcelValueError("Invalid Excel date.");
  return new Decimal(d.getTime() - epoch).div(86400000);
}
function fromExcelDate(v: Result) {
  const d = new Date(epoch + number(v).toNumber() * 86400000);
  if (!Number.isFinite(d.getTime())) throw new ExcelValueError("Invalid Excel date.");
  return d;
}
function equalValue(a: Value, b: Value) {
  return a instanceof Decimal && b instanceof Decimal ? a.eq(b) :
    typeof a === typeof b && String(a).toLowerCase() === String(b).toLowerCase();
}
function lookupIndex(target: Value, keys: Value[], mode: number, sorted: boolean): number {
  const exact = keys.findIndex(v => equalValue(v, target));
  if (mode === 0) return exact;
  if (mode !== -1 && mode !== 1) throw new Error("Unsupported lookup mode.");
  if (!(target instanceof Decimal) || keys.some(v => !(v instanceof Decimal)))
    throw new Error("Approximate lookups require numeric values.");
  const values = keys as Decimal[];
  if (sorted && values.some((v, i) => i > 0 && (mode === -1 ? v.lt(values[i - 1]) : v.gt(values[i - 1]))))
    throw new Error("Approximate lookup range must be sorted.");
  if (exact >= 0) {
    if (!sorted) return exact;
    let last = exact;
    for (let i = exact + 1; i < keys.length && equalValue(keys[i], target); i++) last = i;
    return last;
  }
  let best = -1;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (mode === -1 ? v.lt(target) && (best < 0 || v.gt(values[best])) :
      v.gt(target) && (best < 0 || v.lt(values[best]))) best = i;
  }
  return best;
}

// Only the functions used by the reference workbook are supported. External
// workbook lookups use their imported cached values as fixed source inputs.
export class ExcelCalculator {
  private cells = new Map<string, { value: unknown; formula?: string; unsupported?: string }>();
  private sheets = new Set<string>();
  private sheetNames = new Map<string, string>();
  private referenced = new Set<string>();
  private cache = new Map<string, Value>();
  private active = new Set<string>();
  private formulaOverrides = new Map<string, string>();
  private usedFormulaOverrides = new Set<string>();
  private names = new Map<string, string | null>();
  private tables: { sheet: string; name: string; ref: string; columns: string[]; dataRows: number; header: boolean }[] = [];
  constructor(sheets: ArchivedSheet[], private overrides = new Map<string, Value>(), private external: "cached" | "strict" = "cached",
    formulaOverrides: Map<string, string> = new Map()) {
    for (const s of sheets) {
      this.sheets.add(s.name);
      this.sheetNames.set(s.name.toLowerCase(), s.name);
      for (const t of s.tables ?? []) this.tables.push({ ...t, sheet: s.name });
      for (const n of s.definedNames ?? []) {
        const key = n.name.toLowerCase();
        this.names.set(key, this.names.has(key) || n.ranges.length !== 1 ? null : n.ranges[0]);
      }
      for (const r of s.rows) for (const c of r.cells) this.cells.set(s.name + "!" + c.column + ":" + r.row, c);
    }
    for (const [reference, formula] of formulaOverrides) {
      const bang = reference.lastIndexOf("!");
      if (bang <= 0 || !formula.trim().startsWith("=")) throw new Error("Formula overrides must use Sheet!Cell and start with =.");
      this.formulaOverrides.set(this.key(reference.slice(0, bang), reference.slice(bang + 1)), formula.trim());
    }
  }
  private key(sheet: string, address: string) {
    const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(address);
    if (!m) throw new Error("Invalid cell reference " + address);
    return sheet + "!" + colNumber(m[1]) + ":" + Number(m[2]);
  }
  setCell(sheet: string, address: string, value: string | number | null) {
    this.overrides.set(this.key(sheet, address), typeof value === "number" ? new Decimal(value) : value);
    this.cache.clear();
  }
  cell(sheet: string, address: string): Value {
    return this.read(this.key(sheet, address));
  }
  wasRead(sheet: string, address: string) { return this.referenced.has(this.key(sheet, address)); }
  formulaOverrideCount() { return this.usedFormulaOverrides.size; }
  private expandTables(formula: string, key: string): string {
    const bang = key.lastIndexOf("!"), sheet = key.slice(0, bang);
    const [currentCol, currentRow] = key.slice(bang + 1).split(":").map(Number);
    const bounds = (ref: string) => {
      const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(ref);
      if (!m) throw new Error("Unsupported table location.");
      return [colNumber(m[1]), Number(m[2])];
    };
    // Skip quoted text so bracket characters inside string literals remain intact.
    return formula.split(/("(?:[^"]|"")*")/).map((part, i) => {
      if (i % 2) return part;
      part = part.replace(/([A-Za-z_][A-Za-z_0-9.]*)\[\[#Data\],\[([^\[\]]+)\]\]/gi, "$1[$2]")
        .replace(/([A-Za-z_][A-Za-z_0-9.]*)\[\[#This Row\],\[([^\[\]]+)\]\]/gi, "$1[@$2]");
      return part.replace(/([A-Za-z_][A-Za-z_0-9.]*)?\[(?:@([^\[\]]+)|([^\[\]]+))\]/g,
        (all, tableName: string | undefined, rowColumn: string | undefined, column: string | undefined) => {
          const candidates = this.tables.filter(t => {
            if (tableName) return t.name.toLowerCase() === tableName.toLowerCase();
            const [c, r] = bounds(t.ref);
            return t.sheet.toLowerCase() === sheet.toLowerCase() && currentCol >= c && currentCol < c + t.columns.length &&
              currentRow >= r + Number(t.header) && currentRow < r + Number(t.header) + t.dataRows;
          });
          if (candidates.length !== 1) return all;
          const t = candidates[0], index = t.columns.findIndex(c => c.toLowerCase() === (rowColumn || column || "").toLowerCase());
          if (index < 0 || !t.dataRows) return all;
          const [c, r] = bounds(t.ref), first = r + Number(t.header), col = colLetters(c + index);
          const escaped = "'" + t.sheet.replace(/'/g, "''") + "'!";
          if (rowColumn) {
            if (sheet.toLowerCase() !== t.sheet.toLowerCase() || currentRow < first || currentRow >= first + t.dataRows) return all;
            return escaped + col + currentRow;
          }
          return escaped + col + first + ":" + col + (first + t.dataRows - 1);
        });
    }).join("");
  }
  private read(key: string): Value {
    const split = key.lastIndexOf("!"), requested = key.slice(0, split);
    const sheet = this.sheetNames.get(requested.toLowerCase());
    if (!sheet || !this.sheets.has(sheet)) throw new Error("Missing worksheet or linked workbook: " + requested);
    key = sheet + key.slice(split);
    this.referenced.add(key);
    if (this.overrides.has(key)) return this.overrides.get(key)!;
    if (this.cache.has(key)) return this.cache.get(key)!;
    if (this.active.has(key)) throw new Error("Circular Excel reference at " + key);
    const override = this.formulaOverrides.get(key);
    if (override) this.usedFormulaOverrides.add(key);
    const c = this.cells.get(key);
    if (!c && !override) return null;
    const cell = c ?? { value: null as unknown };
    this.active.add(key);
    try {
      if (c?.unsupported && !override) throw new Error(c.unsupported);
      let formula = override ?? c?.formula;
      if (formula?.includes("[")) formula = this.expandTables(formula, key);
      if (formula?.includes("[")) {
        if (!/\[[^\]]+\][^!]+!/.test(formula)) throw new Error("Structured table references are not supported.");
        if (this.external === "cached") {
          if (!/VLOOKUP\(/i.test(formula)) throw new Error("Unsupported external Excel reference.");
          const value = literal(cell.value); this.cache.set(key, value); return value;
        }
        formula = formula.replace(/'\[([^\]]+)\]((?:[^']|'')+)'!|\[([^\]]+)\]([A-Za-z_][A-Za-z_0-9.]*)!/g,
          (_m, quotedId, quotedSheet, id, sheet) => "'__link_" + (quotedId || id) + "__" + (quotedSheet || sheet) + "'!");
        if (formula.includes("[")) throw new Error("Unsupported external reference. Upload the linked workbook.");
      }
      const value = formula ? this.evaluate(formula, key.slice(0, key.lastIndexOf("!"))) : literal(cell.value);
      this.cache.set(key, value);
      return value;
    } catch (e) {
      if (e instanceof Error && !e.message.startsWith("Formula error at ")) {
        const [, address] = key.split("!");
        const [col, row] = address.split(":").map(Number);
        throw new Error(`Formula error at ${sheet}!${colLetters(col)}${row}: ${e.message}`);
      }
      throw e;
    } finally { this.active.delete(key); }
  }
  private evaluate(formula: string, sheet: string): Value {
    const source = formula.replace(/^=/, "").replace(/\b_xlfn\.(?:_xlws\.)?/gi, "");
    const tokens = source.match(/'(?:[^']|'')+'!\$?[A-Z]+\$?\d+|[A-Za-z_][A-Za-z_0-9 .]*!\$?[A-Z]+\$?\d+|\$?[A-Z]+\$?\d+|"(?:[^"]|"")*"|\d+(?:\.\d+)?(?:E[+-]?\d+)?|[A-Z_][A-Z_0-9.]*(?![A-Z_0-9.])|<=|>=|<>|[()+\-*/,=:<>%^&]/gi) || [];
    if (tokens.join("").replace(/\s/g, "").toUpperCase() !== source.replace(/\s/g, "").toUpperCase()) throw new Error("Unsupported Excel syntax.");
    let i = 0;
    const rangeWidths = new Map<Expr, number>();
    const take = (t: string) => { if (tokens[i++] !== t) throw new Error("Expected " + t); };
    const ref = (t: string, defaultSheet: string) => {
      const bang = t.lastIndexOf("!");
      const s = bang < 0 ? defaultSheet : t.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'");
      return { sheet: s, address: bang < 0 ? t : t.slice(bang + 1) };
    };
    function scalar(v: Result): Value {
      if (Array.isArray(v)) throw new Error("Unexpected range.");
      return v;
    }
    const rangeExpr = (start: { sheet: string; address: string }, end: { sheet: string; address: string }): Expr => {
      if (end.sheet !== start.sheet) throw new Error("Invalid range.");
      const parse = (a: string) => { const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(a);
        if (!m) throw new Error("Invalid range."); return [colNumber(m[1]), Number(m[2])]; };
      const [c1, r1] = parse(start.address), [c2, r2] = parse(end.address);
      if (c2 < c1 || r2 < r1 || (c2-c1+1)*(r2-r1+1) > 200000) throw new Error("Range too large.");
      const range: Expr = () => { const out: Value[] = []; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++)
        out.push(this.read(start.sheet + "!" + c + ":" + r)); return out; };
      rangeWidths.set(range, c2 - c1 + 1);
      return range;
    };
    const atom = (): Expr => {
      const t = tokens[i++];
      if (t === "+" || t === "-") { const v = atom(); return () => t === "-" ? number(v()).negated() : v(); }
      if (t === "(") { const v = comparison(); take(")"); return v; }
      if (/^\d/.test(t || "")) return () => new Decimal(t);
      if (t?.startsWith('"')) return () => t.slice(1, -1).replace(/""/g, '"');
      if (t?.toUpperCase() === "TRUE" && tokens[i] !== "(") return () => true;
      if (t?.toUpperCase() === "FALSE" && tokens[i] !== "(") return () => false;
      if (tokens[i] === "(") {
        i++; const args: Expr[] = [];
        if (tokens[i] !== ")") { args.push(comparison()); while (tokens[i] === ",") { i++; args.push(comparison()); } }
        take(")");
        return () => {
          switch (t.toUpperCase()) {
            case "IF": if (args.length < 2 || args.length > 3) throw new Error("Invalid IF.");
              return number(args[0]()).isZero() ? (args[2]?.() ?? false) : args[1]();
            case "IFERROR": try { return args[0](); } catch (e) {
              if (e instanceof ExcelValueError) return args[1]();
              throw e;
            }
            case "ROUND": {
              const value = number(args[0]()), digits = number(args[1]()).trunc().toNumber();
              if (Math.abs(digits) > 100) throw new ExcelValueError("Invalid ROUND precision.");
              return digits >= 0 ? value.toDecimalPlaces(digits, Decimal.ROUND_HALF_UP) :
                value.div(new Decimal(10).pow(-digits)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).mul(new Decimal(10).pow(-digits));
            }
            case "MIN": return Decimal.min(...args.flatMap(a => a()).map(v => number(v)));
            case "MAX": return Decimal.max(...args.flatMap(a => a()).map(v => number(v)));
            case "AND": return args.every(a => !number(a()).isZero());
            case "OR": return args.some(a => !number(a()).isZero());
            case "DATE": {
              const year = number(args[0]()).toNumber(), month = number(args[1]()).toNumber(), day = number(args[2]()).toNumber();
              return excelDate(new Date(Date.UTC(year >= 0 && year < 1900 ? year + 1900 : year, month - 1, day)));
            }
            case "YEAR": return new Decimal(fromExcelDate(args[0]()).getUTCFullYear());
            case "MONTH": return new Decimal(fromExcelDate(args[0]()).getUTCMonth() + 1);
            case "DAY": return new Decimal(fromExcelDate(args[0]()).getUTCDate());
            case "EOMONTH": {
              const d = fromExcelDate(args[0]()), offset = number(args[1]()).trunc().toNumber();
              return excelDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0)));
            }
            case "INDEX": {
              const table = args[0](), width = rangeWidths.get(args[0]);
              const row = number(args[1]()).toNumber(), col = args[2] ? number(args[2]()).toNumber() : 1;
              if (!Array.isArray(table) || !width || !Number.isInteger(row) || !Number.isInteger(col) ||
                  row < 1 || col < 1 || col > width || (row - 1) * width + col > table.length)
                throw new ExcelValueError("Invalid INDEX position.");
              return table[(row - 1) * width + col - 1];
            }
            case "MATCH": {
              const target = scalar(args[0]()), table = args[1](), mode = args[2] ? number(args[2]()).toNumber() : 1;
              if (!Array.isArray(table) || ![0, 1, -1].includes(mode)) throw new Error("Unsupported MATCH mode.");
              const at = lookupIndex(target, table, -mode, mode !== 0);
              if (at < 0) throw new ExcelValueError("MATCH value not found.");
              return new Decimal(at + 1);
            }
            case "XLOOKUP": {
              const target = scalar(args[0]()), keys = args[1](), values = args[2]();
              const mode = args[4] ? number(args[4]()).toNumber() : 0;
              if (!Array.isArray(keys) || !Array.isArray(values) || keys.length !== values.length ||
                  (args[5] && number(args[5]()).toNumber() !== 1)) throw new Error("Unsupported XLOOKUP range or search mode.");
              const at = lookupIndex(target, keys, mode, false);
              if (at < 0) { if (args[3]) return args[3](); throw new ExcelValueError("XLOOKUP value not found."); }
              return values[at];
            }
            case "VLOOKUP": {
              const target = scalar(args[0]()), table = args[1](), col = number(args[2]()).toNumber();
              const width = rangeWidths.get(args[1]);
              if (!Array.isArray(table) || !width || !Number.isInteger(col) || col < 1 || col > width ||
                  (args[3] && ![0, 1].includes(number(args[3]()).toNumber()))) throw new Error("Unsupported VLOOKUP range.");
              const keys = table.filter((_v, i) => i % width === 0);
              const at = lookupIndex(target, keys, args[3] && number(args[3]()).isZero() ? 0 : -1, true);
              if (at >= 0) return table[at * width + col - 1] ?? null;
              throw new ExcelValueError("VLOOKUP value not found.");
            }
            case "SUM": return args.flatMap(a => a()).reduce<Decimal>((n, v) => v instanceof Decimal ? n.plus(v) : n, new Decimal(0));
            case "COUNT": return new Decimal(args.flatMap(a => a()).filter(v => v instanceof Decimal).length);
            case "COUNTA": return new Decimal(args.flatMap(a => a()).filter(v => v !== null).length);
            default: {
              const supported = new Set(["ABS", "INT", "TRUNC", "ROUNDUP", "ROUNDDOWN", "FLOOR", "CEILING",
                "MOD", "POWER", "SQRT", "AVERAGE", "SUMIF", "SUMIFS", "COUNTIF", "COUNTIFS", "SUMPRODUCT",
                "LEN", "TRIM", "LEFT", "RIGHT", "MID", "CONCATENATE", "ISNUMBER"]);
              const fn = (formulas as unknown as Record<string, (...args: unknown[]) => unknown>)[t.toUpperCase()];
              if (!supported.has(t.toUpperCase()) || typeof fn !== "function") throw new Error("Unsupported Excel function " + t);
              const convert = (v: Value): unknown => v instanceof Decimal ? v.toNumber() : v;
              const values = args.map(a => {
                const v = a();
                if (!Array.isArray(v)) return convert(v);
                const width = rangeWidths.get(a) ?? 1;
                const matrix: unknown[][] = [];
                for (let i = 0; i < v.length; i += width) matrix.push(v.slice(i, i + width).map(convert));
                return matrix;
              });
              const result = fn(...values);
              if (result instanceof Error) throw new ExcelValueError(result.message);
              if (typeof result === "number" && Number.isFinite(result)) return new Decimal(result);
              if (typeof result === "string" || typeof result === "boolean") return result;
              throw new ExcelValueError("Invalid Excel function result.");
            }
          }
        };
      }
      if (t && !/\d$/.test(t) && this.names.has(t.toLowerCase())) {
        const definition = this.names.get(t.toLowerCase());
        // Only absolute, single-sheet rectangular ranges are safe to reuse.
        const match = definition && /^(?:'((?:[^']|'')+)'|([^!]+))!\$([A-Z]+)\$(\d+)(?::\$([A-Z]+)\$(\d+))?$/i.exec(definition);
        if (!match) throw new Error("Unsupported defined name " + t);
        const name = (match[1] || match[2]).replace(/''/g, "'");
        const start = { sheet: name, address: match[3] + match[4] };
        if (!match[5]) return () => this.cell(name, start.address);
        return rangeExpr(start, { sheet: name, address: match[5] + match[6] });
      }
      if (!t || !/\d$/.test(t)) throw new Error("Invalid Excel reference.");
      const start = ref(t, sheet);
      if (tokens[i] === ":") {
        i++; const end = ref(tokens[i++], start.sheet);
        return rangeExpr(start, end);
      }
      return () => this.cell(start.sheet, start.address);
    };
    const power = (): Expr => {
      let v = atom();
      while (tokens[i] === "%") { i++; const left = v; v = () => number(left()).div(100); }
      if (tokens[i] === "^") { i++; const left = v, right = power(); v = () => number(left()).pow(number(right())); }
      return v;
    };
    const product = (): Expr => {
      let v = power();
      while (tokens[i] === "*" || tokens[i] === "/") {
        const op = tokens[i++], left = v, right = power();
        v = () => {
          const a = number(left()), b = number(right());
          if (op === "/" && b.isZero()) throw new ExcelValueError("Division by zero.");
          return op === "*" ? a.mul(b) : a.div(b);
        };
      }
      return v;
    };
    const sum = (): Expr => {
      let v = product();
      while (tokens[i] === "+" || tokens[i] === "-") {
        const op = tokens[i++], left = v, right = product();
        v = () => op === "+" ? number(left()).plus(number(right())) : number(left()).minus(number(right()));
      }
      return v;
    };
    const concat = (): Expr => {
      let v = sum();
      while (tokens[i] === "&") {
        i++; const left = v, right = sum();
        v = () => String(scalar(left()) ?? "") + String(scalar(right()) ?? "");
      }
      return v;
    };
    const comparison = (): Expr => {
      const left = concat(), op = tokens[i];
      if (!["<", ">", "=", "<=", ">=", "<>"].includes(op)) return left;
      i++; const right = concat();
      return () => {
        const a = left(), b = right();
        if (Array.isArray(a) || Array.isArray(b)) throw new Error("Unexpected comparison range.");
        const rank = (v: Value) => v === null || v instanceof Decimal ? 0 : typeof v === "string" ? 1 : 2;
        const cmp = rank(a) !== rank(b) ? rank(a) - rank(b) : rank(a) === 0 ? number(a).comparedTo(number(b)) :
          String(a).toUpperCase().localeCompare(String(b).toUpperCase());
        return op === "<" ? cmp < 0 : op === ">" ? cmp > 0 : op === "=" ? cmp === 0 :
          op === "<=" ? cmp <= 0 : op === ">=" ? cmp >= 0 : cmp !== 0;
      };
    };
    const result = comparison()();
    if (i !== tokens.length || Array.isArray(result)) throw new Error("Unsupported Excel expression.");
    if (result instanceof Decimal && !result.isFinite()) throw new Error("Invalid Excel result.");
    return result;
  }
}
