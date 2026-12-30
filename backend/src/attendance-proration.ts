import { Prisma } from "@prisma/client";

type Hours = Prisma.Decimal | number | string | null | undefined;
type AttendanceHours = { status: string; hours: Prisma.Decimal | null };

export function paidDayFraction(hours: Hours, normalHours: number): Prisma.Decimal {
  if (!Number.isFinite(normalHours) || normalHours <= 0) throw new Error("Normal working hours must be positive.");
  const value = hours as (Prisma.Decimal & { toNumber?: () => number }) | number | string | null | undefined;
  const raw = value && typeof value === "object" && typeof value.toNumber === "function" ? value.toNumber() : value;
  const recorded = raw == null ? new Prisma.Decimal(normalHours) : new Prisma.Decimal(typeof raw === "object" ? raw.toString() : raw);
  return Prisma.Decimal.min(Prisma.Decimal.max(recorded, 0), normalHours).div(normalHours);
}

export function partialDayLoss(attendance: AttendanceHours[], normalHours: number): Prisma.Decimal {
  return attendance.filter(a => a.status === "PRESENT").reduce((loss, a) =>
    loss.plus(new Prisma.Decimal(1).minus(paidDayFraction(a.hours, normalHours))), new Prisma.Decimal(0));
}
