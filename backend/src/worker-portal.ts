import { db, dashboard } from "./dashboard.js";
import { COMPANY_ID, CONTRACTOR_ID } from "./workspace.js";
import { dateOnly } from "./demo.js";
import { Prisma } from "@prisma/client";

// Local preview endpoints. Replace worker selection with an authenticated session before deployment.
export async function workerList() {
  return db.worker.findMany({
    where: { companyId: COMPANY_ID, contractorId: CONTRACTOR_ID },
    select: { id: true, name: true, workerCode: true }, orderBy: { workerCode: "asc" },
  });
}
export async function workerPortal(id: string, month: string) {
  const data = await dashboard(month);
  const worker = data.workers.find(w => w.id === id);
  if (!worker) throw new Error("Worker not found.");
  const queries = await db.workerQuery.findMany({
    where: { companyId: COMPANY_ID, workerId: id }, orderBy: { createdAt: "desc" },
    select: { id: true, message: true, status: true, queriedOn: true },
  });
  const cutoff = data.today.slice(0, 7) === month ? data.today :
    data.today.slice(0, 7) > month ? month + "-31" : month + "-00";
  const presentDays = worker.attendance.filter(a => a.status === "PRESENT" && a.day <= cutoff).length;
  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  let expectedDaysLeft = 0;
  for (let d = 1; d <= monthEnd; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    if (day > cutoff && dateOnly(day).getUTCDay() !== 0) expectedDaysLeft++;
  }
  const estimate = worker.earned !== null && presentDays > 0 ?
    new Prisma.Decimal(worker.earned).plus(new Prisma.Decimal(worker.earned).div(presentDays).mul(expectedDaysLeft)).toFixed(2) : null;
  return { month, today: data.today, normalHours: data.contractor.normalHours, worker, queries, estimate, expectedDaysLeft };
}
export async function submitWorkerQuery(id: string, day: string, message: string) {
  if (typeof message !== "string" || !message.trim() || message.length > 1000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dateOnly(day).getTime()))
    throw new Error("Enter a valid date and a message of up to 1,000 characters.");
  const worker = await db.worker.findFirst({ where: { id, companyId: COMPANY_ID, contractorId: CONTRACTOR_ID } });
  if (!worker) throw new Error("Worker not found.");
  return db.workerQuery.create({ data: {
    companyId: COMPANY_ID, workerId: id, queriedOn: dateOnly(day), message: message.trim(),
  }, select: { id: true, status: true } });
}

export async function queryInbox() {
  return db.workerQuery.findMany({
    where: { companyId: COMPANY_ID, worker: { contractorId: CONTRACTOR_ID } },
    orderBy: { createdAt: "desc" },
    select: { id: true, message: true, status: true, queriedOn: true, worker: { select: { name: true, workerCode: true } } },
  });
}
