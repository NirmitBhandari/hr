import { createHash, randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { db, dashboard } from "./dashboard.js";
import { hashPassword, verify } from "./auth.js";
import { dateOnly, indiaToday } from "./demo.js";
import { workspace, inWorkspace } from "./workspace.js";

const starterId = "10000000-0000-4000-8000-000000000001";
export const demoUnlimitedWorkers = () => process.env.DEMO_UNLIMITED_WORKERS === "true";
const platformAttempts = new Map<string, { count: number; until: number }>();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const today = () => dateOnly(indiaToday());
const validId = (s: string) => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
function cycleValue(value: unknown) {
  if (value !== "MONTHLY" && value !== "YEARLY") throw new Error("Choose monthly or yearly billing.");
  return value;
}
function addPeriod(start: Date, cycle: string) {
  const y = start.getUTCFullYear(), m = start.getUTCMonth() + (cycle === "YEARLY" ? 12 : 1);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(start.getUTCDate(), last)));
}
export async function startTrial(tx: Prisma.TransactionClient, companyId: string) {
  const start = today(), end = new Date(start); end.setUTCDate(end.getUTCDate() + 14);
  await tx.companySubscription.create({ data: { companyId, planId: starterId, cycle: "MONTHLY", status: "TRIAL", periodStart: start, periodEnd: end } });
}
export async function subscription(companyId = workspace().companyId) {
  const sub = await db.companySubscription.findUnique({ where: { companyId }, include: { plan: true } });
  if (!sub) return { status: "UNASSIGNED" as const, sub: null };
  const status = sub.status === "SUSPENDED" ? "SUSPENDED" : sub.periodEnd <= today() ? "EXPIRED" : sub.status;
  return { status, sub };
}
export async function assertCapacity(tx: Prisma.TransactionClient, companyId: string, kind: "workers" | "contractors", additional: number) {
  const sub = await tx.companySubscription.findUnique({ where: { companyId }, include: { plan: true } });
  if (!sub || sub.status === "SUSPENDED" || sub.periodEnd <= today()) throw new Error("An active subscription is required.");
  if (kind === "workers" && demoUnlimitedWorkers()) return;
  const count = kind === "workers" ? await tx.worker.count({ where: { companyId } }) : await tx.contractor.count({ where: { companyId } });
  const limit = kind === "workers" ? sub.plan.workerLimit : sub.plan.contractorLimit;
  if (count + additional > limit) throw new Error(`Your plan allows ${limit} ${kind}. Request a larger plan in Billing.`);
}
export async function companyBilling() {
  const companyId = workspace().companyId;
  const current = await subscription(companyId);
  const [plans, payments, requests, workers, contractors] = await Promise.all([
    db.subscriptionPlan.findMany({ where: { active: true }, orderBy: { workerLimit: "asc" } }),
    db.subscriptionPayment.findMany({ where: { companyId }, orderBy: { createdAt: "desc" } }),
    db.subscriptionRequest.findMany({ where: { companyId }, include: { plan: true }, orderBy: { createdAt: "desc" } }),
    db.worker.count({ where: { companyId } }), db.contractor.count({ where: { companyId } }),
  ]);
  return { ...current, plans, payments, requests, usage: { workers, contractors }, demoUnlimitedWorkers: demoUnlimitedWorkers() };
}
export async function publicPlans() {
  return db.subscriptionPlan.findMany({ where: { active: true }, orderBy: { workerLimit: "asc" },
    select: { id: true, name: true, workerLimit: true, contractorLimit: true, monthlyPrice: true, yearlyPrice: true } });
}
export async function requestPlan(planId: string, cycleInput: unknown) {
  const cycle = cycleValue(cycleInput), companyId = workspace().companyId;
  if (!validId(planId) || !await db.subscriptionPlan.findFirst({ where: { id: planId, active: true } })) throw new Error("Choose an available plan.");
  const existing = await db.subscriptionRequest.findFirst({ where: { companyId, status: "PENDING", planId, cycle } });
  if (existing) return existing;
  return db.subscriptionRequest.create({ data: { companyId, planId, cycle } });
}
export async function platformLogin(req: Request, res: Response) {
  const username = String(req.body.username || "").trim().toLowerCase(), password = String(req.body.password || "");
  const key = req.ip || "local", now = Date.now(), attempt = platformAttempts.get(key);
  if (attempt && attempt.until > now && attempt.count >= 10) { res.status(429).json({ error: "Try again in 15 minutes." }); return; }
  if (username.length > 100 || password.length > 128) { res.status(401).json({ error: "Invalid credentials." }); return; }
  const admin = await db.platformAdmin.findUnique({ where: { username } });
  if (!admin || !await verify(password, admin.password)) {
    platformAttempts.set(key, { count: attempt && attempt.until > now ? attempt.count + 1 : 1, until: now + 900000 });
    res.status(401).json({ error: "Invalid credentials." }); return;
  }
  platformAttempts.delete(key);
  const token = randomBytes(32).toString("hex");
  await db.platformSession.create({ data: { tokenHash: hash(token), adminId: admin.id, expiresAt: new Date(Date.now() + 28800000) } });
  res.cookie("platform_session", token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 28800000 });
  res.json({ ok: true });
}
function platformToken(req: Request) {
  return (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith("platform_session="))?.slice(17) || "";
}
export async function platformAuth(req: Request, res: Response, next: NextFunction) {
  const token = platformToken(req);
  const session = /^[a-f0-9]{64}$/.test(token) ? await db.platformSession.findUnique({ where: { tokenHash: hash(token) } }) : null;
  if (!session || session.expiresAt <= new Date()) { res.status(401).json({ error: "Platform sign-in required." }); return; }
  next();
}
export async function platformLogout(req: Request, res: Response) {
  await db.platformSession.deleteMany({ where: { tokenHash: hash(platformToken(req)) } });
  res.clearCookie("platform_session", { path: "/" }); res.json({ ok: true });
}
export async function platformOverview() {
  const [plans, companies, requests, payments, feedback] = await Promise.all([
    db.subscriptionPlan.findMany({ orderBy: { workerLimit: "asc" } }),
    db.company.findMany({ select: { id: true, name: true, state: true, sector: true, subscription: { include: { plan: true } },
      _count: { select: { workers: true, contractors: true } } }, orderBy: { createdAt: "desc" } }),
    db.subscriptionRequest.findMany({ include: { company: { select: { name: true } }, plan: true }, orderBy: { createdAt: "desc" } }),
    db.subscriptionPayment.findMany({ include: { company: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
    db.pilotFeedback.findMany({ include: { company: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  return { plans, companies: companies.map(c => ({ ...c, subscription: c.subscription ? { ...c.subscription,
    status: c.subscription.status === "SUSPENDED" ? "SUSPENDED" : c.subscription.periodEnd <= today() ? "EXPIRED" : c.subscription.status } : null })),
    requests, payments, feedback };
}
export async function submitPilotFeedback(category: string, message: string) {
  if (!["PAYROLL", "IMPORT", "ATTENDANCE", "PAYMENTS", "OTHER"].includes(category) ||
      typeof message !== "string" || !message.trim() || message.length > 2000) throw new Error("Choose a category and enter feedback up to 2,000 characters.");
  return db.pilotFeedback.create({ data: { companyId: workspace().companyId, category, message: message.trim() } });
}
export async function resolvePilotFeedback(id: string, resolution: string) {
  if (!validId(id) || typeof resolution !== "string" || !resolution.trim() || resolution.length > 2000)
    throw new Error("Enter a resolution up to 2,000 characters.");
  return db.pilotFeedback.update({ where: { id }, data: { status: "RESOLVED", resolution: resolution.trim(), resolvedAt: new Date() } });
}
export async function companyFeedback() {
  return db.pilotFeedback.findMany({ where: { companyId: workspace().companyId }, orderBy: { createdAt: "desc" }, take: 100 });
}
export async function updatePlan(input: Record<string, unknown>) {
  const id = String(input.id || ""), name = String(input.name || "").trim();
  const workerLimit = Number(input.workerLimit), contractorLimit = Number(input.contractorLimit);
  const price = (v: unknown) => {
    if (v === "" || v == null) return null;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(v))) throw new Error("Enter a valid price.");
    return new Prisma.Decimal(String(v));
  };
  if ((id && !validId(id)) || !name || name.length > 80 || !Number.isInteger(workerLimit) || workerLimit < 1 || workerLimit > 1000000 ||
      !Number.isInteger(contractorLimit) || contractorLimit < 1 || contractorLimit > 100000) throw new Error("Enter valid plan details.");
  const data = { name, workerLimit, contractorLimit, monthlyPrice: price(input.monthlyPrice), yearlyPrice: price(input.yearlyPrice),
    active: input.active !== false && input.active !== "false" };
  return id ? db.subscriptionPlan.update({ where: { id }, data }) : db.subscriptionPlan.create({ data });
}
export async function recordSubscriptionPayment(input: Record<string, unknown>) {
  const companyId = String(input.companyId || ""), planId = String(input.planId || ""), cycle = cycleValue(input.cycle);
  const reference = String(input.reference || "").trim(), amount = String(input.amount || "");
  if (!validId(companyId) || !validId(planId) || !reference || reference.length > 150 || !/^\d{1,12}(\.\d{1,2})?$/.test(amount) ||
      !new Prisma.Decimal(amount).gt(0)) throw new Error("Enter a company, plan, positive amount and payment reference.");
  return db.$transaction(async tx => {
    const plan = await tx.subscriptionPlan.findFirst({ where: { id: planId, active: true } });
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!plan || !company) throw new Error("Company or plan not found.");
    const [workers, contractors, current] = await Promise.all([tx.worker.count({ where: { companyId } }),
      tx.contractor.count({ where: { companyId } }), tx.companySubscription.findUnique({ where: { companyId } })]);
    if ((!demoUnlimitedWorkers() && workers > plan.workerLimit) || contractors > plan.contractorLimit) throw new Error("This plan is below the company's current usage.");
    const start = current?.status === "ACTIVE" && current.periodEnd > today() && current.planId === planId && current.cycle === cycle ? current.periodEnd : today();
    const end = addPeriod(start, cycle);
    const payment = await tx.subscriptionPayment.create({ data: { companyId, planId, cycle, amount, reference, paidOn: today(), periodStart: start, periodEnd: end } });
    await tx.companySubscription.upsert({ where: { companyId }, create: { companyId, planId, cycle, status: "ACTIVE", periodStart: today(), periodEnd: end },
      update: { planId, cycle, status: "ACTIVE", periodStart: current?.status === "ACTIVE" && current.periodEnd > today() ? current.periodStart : today(), periodEnd: end } });
    await tx.subscriptionRequest.updateMany({ where: { companyId, planId, cycle, status: "PENDING" }, data: { status: "FULFILLED" } });
    return payment;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function suspendSubscription(companyId: string) {
  if (!validId(companyId)) throw new Error("Invalid company.");
  return db.companySubscription.update({ where: { companyId }, data: { status: "SUSPENDED" } });
}
export async function startPilot(companyId: string, planId: string) {
  if (!validId(companyId) || !validId(planId)) throw new Error("Choose a company and plan.");
  return db.$transaction(async tx => {
    const [company, plan, current, workers, contractors] = await Promise.all([
      tx.company.findUnique({ where: { id: companyId } }),
      tx.subscriptionPlan.findFirst({ where: { id: planId, active: true } }),
      tx.companySubscription.findUnique({ where: { companyId } }),
      tx.worker.count({ where: { companyId } }), tx.contractor.count({ where: { companyId } }),
    ]);
    if (!company || !plan) throw new Error("Company or plan not found.");
    if (current?.status === "ACTIVE" || (current?.status === "TRIAL" && current.periodEnd > today() &&
      (current.periodEnd.getTime() - current.periodStart.getTime()) / 86400000 >= 90))
      throw new Error("This company already has a paid subscription or an active 90-day pilot.");
    if ((!demoUnlimitedWorkers() && workers > plan.workerLimit) || contractors > plan.contractorLimit) throw new Error("Choose a plan covering current usage.");
    const start = today(), end = new Date(start.getTime() + 90 * 86400000);
    return tx.companySubscription.upsert({ where: { companyId },
      create: { companyId, planId, cycle: "MONTHLY", status: "TRIAL", periodStart: start, periodEnd: end },
      update: { planId, cycle: "MONTHLY", status: "TRIAL", periodStart: start, periodEnd: end } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function listContractors() {
  return db.contractor.findMany({ where: { companyId: workspace().companyId }, orderBy: { createdAt: "asc" },
    select: { id: true, name: true, _count: { select: { workers: true } } } });
}
export async function companyOverview(month: string) {
  const { companyId } = workspace();
  const contractors = await listContractors();
  const rows = await Promise.all(contractors.map(async contractor => {
    const archive = await db.workbookArchive.findFirst({ where: { companyId, contractorId: contractor.id }, orderBy: { importedAt: "desc" }, select: { id: true } });
    const data = await inWorkspace({ companyId, contractorId: contractor.id, archiveId: archive?.id ?? companyId }, () => dashboard(month));
    return { id: contractor.id, name: contractor.name, workers: contractor._count.workers, ...data.totals, missingPayroll: data.missingPayroll };
  }));
  return { month, contractors: rows };
}
export async function addContractor(input: Record<string, unknown>) {
  const companyId = workspace().companyId, name = String(input.name || "").trim();
  const username = String(input.username || "").trim().toLowerCase();
  if (!name || name.length > 150 || !/^[a-z0-9@._-]{3,100}$/.test(username)) throw new Error("Enter a contractor name and username.");
  const temporary = randomBytes(18).toString("base64url"), password = await hashPassword(temporary);
  return db.$transaction(async tx => {
    await assertCapacity(tx, companyId, "contractors", 1);
    const contractor = await tx.contractor.create({ data: { companyId, name } });
    await tx.authAccount.create({ data: { companyId, contractorId: contractor.id, username, role: "CONTRACTOR", password, mustChange: true } });
    return { id: contractor.id, username, temporary };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
