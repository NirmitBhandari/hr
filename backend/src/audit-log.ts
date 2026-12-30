import { db } from "./dashboard.js";

const privateKeys = /password|pin|token|secret|hash/i;
function safeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    if (Array.isArray(value)) return value.map(safeValue);
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !privateKeys.test(key)).map(([key, item]) => [key, safeValue(item)]));
  }
  return value;
}

export async function companyActivity(companyId: string) {
  const events = await db.auditEvent.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 500 });
  const actorIds = [...new Set(events.map(event => event.actorId).filter(id => id !== "system" && id !== "local-mvp"))];
  const accounts = await db.authAccount.findMany({ where: { companyId, id: { in: actorIds } },
    select: { id: true, username: true, role: true, contractorId: true } });
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const contractorIds = [...new Set(accounts.flatMap(account => account.contractorId ? [account.contractorId] : []))];
  const contractors = await db.contractor.findMany({ where: { companyId, id: { in: contractorIds } }, select: { id: true, name: true } });
  const contractorById = new Map(contractors.map(contractor => [contractor.id, contractor.name]));
  return events.map(event => {
    const account = accountById.get(event.actorId);
    return { id: event.id, actor: account?.username ?? (event.actorId === "system" ? "System" : "Legacy or unknown account"),
      role: account?.role ?? "", contractor: account?.contractorId ? contractorById.get(account.contractorId) ?? "" : "",
      action: event.action, entity: event.entity, entityId: event.entityId, reason: event.reason,
      before: safeValue(event.before), after: safeValue(event.after), createdAt: event.createdAt.toISOString() };
  });
}
