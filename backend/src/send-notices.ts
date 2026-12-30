import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { dispatchConfiguredNotices } from "./notifications.js";
const db = new PrismaClient();
try { console.log(await dispatchConfiguredNotices(db)); }
finally { await db.$disconnect(); }
