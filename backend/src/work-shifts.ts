import { Prisma } from "@prisma/client";
import { db, audit } from "./dashboard.js";
import { workspace } from "./workspace.js";
import { dateOnly, indiaToday } from "./demo.js";
import { shiftCutoff, shiftSeconds } from "./shift-time.js";
export async function startShift(workerId: string) {
  const { companyId, contractorId } = workspace(), day = indiaToday(), now = new Date();
  return db.$transaction(async tx => {
    const worker = await tx.worker.findFirst({ where: { id: workerId, companyId, contractorId } });
    if (!worker) throw new Error("Worker not found.");
    const active = await tx.workShift.findUnique({ where: { activeKey: workerId } });
    if (active) throw new Error("Stop the existing shift first.");
    const prior = await tx.workShift.findFirst({ where: { companyId, workerId, day: dateOnly(day) } });
    if (prior) throw new Error("Review the stopped shift in attendance before starting another.");
    const attendance = await tx.attendance.findUnique({ where: { companyId_workerId_day: { companyId, workerId, day: dateOnly(day) } } });
    if (attendance) throw new Error("Attendance already exists for today. Review it before starting a shift.");
    const shift = await tx.workShift.create({ data: { companyId, workerId, day: dateOnly(day), startedAt: now, activeKey: workerId } });
    await audit(tx, "WorkShift", shift.id, "START", null, shift, "Contractor started shift estimate");
    return { id: shift.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function stopShift(workerId: string) {
  const { companyId, contractorId } = workspace();
  return db.$transaction(async tx => {
    const shift = await tx.workShift.findFirst({ where: { companyId, workerId, activeKey: workerId, worker: { contractorId } } });
    if (!shift) throw new Error("Active shift not found.");
    const day = shift.day.toISOString().slice(0, 10), now = new Date();
    const endedAt = new Date(Math.min(now.getTime(), shiftCutoff(day).getTime()));
    await tx.workShift.update({ where: { id: shift.id }, data: { endedAt, activeKey: null } });
    await audit(tx, "WorkShift", shift.id, "STOP", shift, { endedAt }, "Contractor stopped shift estimate");
    return { day, hours: (shiftSeconds(shift.startedAt, endedAt, day) / 3600).toFixed(2) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
