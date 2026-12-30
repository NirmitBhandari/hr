import "dotenv/config";
import { createAccount, accounts } from "./auth.js";
import { db } from "./dashboard.js";
try {
  const existing = await accounts();
  for (const [name, role] of [["admin", "ADMIN"], ["contractor", "CONTRACTOR"]]) {
    if (existing.some(a => a.username === name)) continue;
    const a = await createAccount(name, role);
    console.log(`${role} username: ${a.username}  temporary password: ${a.temporary}`);
  }
  console.log("Existing accounts were left unchanged. Save temporary passwords privately.");
} finally { await db.$disconnect(); }
