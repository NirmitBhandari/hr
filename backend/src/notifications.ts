import { workspace, inWorkspace } from "./workspace.js";
import { Prisma, PrismaClient } from "@prisma/client";

export async function setWhatsAppConsent(db: PrismaClient, workerId: string, phone: string, consent: boolean) {
  if (consent && !/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Enter a phone number in international format.");
  const worker = await db.worker.findFirst({ where: { id: workerId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
  if (!worker) throw new Error("Worker not found.");
  await db.$transaction(async tx => {
    await tx.worker.update({ where: { id: worker.id }, data: {
      whatsappPhone: consent ? phone : null, whatsappConsentAt: consent ? new Date() : null,
    } });
    await tx.notification.updateMany({ where: { companyId: workspace().companyId, workerId, status: "PENDING" },
      data: { status: "CANCELLED" } });
    await tx.auditEvent.create({ data: { companyId: workspace().companyId, actorId: "local-mvp", entity: "Worker",
      entityId: workerId, action: "WHATSAPP_CONSENT", after: { consent }, reason: "Worker consent setting updated" } });
  });
}

export async function queuePaymentNotice(tx: Prisma.TransactionClient, workerId: string, paymentId: string) {
  return queueNotice(tx, workerId, `payment:${paymentId}`, "PAYMENT_RECORDED", { paymentId });
}

export async function queueQueryNotice(tx: Prisma.TransactionClient, workerId: string, queryId: string) {
  return queueNotice(tx, workerId, `query:${queryId}`, "QUERY_RESOLVED", { queryId });
}

export async function queueAttendanceNotice(tx: Prisma.TransactionClient, workerId: string, eventId: string, day: string) {
  return queueNotice(tx, workerId, `attendance:${eventId}`, "ATTENDANCE_UPDATED", { day });
}

async function queueNotice(tx: Prisma.TransactionClient, workerId: string, eventKey: string,
  kind: string, payload: Prisma.InputJsonValue) {
  const worker = await tx.worker.findFirst({ where: {
    id: workerId, companyId: workspace().companyId, contractorId: workspace().contractorId,
    whatsappConsentAt: { not: null }, whatsappPhone: { not: null },
  } });
  if (!worker) return;
  await tx.notification.create({ data: {
    companyId: workspace().companyId, workerId, eventKey, kind, payload,
  } });
}

export async function notificationList(db: PrismaClient) {
  return db.notification.findMany({ where: { companyId: workspace().companyId, worker: { contractorId: workspace().contractorId } },
    select: { id: true, kind: true, status: true, createdAt: true, worker: { select: { name: true, workerCode: true } } },
    orderBy: { createdAt: "desc" }, take: 100 });
}

// The configured sender belongs to one company. Process its contractor workspaces only.
export async function dispatchConfiguredNotices(db: PrismaClient) {
  const companyId = process.env.WHATSAPP_COMPANY_ID;
  if (!companyId || !/^[a-f0-9-]{36}$/i.test(companyId)) throw new Error("Configure WHATSAPP_COMPANY_ID for the sender.");
  const contractors = await db.contractor.findMany({ where: { companyId }, select: { id: true } });
  let accepted = 0, inspected = 0;
  for (const contractor of contractors) {
    const result = await inWorkspace({ companyId, contractorId: contractor.id, archiveId: companyId }, () => dispatchNotices(db));
    accepted += result.accepted; inspected += result.inspected;
  }
  return { accepted, inspected };
}

// Explicit operator command only. A provider acceptance does not establish delivery.
export async function dispatchNotices(db: PrismaClient) {
  if (process.env.WHATSAPP_COMPANY_ID !== workspace().companyId) throw new Error("Sender company does not match this workspace.");
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phoneId, WHATSAPP_API_VERSION: version,
    WHATSAPP_PAYMENT_TEMPLATE: paymentTemplate, WHATSAPP_QUERY_TEMPLATE: queryTemplate,
    WHATSAPP_ATTENDANCE_TEMPLATE: attendanceTemplate, WHATSAPP_LANGUAGE: language } = process.env;
  if (process.env.WHATSAPP_SEND_ENABLED !== "true" || !token || !phoneId || !version || !paymentTemplate || !queryTemplate || !attendanceTemplate || !language)
    throw new Error("Live sending is disabled or WhatsApp configuration is incomplete.");
  if (!/^v\d+\.\d+$/.test(version) || !/^\d+$/.test(phoneId)) throw new Error("Invalid WhatsApp configuration.");
  const pending = await db.notification.findMany({ where: { companyId: workspace().companyId, status: "PENDING",
    worker: { contractorId: workspace().contractorId } }, take: 50 });
  let accepted = 0;
  for (const n of pending) {
    const claim = await db.notification.updateMany({ where: { id: n.id, status: "PENDING" }, data: { status: "SENDING" } });
    if (!claim.count) continue;
    const worker = await db.worker.findFirst({ where: { id: n.workerId, companyId: workspace().companyId, contractorId: workspace().contractorId } });
    const template = n.kind === "PAYMENT_RECORDED" ? paymentTemplate : n.kind === "QUERY_RESOLVED" ? queryTemplate :
      n.kind === "ATTENDANCE_UPDATED" ? attendanceTemplate : null;
    if (!worker?.whatsappPhone || !worker.whatsappConsentAt || !template) {
      await db.notification.update({ where: { id: n.id }, data: { status: "CANCELLED" } }); continue;
    }
    try {
      let parameters: { type: "text"; text: string }[] = [];
      if (process.env.WHATSAPP_TEMPLATE_PARAMETERS === "true") {
        const payload = n.payload as { paymentId?: string; day?: string; queryId?: string };
        if (n.kind === "PAYMENT_RECORDED" && payload.paymentId) {
          const payment = await db.payment.findFirst({ where: { id: payload.paymentId, companyId: n.companyId, workerId: n.workerId } });
          if (!payment) { await db.notification.update({ where: { id: n.id }, data: { status: "CANCELLED" } }); continue; }
          parameters = [payment.amount.toFixed(2), payment.paidOn.toISOString().slice(0, 10), payment.periodStart?.toISOString().slice(0, 7) ?? "Not recorded"]
            .map(text => ({ type: "text", text }));
        } else if (n.kind === "ATTENDANCE_UPDATED" && payload.day) parameters = [{ type: "text", text: payload.day }];
        else if (n.kind === "QUERY_RESOLVED" && payload.queryId) parameters = [{ type: "text", text: payload.queryId }];
      }
      const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: worker.whatsappPhone.slice(1),
          type: "template", template: { name: template, language: { code: language },
            ...(parameters.length ? { components: [{ type: "body", parameters }] } : {}) } }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json() as { messages?: { id: string }[] };
      const providerId = body.messages?.[0]?.id;
      await db.notification.update({ where: { id: n.id }, data: response.ok && providerId ?
        { status: "ACCEPTED", providerId, sentAt: new Date() } : { status: "FAILED" } });
      if (response.ok && providerId) accepted++;
    } catch {
      // A timeout may have occurred after acceptance. Never retry automatically.
      await db.notification.update({ where: { id: n.id }, data: { status: "UNKNOWN" } });
    }
  }
  return { accepted, inspected: pending.length };
}
