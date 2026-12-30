import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response, NextFunction } from "express";
import { db } from "./dashboard.js";
import { workspace, inWorkspace } from "./workspace.js";
import { startTrial, subscription } from "./subscriptions.js";

const scrypt = promisify(scryptCallback);
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64) as Buffer;
  return salt + ":" + key.toString("hex");
}
export async function verify(password: string, stored: string) {
  const [salt, hex] = stored.split(":");
  if (!salt || !hex || !/^[a-f0-9]{128}$/.test(hex)) return false;
  const key = await scrypt(password, salt, 64) as Buffer;
  return timingSafeEqual(key, Buffer.from(hex, "hex"));
}
export type Principal = { id: string; companyId: string; role: string; workerId: string | null; mustChange: boolean };
declare global { namespace Express { interface Request { principal?: Principal; rawBody?: Buffer } } }
const cookieName = "hr_session";
function cookie(req: Request) {
  return (req.headers.cookie || "").split(";").map(s => s.trim()).find(s => s.startsWith(cookieName + "="))?.slice(cookieName.length + 1) || "";
}
function setCookie(res: Response, token: string, maxAge: number) {
  res.cookie(cookieName, token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge });
}
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.headers.origin;
    let valid = true;
    try { if (origin) valid = new URL(origin).host === req.headers.host; } catch { valid = false; }
    if (!valid || !req.is("application/json")) {
      res.status(403).json({ error: "Same-origin JSON requests required." }); return;
    }
  }
  next();
}
export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const token = cookie(req);
    const session = token && /^[a-f0-9]{64}$/.test(token) ? await db.authSession.findUnique({
      where: { tokenHash: hashToken(token) }, include: { account: true },
    }) : null;
    if (!session || session.expiresAt <= new Date()) {
      res.status(401).json({ error: "Sign in required." }); return;
    }
    const a = session.account;
    req.principal = { id: a.id, companyId: a.companyId, role: a.role, workerId: a.workerId, mustChange: a.mustChange };
    if (a.mustChange && !["/session", "/password", "/logout"].includes(req.path)) {
      res.status(403).json({ error: "Change your temporary password first." }); return;
    }
    if (a.role === "WORKER" && !["/session", "/password", "/logout", "/workspace", "/worker-preview", "/assistant/worker"].includes(req.path) &&
        req.path !== `/worker-preview/${a.workerId}` && req.path !== `/worker-preview/${a.workerId}/queries`) {
      res.status(403).json({ error: "Access denied." }); return;
    }
    if (!["ADMIN", "CONTRACTOR", "WORKER"].includes(a.role)) { res.status(403).json({ error: "Access denied." }); return; }
    if (req.path.startsWith("/accounts") && a.role !== "ADMIN") { res.status(403).json({ error: "Admin access required." }); return; }
    const billing = await subscription(a.companyId);
    if (["EXPIRED", "SUSPENDED", "UNASSIGNED"].includes(billing.status) &&
        !["/session", "/password", "/logout", "/workspace", "/subscription", "/subscription/request"].includes(req.path)) {
      res.status(402).json({ error: "Company subscription needs renewal. Open Billing." }); return;
    }
    let contractorId = a.contractorId;
    if (a.role === "WORKER" && a.workerId) {
      const worker = await db.worker.findFirst({ where: { id: a.workerId, companyId: a.companyId }, select: { contractorId: true } });
      contractorId = worker?.contractorId ?? null;
    }
    if (a.role === "ADMIN") {
      const selected = req.headers["x-contractor-id"] || req.query.contractorId;
      if (typeof selected === "string" && selected) contractorId = selected;
    }
    const contractor = await db.contractor.findFirst({ where: { companyId: a.companyId, ...(contractorId ? { id: contractorId } : {}) }, orderBy: { createdAt: "asc" } });
    if (!contractor) { res.status(403).json({ error: "Company workspace is unavailable." }); return; }
    const archive = await db.workbookArchive.findFirst({ where: { companyId: a.companyId, contractorId: contractor.id }, orderBy: { importedAt: "desc" } });
    inWorkspace({ companyId: a.companyId, contractorId: contractor.id, archiveId: archive?.id ?? a.companyId, actorId: a.id }, next);
  } catch { res.status(503).json({ error: "Authentication unavailable." }); }
}
const attempts = new Map<string, { count: number; until: number }>();
const registrations = new Map<string, { count: number; until: number }>();
const recoveryAttempts = new Map<string, { count: number; until: number }>();
const validEmail = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const validCompany = (s: string) => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
async function resolveCompanyId(value: string) {
  const input = value.trim();
  if (validCompany(input)) return { id: input, error: "" };
  if (!input || input.length > 150) return { id: "", error: "Enter your company name or company ID." };
  const matches = await db.company.findMany({ where: { name: { equals: input, mode: "insensitive" } }, select: { id: true }, take: 2 });
  if (matches.length > 1) return { id: "", error: "More than one company has that name. Enter the company ID instead." };
  return matches.length ? { id: matches[0].id, error: "" } : { id: "", error: "Company not found. Check its name or company ID." };
}
function recoveryConfigured() {
  try {
    const url = new URL(process.env.PUBLIC_APP_URL || "");
    return Boolean(process.env.RESEND_API_KEY && process.env.RECOVERY_FROM_EMAIL &&
      (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) &&
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash);
  } catch { return false; }
}
export async function setRecoveryEmail(req: Request, res: Response) {
  const p = req.principal!, email = String(req.body.email || "").trim().toLowerCase();
  if (p.role === "WORKER" || !validEmail(email)) { res.status(400).json({ error: "Enter a valid email address." }); return; }
  const account = await db.authAccount.findUniqueOrThrow({ where: { id: p.id } });
  const current = String(req.body.currentPassword || "");
  if (current.length > 128 || !await verify(current, account.password)) {
    res.status(400).json({ error: "Current password required." }); return;
  }
  await db.$transaction([
    db.authAccount.update({ where: { id: p.id }, data: { recoveryEmail: email, resetTokenHash: null, resetExpiresAt: null } }),
    db.auditEvent.create({ data: { companyId: p.companyId, actorId: p.id, entity: "AuthAccount", entityId: p.id,
      action: "UPDATE", reason: "Recovery email updated" } }),
  ]);
  res.json({ ok: true });
}
export async function requestRecovery(req: Request, res: Response) {
  if (!recoveryConfigured()) { res.status(503).json({ error: "Email recovery is not configured. Contact your administrator." }); return; }
  const key = req.ip || "local", now = Date.now(), prior = recoveryAttempts.get(key);
  if (prior && prior.until > now && prior.count >= 5) {
    res.status(429).json({ error: "Try again in 15 minutes." }); return;
  }
  recoveryAttempts.set(key, { count: prior && prior.until > now ? prior.count + 1 : 1,
    until: prior && prior.until > now ? prior.until : now + 900000 });
  const companyInput = String(req.body.companyId || ""), username = String(req.body.username || "").trim().toLowerCase();
  const email = String(req.body.email || "").trim().toLowerCase();
  const reply = () => res.json({ ok: true });
  if (username.length > 100 || !validEmail(email)) { reply(); return; }
  const company = await resolveCompanyId(companyInput);
  if (!company.id) { reply(); return; }
  const companyId = company.id;
  const account = await db.authAccount.findUnique({ where: { companyId_username: { companyId, username } } });
  if (!account || account.role === "WORKER" || account.recoveryEmail !== email) { reply(); return; }
  // Avoid issuing repeated messages for the same account during the active window.
  if (account.resetExpiresAt && account.resetExpiresAt.getTime() > now + 14 * 60000) { reply(); return; }
  const token = randomBytes(32).toString("hex"), tokenHash = hashToken(token);
  await db.authAccount.update({ where: { id: account.id }, data: { resetTokenHash: tokenHash, resetExpiresAt: new Date(now + 15 * 60000) } });
  const link = new URL("/", process.env.PUBLIC_APP_URL);
  link.hash = "reset=" + token;
  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RECOVERY_FROM_EMAIL, to: [email], subject: "Workforce password reset",
        text: "Use this link within 15 minutes to reset your Workforce password. If you did not request it, ignore this email.\n\n" + link.toString() }),
    });
    if (!result.ok) throw new Error("Delivery failed.");
  } catch {
    await db.authAccount.updateMany({ where: { id: account.id, resetTokenHash: tokenHash },
      data: { resetTokenHash: null, resetExpiresAt: null } });
    // Keep the response identical for unknown accounts and delivery failures.
  }
  reply();
}
export async function finishRecovery(req: Request, res: Response) {
  const key = "finish:" + (req.ip || "local"), now = Date.now(), prior = recoveryAttempts.get(key);
  if (prior && prior.until > now && prior.count >= 10) {
    res.status(429).json({ error: "Try again in 15 minutes." }); return;
  }
  recoveryAttempts.set(key, { count: prior && prior.until > now ? prior.count + 1 : 1,
    until: prior && prior.until > now ? prior.until : now + 900000 });
  const token = String(req.body.token || ""), password = String(req.body.password || "");
  if (!/^[a-f0-9]{64}$/.test(token) || password.length < 10 || password.length > 128) {
    res.status(400).json({ error: "Use a valid reset link and a password of 10–128 characters." }); return;
  }
  const tokenHash = hashToken(token);
  const candidate = await db.authAccount.findUnique({ where: { resetTokenHash: tokenHash } });
  if (!candidate || candidate.role === "WORKER" || !candidate.resetExpiresAt || candidate.resetExpiresAt <= new Date()) {
    res.status(400).json({ error: "This reset link has expired or was already used." }); return;
  }
  const passwordHash = await hashPassword(password);
  const success = await db.$transaction(async tx => {
    const account = await tx.authAccount.findUnique({ where: { resetTokenHash: tokenHash } });
    if (!account || account.role === "WORKER" || !account.resetExpiresAt || account.resetExpiresAt <= new Date()) return false;
    const updated = await tx.authAccount.updateMany({ where: { id: account.id, resetTokenHash: tokenHash, resetExpiresAt: { gt: new Date() } },
      data: { password: passwordHash, mustChange: false, failures: 0, lockedUntil: null, resetTokenHash: null, resetExpiresAt: null } });
    if (!updated.count) return false;
    await tx.authSession.deleteMany({ where: { accountId: account.id } });
    await tx.auditEvent.create({ data: { companyId: account.companyId, actorId: account.id, entity: "AuthAccount",
      entityId: account.id, action: "UPDATE", reason: "Password recovered by email" } });
    return true;
  });
  if (!success) { res.status(400).json({ error: "This reset link has expired or was already used." }); return; }
  res.json({ ok: true });
}
export async function registerCompany(req: Request, res: Response) {
  const key = req.ip || "local", now = Date.now(), prior = registrations.get(key);
  if (prior && prior.until > now && prior.count >= 5) {
    res.status(429).json({ error: "Too many registrations. Try again in 15 minutes." }); return;
  }
  registrations.set(key, { count: prior && prior.until > now ? prior.count + 1 : 1, until: now + 900000 });
  try {
    const name = String(req.body.name || "").trim(), state = String(req.body.state || "").trim();
    const sector = String(req.body.sector || "").trim(), username = String(req.body.username || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!name || !state || !sector || name.length > 150 || state.length > 100 || sector.length > 100 ||
        !/^[a-z0-9@._-]{3,100}$/.test(username) || !validEmail(email) || password.length < 10 || password.length > 128)
      throw new Error("Enter company details, a valid email and username, and a password of 10–128 characters.");
    const hash = await hashPassword(password);
    const company = await db.$transaction(async tx => {
      const c = await tx.company.create({ data: { name, state, sector } });
      await tx.contractor.create({ data: { companyId: c.id, name } });
      await startTrial(tx, c.id);
      const account = await tx.authAccount.create({ data: { companyId: c.id, username, role: "ADMIN", password: hash, recoveryEmail: email, mustChange: false } });
      await tx.auditEvent.create({ data: { companyId: c.id, actorId: account.id, entity: "Company", entityId: c.id,
        action: "CREATE", reason: "Company self-registration" } });
      return c;
    });
    res.status(201).json({ companyId: company.id, username });
  } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Registration failed." }); }
}
export async function createCompany(input: { name: string; state: string; sector: string; username: string }, actorId: string) {
  const name = String(input.name || "").trim(), state = String(input.state || "").trim(), sector = String(input.sector || "").trim();
  const username = String(input.username || "").trim().toLowerCase();
  if (!name || !state || !sector || name.length > 150 || state.length > 100 || sector.length > 100 ||
      !/^[a-z0-9@._-]{3,100}$/.test(username)) throw new Error("Enter company details and a valid admin username.");
  const temporary = randomBytes(18).toString("base64url");
  const password = await hashPassword(temporary);
  return db.$transaction(async tx => {
    const company = await tx.company.create({ data: { name, state, sector } });
    await tx.contractor.create({ data: { companyId: company.id, name } });
    await startTrial(tx, company.id);
    await tx.authAccount.create({ data: { companyId: company.id, username, role: "ADMIN", password, mustChange: true } });
    await tx.auditEvent.create({ data: { companyId: company.id, actorId, entity: "Company", entityId: company.id,
      action: "CREATE", reason: "Company workspace created" } });
    return { companyId: company.id, username, temporary };
  });
}
export async function login(req: Request, res: Response) {
  const username = String(req.body.username || "").trim().toLowerCase(), password = String(req.body.password || "");
  const key = req.ip || "local", now = Date.now(), a = attempts.get(key);
  if (a && a.until > now && a.count >= 10) { res.status(429).json({ error: "Try again in 15 minutes." }); return; }
  if (username.length > 100 || password.length > 200) { res.status(400).json({ error: "Invalid credentials." }); return; }
  const company = await resolveCompanyId(String(req.body.companyId || ""));
  if (!company.id) { res.status(401).json({ error: company.error }); return; }
  const companyId = company.id;
  const account = await db.authAccount.findUnique({ where: { companyId_username: { companyId, username } } });
  if (account?.lockedUntil && account.lockedUntil > new Date()) {
    res.status(429).json({ error: "This account is temporarily locked after failed sign-ins. Wait for the lock to expire or ask your company administrator to reset the password." }); return;
  }
  if (!account || !await verify(password, account.password)) {
    attempts.set(key, { count: a && a.until > now ? a.count + 1 : 1, until: now + 900000 });
    if (account && (!account.lockedUntil || account.lockedUntil <= new Date())) {
      const failures = account.lockedUntil ? 1 : account.failures + 1;
      await db.authAccount.update({ where: { id: account.id }, data: { failures, lockedUntil: failures >= 5 ? new Date(now + 900000) : null } });
    }
    res.status(401).json({ error: "Invalid sign-in details. Check the company name or ID, username, and password or PIN." }); return;
  }
  const portal = req.body.portal;
  if ((portal === "worker" && account.role !== "WORKER") ||
      (portal === "contractor" && account.role === "WORKER")) {
    res.status(401).json({ error: "Use the sign-in page for your account type." }); return;
  }
  attempts.delete(key);
  const token = randomBytes(32).toString("hex");
  await db.$transaction([
    db.authAccount.update({ where: { id: account.id }, data: { failures: 0, lockedUntil: null } }),
    db.authSession.create({ data: { tokenHash: hashToken(token), accountId: account.id, expiresAt: new Date(now + 28800000) } }),
  ]);
  setCookie(res, token, 28800000);
  res.json({ role: account.role, workerId: account.workerId, mustChange: account.mustChange });
}
export async function changePassword(req: Request, res: Response) {
  const p = req.principal!, password = String(req.body.password || "");
  const valid = p.role === "WORKER" ? /^\d{6,12}$/.test(password) : password.length >= 10 && password.length <= 128;
  if (!valid) { res.status(400).json({ error: p.role === "WORKER" ? "Use a 6–12 digit PIN." : "Use 10–128 characters." }); return; }
  const account = await db.authAccount.findUniqueOrThrow({ where: { id: p.id } });
  if (!p.mustChange && !await verify(String(req.body.currentPassword || ""), account.password)) {
    res.status(400).json({ error: "Current password required." }); return;
  }
  if (await verify(password, account.password)) { res.status(400).json({ error: "Choose a different password." }); return; }
  const token = randomBytes(32).toString("hex");
  await db.$transaction([
    db.authAccount.update({ where: { id: p.id }, data: { password: await hashPassword(password), mustChange: false, resetTokenHash: null, resetExpiresAt: null } }),
    db.authSession.deleteMany({ where: { accountId: p.id } }),
    db.authSession.create({ data: { tokenHash: hashToken(token), accountId: p.id, expiresAt: new Date(Date.now() + 28800000) } }),
  ]);
  setCookie(res, token, 28800000); res.json({ ok: true });
}
export async function logout(req: Request, res: Response) {
  await db.authSession.deleteMany({ where: { tokenHash: hashToken(cookie(req)) } });
  res.clearCookie(cookieName, { path: "/" }); res.json({ ok: true });
}
export async function createAccount(username: string, role: string, workerId?: string, contractorId?: string) {
  username = username.trim().toLowerCase();
  if (!/^[a-z0-9@._-]{3,100}$/.test(username) || !["ADMIN", "CONTRACTOR", "WORKER"].includes(role)) throw new Error("Invalid account.");
  if (role === "CONTRACTOR") {
    const contractor = await db.contractor.findFirst({ where: { companyId: workspace().companyId, id: contractorId || workspace().contractorId } });
    if (!contractor) throw new Error("Contractor not found.");
    contractorId = contractor.id;
    if (await db.authAccount.findFirst({ where: { companyId: workspace().companyId, contractorId, role } }))
      throw new Error("This contractor already has a login.");
  }
  if (role === "WORKER") {
    if (!workerId || !/^[a-f0-9-]{36}$/i.test(workerId)) throw new Error("Select a worker.");
    const worker = await db.worker.findFirst({ where: { id: workerId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
    if (!worker) throw new Error("Worker not found.");
    if (await db.authAccount.findFirst({ where: { companyId: workspace().companyId, workerId } })) throw new Error("Worker already has an account.");
  }
  const temporary = role === "WORKER" ? String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0") : randomBytes(18).toString("base64url");
  await db.authAccount.create({ data: { companyId: workspace().companyId, username, role, workerId: role === "WORKER" ? workerId : null,
    contractorId: role === "CONTRACTOR" ? contractorId : null,
    password: await hashPassword(temporary), mustChange: true } });
  return { username, temporary };
}
export async function resetAccount(id: string) {
  const account = await db.authAccount.findFirst({ where: { id, companyId: workspace().companyId } });
  if (!account) throw new Error("Account not found.");
  const temporary = account.role === "WORKER" ? String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0") : randomBytes(18).toString("base64url");
  await db.$transaction([
    db.authAccount.update({ where: { id }, data: { password: await hashPassword(temporary), mustChange: true, failures: 0, lockedUntil: null, resetTokenHash: null, resetExpiresAt: null } }),
    db.authSession.deleteMany({ where: { accountId: id } }),
  ]);
  return { temporary };
}
export async function workerAccess(workerId: string, username?: string) {
  if (!/^[a-f0-9-]{36}$/i.test(workerId)) throw new Error("Invalid worker.");
  const worker = await db.worker.findFirst({ where: { id: workerId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
  if (!worker) throw new Error("Worker not found.");
  const account = await db.authAccount.findFirst({ where: { companyId: workspace().companyId, workerId, role: "WORKER" } });
  if (username !== undefined) {
    if (account) throw new Error("Worker already has a login.");
    return createAccount(username, "WORKER", workerId);
  }
  if (!account) throw new Error("Create a worker login first.");
  return { username: account.username, ...await resetAccount(account.id) };
}
export async function workerAccessList() {
  return db.authAccount.findMany({ where: { companyId: workspace().companyId, role: "WORKER",
    workerId: { in: (await db.worker.findMany({ where: { companyId: workspace().companyId, contractorId: workspace().contractorId },
      select: { id: true } })).map(w => w.id) } }, select: { workerId: true, username: true, mustChange: true } });
}
export async function createMissingWorkerLogins() {
  const { companyId, contractorId } = workspace();
  return db.$transaction(async tx => {
    const workers = await tx.worker.findMany({ where: { companyId, contractorId }, select: { id: true, name: true, workerCode: true } });
    const accounts = await tx.authAccount.findMany({ where: { companyId }, select: { workerId: true, username: true } });
    const linked = new Set(accounts.map(a => a.workerId)), names = new Set(accounts.map(a => a.username));
    const issued: { name: string; code: string; username: string; temporary: string }[] = [];
    for (const worker of workers) {
      if (linked.has(worker.id)) continue;
      let username = worker.workerCode.toLowerCase();
      if (!/^[a-z0-9@._-]{3,100}$/.test(username) || names.has(username)) username = "w-" + worker.id.replace(/-/g, "");
      const temporary = String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0");
      await tx.authAccount.create({ data: { companyId, workerId: worker.id, username, role: "WORKER",
        password: await hashPassword(temporary), mustChange: true } });
      names.add(username); issued.push({ name: worker.name, code: worker.workerCode, username, temporary });
    }
    return issued;
  }, { isolationLevel: "Serializable", timeout: 120000 });
}
export async function accounts() {
  return db.authAccount.findMany({ where: { companyId: workspace().companyId }, select: {
    id: true, username: true, role: true, workerId: true, mustChange: true,
  }, orderBy: { username: "asc" } });
}
