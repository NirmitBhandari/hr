import "dotenv/config";
import { db } from "./dashboard.js";
import { hashPassword } from "./auth.js";
const username = String(process.env.PLATFORM_ADMIN_USERNAME || "").trim().toLowerCase();
const password = String(process.env.PLATFORM_ADMIN_PASSWORD || "");
try {
  if (!/^[a-z0-9@._-]{3,100}$/.test(username) || password.length < 10 || password.length > 128)
    throw new Error("Set PLATFORM_ADMIN_USERNAME and PLATFORM_ADMIN_PASSWORD (10–128 characters) in your local environment.");
  if (await db.platformAdmin.findUnique({ where: { username } })) throw new Error("This platform administrator already exists.");
  await db.platformAdmin.create({ data: { username, password: await hashPassword(password) } });
  console.log("Platform administrator created.");
} finally { await db.$disconnect(); }
