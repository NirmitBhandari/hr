import "dotenv/config";
import { PrismaClient, Prisma } from "@prisma/client";
import { pathToFileURL } from "node:url";

export const DEMO_COMPANY = "10000000-0000-4000-8000-000000000001";
export const DEMO_CONTRACTOR = "10000000-0000-4000-8000-000000000002";
export const indiaToday = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
export const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);

export async function seedDemo(db: PrismaClient) {
  const exists = await db.contractor.findUnique({ where: { id: DEMO_CONTRACTOR } });
  if (exists) return false;
  const today = indiaToday();
  const start = today.slice(0, 7) + "-01";
  await db.$transaction(async tx => {
    await tx.company.create({ data: {
      id: DEMO_COMPANY, name: "Demo Labour Services", state: "Punjab", sector: "Construction",
    } });
    const trialEnd = dateOnly(today); trialEnd.setUTCDate(trialEnd.getUTCDate() + 14);
    await tx.companySubscription.create({ data: { companyId: DEMO_COMPANY, planId: "10000000-0000-4000-8000-000000000001",
      cycle: "MONTHLY", status: "TRIAL", periodStart: dateOnly(today), periodEnd: trialEnd } });
    await tx.contractor.create({ data: {
      id: DEMO_CONTRACTOR, companyId: DEMO_COMPANY, name: "Punjab Site Contractor",
      monthlyBudget: new Prisma.Decimal("250000"),
    } });
    for (let i = 0; i < 8; i++) {
      const worker = await tx.worker.create({ data: {
        companyId: DEMO_COMPANY, contractorId: DEMO_CONTRACTOR,
        workerCode: `W-${1001 + i}`, name: `Demo Worker ${String(i + 1).padStart(2, "0")}`,
        category: ["Helper", "Mason", "Operator", "Electrician"][i % 4], joinedOn: dateOnly(start),
      } });
      await tx.workerRate.create({ data: {
        companyId: DEMO_COMPANY, workerId: worker.id, startsOn: dateOnly(start),
        amount: new Prisma.Decimal(110 + i * 10), basis: "HOURLY", reason: "Fictional demo rate",
      } });
      const rows: Prisma.AttendanceCreateManyInput[] = [];
      for (let day = 1; day <= Number(today.slice(8)); day++) {
        const date = dateOnly(`${today.slice(0, 7)}-${String(day).padStart(2, "0")}`);
        const rest = date.getUTCDay() === 0;
        const absent = !rest && (day + i * 3) % 11 === 0;
        rows.push({
          companyId: DEMO_COMPANY, workerId: worker.id, day: date,
          status: rest ? "WEEKLY_REST" : absent ? "ABSENT" : "PRESENT",
          hours: rest || absent ? 0 : (day + i) % 5 === 0 ? 7.5 : 8,
        });
      }
      await tx.attendance.createMany({ data: rows });
      if (i < 3) await tx.payment.create({ data: {
        companyId: DEMO_COMPANY, workerId: worker.id, paidOn: dateOnly(today),
        periodStart: dateOnly(start), amount: new Prisma.Decimal(1500), method: "Demo payment",
      } });
    }
  });
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new PrismaClient();
  try { console.log(await seedDemo(db) ? "Demo contractor created." : "Demo contractor already exists."); }
  finally { await db.$disconnect(); }
}
