import "dotenv/config";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";

if (process.env.RUN_DB_SMOKE !== "1") throw new Error("Set RUN_DB_SMOKE=1 to use a temporary database.");
const url = new URL(process.env.DATABASE_URL);
const name = "workforce_bench_" + randomUUID().replaceAll("-", "");
const target = new URL(url); target.pathname = "/" + name;
const pgEnv = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432",
  PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: "postgres" };
const pg = cmd => process.env.PG_BIN ? join(process.env.PG_BIN, cmd + (process.platform === "win32" ? ".exe" : "")) : cmd;
function run(command, args, env, output = false) {
  const result = spawnSync(command, args, { env, encoding: "utf8" });
  if (output && result.stdout) process.stdout.write(result.stdout);
  if (result.error || result.status !== 0) throw new Error(command + " failed. Check local PostgreSQL tools and permissions.");
}
let created = false;
try {
  run(pg("createdb"), ["--maintenance-db", "postgres", name], pgEnv); created = true;
  const env = { ...process.env, DATABASE_URL: target.toString() };
  run(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], env);
  const script = process.argv[2] === "--pay-extras" ? "tests/smoke-pay-extras.ts" :
    process.argv[2] === "--company-import" ? "tests/smoke-company-import.ts" : "tests/benchmark-workforce.ts";
  run(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), script], env, true);
} finally {
  if (created) run(pg("dropdb"), ["--maintenance-db", "postgres", name], pgEnv);
}
