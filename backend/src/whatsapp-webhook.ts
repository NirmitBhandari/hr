import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { db } from "./dashboard.js";

export function verifyWebhook(req: Request, res: Response) {
  const token = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!token || req.query["hub.mode"] !== "subscribe" || req.query["hub.verify_token"] !== token) {
    res.sendStatus(403); return;
  }
  res.type("text/plain").send(String(req.query["hub.challenge"] || ""));
}
export async function receiveWebhook(req: Request, res: Response) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const companyId = process.env.WHATSAPP_COMPANY_ID;
  const signature = req.get("x-hub-signature-256") || "";
  if (!secret || !phoneId || !companyId || !req.rawBody || !/^sha256=[a-f0-9]{64}$/.test(signature)) { res.sendStatus(403); return; }
  const expected = createHmac("sha256", secret).update(req.rawBody).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) { res.sendStatus(403); return; }
  const order: Record<string, number> = { ACCEPTED: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };
  try {
    for (const entry of req.body.entry || []) for (const change of entry.changes || []) {
      const value = change.value;
      if (String(value?.metadata?.phone_number_id) !== phoneId) continue;
      for (const status of value.statuses || []) {
        const next = String(status.status).toUpperCase();
        if (!["SENT", "DELIVERED", "READ", "FAILED"].includes(next) || !status.id) continue;
        const allowed = Object.keys(order).filter(s => order[s] < order[next] && s !== "FAILED");
        if (next === "FAILED") allowed.splice(0, allowed.length, "ACCEPTED", "SENT");
        await db.notification.updateMany({ where: { companyId, providerId: String(status.id), status: { in: allowed } },
          data: { status: next } });
      }
    }
    res.sendStatus(200);
  } catch { res.sendStatus(503); }
}
