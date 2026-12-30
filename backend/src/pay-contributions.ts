import { Prisma } from "@prisma/client";
import { applyComponents, validateComponents } from "./pay-components.js";

type Contribution = {
  scheme: "PF" | "ESI"; basis: "BASE" | "GROSS"; employeeRate: string; employerRate: string;
  cap?: string; rounding: "PAISE" | "NEAREST_RUPEE" | "CEIL_RUPEE";
  scope: "ALL" | "CODES"; codes?: string[]; source: string;
};
const decimal = (v: unknown) => typeof v === "string" && /^\d{1,12}(?:\.\d{1,4})?$/.test(v);

export function validateContributions(input: unknown): Contribution[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 2) throw new Error("Use at most one PF and one ESI rule.");
  const seen = new Set<string>();
  return input.map((c: Contribution) => {
    if (!c || !["PF", "ESI"].includes(c.scheme) || seen.has(c.scheme) ||
        !["BASE", "GROSS"].includes(c.basis) || !decimal(c.employeeRate) || !decimal(c.employerRate) ||
        new Prisma.Decimal(c.employeeRate).gt(100) || new Prisma.Decimal(c.employerRate).gt(100) ||
        (c.cap && !decimal(c.cap)) || !["PAISE", "NEAREST_RUPEE", "CEIL_RUPEE"].includes(c.rounding) ||
        !["ALL", "CODES"].includes(c.scope) || typeof c.source !== "string" || !c.source.trim() || c.source.length > 300)
      throw new Error("Enter reviewed contribution rates, basis, rounding, eligibility and source.");
    const codes = c.scope === "CODES" && Array.isArray(c.codes) ? [...new Set(c.codes.map(x => String(x).trim()).filter(Boolean))] : [];
    if (c.scope === "CODES" && (!codes.length || codes.length > 5000 || codes.some(x => x.length > 100)))
      throw new Error("Enter eligible worker IDs for this contribution.");
    seen.add(c.scheme);
    return { scheme: c.scheme, basis: c.basis, employeeRate: c.employeeRate, employerRate: c.employerRate,
      ...(c.cap ? { cap: c.cap } : {}), rounding: c.rounding, scope: c.scope,
      ...(codes.length ? { codes } : {}), source: c.source.trim() };
  });
}

export function calculatePayExtras(input: { allowances?: unknown; contributions?: unknown },
  base: string, formulaGross: string, workerCode: string) {
  const allowances = validateComponents(input.allowances);
  const earningsItems = applyComponents(allowances, formulaGross, base).map(c => ({
    label: c.label, amount: c.value, source: c.source,
  }));
  const gross = earningsItems.reduce((n, c) => n.plus(c.amount), new Prisma.Decimal(formulaGross));
  const deductions: { column: string; label: string; value: string; source: string }[] = [];
  const employerContributions: { label: string; amount: string; basis: string; source: string }[] = [];
  for (const c of validateContributions(input.contributions)) {
    if (c.scope === "CODES" && !c.codes!.some(code => code.toUpperCase() === workerCode.toUpperCase())) continue;
    const basis = c.cap ? Prisma.Decimal.min(c.basis === "BASE" ? base : gross, c.cap) :
      new Prisma.Decimal(c.basis === "BASE" ? base : gross);
    const amount = (rate: string) => {
      const value = basis.mul(rate).div(100);
      return (c.rounding === "CEIL_RUPEE" ? value.ceil() : c.rounding === "NEAREST_RUPEE" ?
        value.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)).toFixed(2);
    };
    deductions.push({ column: c.scheme + "EE", label: c.scheme + " employee", value: amount(c.employeeRate), source: c.source });
    employerContributions.push({ label: c.scheme + " employer", amount: amount(c.employerRate), basis: basis.toFixed(2), source: c.source });
  }
  return { gross: gross.toFixed(2), earningsItems, deductions, employerContributions };
}
