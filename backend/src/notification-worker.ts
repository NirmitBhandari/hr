import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { db } from "./dashboard.js";
import { dispatchConfiguredNotices } from "./notifications.js";

if (process.env.WHATSAPP_SEND_ENABLED !== "true") throw new Error("Live sending is disabled.");
let stopped = false;
process.on("SIGINT", () => { stopped = true; });
process.on("SIGTERM", () => { stopped = true; });
try {
  while (!stopped) {
    try {
      const result = await dispatchConfiguredNotices(db);
      if (result.inspected) console.log(`Inspected ${result.inspected}; accepted ${result.accepted}.`);
    } catch (e) {
      console.error(e instanceof Error ? e.message : "Notification worker failed.");
    }
    if (!stopped) await sleep(15000);
  }
} finally { await db.$disconnect(); }
