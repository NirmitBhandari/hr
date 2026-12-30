import { Prisma } from "@prisma/client";
type Component = { label: string; kind: "PERCENT" | "FIXED"; value: string; base: "GROSS" | "BASE"; cap?: string; source: string };
export type DailyOvertime = { threshold: string; multiplier: string; source: string };
export function validateOvertime(value: unknown): DailyOvertime | null {
  if (!value) return null;
  const o = value as DailyOvertime;
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(o.threshold) || !new Prisma.Decimal(o.threshold).gt(0) || new Prisma.Decimal(o.threshold).gt(24) ||
      !/^\d{1,2}(?:\.\d{1,4})?$/.test(o.multiplier) || new Prisma.Decimal(o.multiplier).lt(1) ||
      typeof o.source !== "string" || !o.source.trim() || o.source.length > 300) throw new Error("Enter a reviewed daily overtime threshold, multiplier and source.");
  return { threshold: o.threshold, multiplier: o.multiplier, source: o.source.trim() };
}
export function validateComponents(input: unknown): Component[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 20) throw new Error("Use up to 20 reviewed pay components.");
  const decimal = (v: unknown) => typeof v === "string" && /^\d{1,12}(?:\.\d{1,4})?$/.test(v);
  return input.map((c: Component) => {
    if (!c || typeof c.label !== "string" || !c.label.trim() || c.label.length > 80 ||
      !["PERCENT", "FIXED"].includes(c.kind) || !["GROSS", "BASE"].includes(c.base) || !decimal(c.value) ||
      (c.kind === "PERCENT" && new Prisma.Decimal(c.value).gt(100)) || (c.cap && !decimal(c.cap)) ||
      typeof c.source !== "string" || !c.source.trim() || c.source.length > 300)
      throw new Error("Each component needs a valid amount, basis and rule source.");
    return { label: c.label.trim(), kind: c.kind, value: c.value, base: c.base, ...(c.cap ? { cap: c.cap } : {}), source: c.source.trim() };
  });
}
export function applyComponents(input: unknown, gross: string, base: string) {
  const components = validateComponents(input);
  return components.map((c, i) => {
    const basis = new Prisma.Decimal(c.base === "GROSS" ? gross : base);
    const eligible = c.cap ? Prisma.Decimal.min(basis, c.cap) : basis;
    const amount = (c.kind === "PERCENT" ? eligible.mul(c.value).div(100) : new Prisma.Decimal(c.value)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return { column: `C${i + 1}`, label: c.label, value: amount.toFixed(2), source: c.source };
  });
}
