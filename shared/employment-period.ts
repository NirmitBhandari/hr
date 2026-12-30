export type EmploymentDateRange = { startsOn: string | Date; endsOn: string | Date | null };

export function employmentDateKey(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) throw new Error("Invalid employment date.");
  return value.slice(0, 10);
}

export function isEmploymentDateWithin(period: EmploymentDateRange, day: string | Date): boolean {
  const key = employmentDateKey(day);
  return employmentDateKey(period.startsOn) <= key && (!period.endsOn || employmentDateKey(period.endsOn) >= key);
}

export function previousEmploymentDate(day: string | Date): string {
  const key = employmentDateKey(day);
  const date = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key) throw new Error("Invalid employment date.");
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
