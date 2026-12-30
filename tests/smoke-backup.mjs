import "dotenv/config";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import assert from "node:assert/strict";
if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 to create temporary test databases.");
const original = new URL(process.env.DATABASE_URL);
const suffix = randomUUID().replaceAll("-", "");
const names = [`workforce_test_src_${suffix}`, `workforce_test_dst_${suffix}`];
const urls = names.map(name => { const url = new URL(original); url.pathname = "/" + name; return url.toString(); });
const pgEnv = { ...process.env, PGHOST: original.hostname, PGPORT: original.port || "5432",
  PGUSER: decodeURIComponent(original.username), PGPASSWORD: decodeURIComponent(original.password), PGDATABASE: "postgres" };
const pg = name => process.env.PG_BIN ? join(process.env.PG_BIN, name + (process.platform === "win32" ? ".exe" : "")) : name;
function run(command, args, env) {
  const result = spawnSync(command, args, { env, encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error(`${command} failed. Check PostgreSQL tools and local database permissions.`);
  return result.stdout;
}
const created = [], dir = await mkdtemp(join(tmpdir(), "workforce-backup-test-"));
try {
  for (const name of names) { run(pg("createdb"), ["--maintenance-db", "postgres", name], pgEnv); created.push(name); }
  const env = { ...process.env, DATABASE_URL: urls[0], RESTORE_DATABASE_URL: urls[1], BACKUP_DIR: dir };
  run(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], env);
  const source = new PrismaClient({ datasources: { db: { url: urls[0] } } });
  try { await source.company.create({ data: { name: "Synthetic backup test", state: "Punjab", sector: "Test" } }); }
  finally { await source.$disconnect(); }
  run(process.execPath, ["scripts/database-backup.mjs", "backup"], env);
  const dump = (await readdir(dir)).find(f => f.endsWith(".dump")); assert.ok(dump);
  run(process.execPath, ["scripts/database-backup.mjs", "restore", join(dir, dump)], env);
  const restored = new PrismaClient({ datasources: { db: { url: urls[1] } } });
  try { assert.equal(await restored.company.count(), 1); } finally { await restored.$disconnect(); }
  console.log("Synthetic backup and isolated restore passed.");
} finally {
  for (const name of created.reverse()) run(pg("dropdb"), ["--maintenance-db", "postgres", name], pgEnv);
  await rm(dir, { recursive: true, force: true });
}
