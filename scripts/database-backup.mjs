import "dotenv/config";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { resolve, join } from "node:path";

function connection(value) {
  if (!value) throw new Error("DATABASE_URL is required.");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.pathname.slice(1)) throw new Error("Invalid PostgreSQL URL.");
  return { url, env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(url.searchParams.get("sslmode") ? { PGSSLMODE: url.searchParams.get("sslmode") } : {}) } };
}
function run(program, args, env) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.env.PG_BIN ? join(process.env.PG_BIN, process.platform === "win32" ? program + ".exe" : program) : program,
      args, { env, stdio: ["ignore", "ignore", "pipe"] });
    let error = ""; child.stderr.on("data", chunk => { error = (error + chunk).slice(-2000); });
    child.on("error", () => reject(new Error(`${program} could not be started. Install PostgreSQL command-line tools or set PG_BIN.`)));
    child.on("exit", code => code === 0 ? resolveRun() : reject(new Error(`${program} failed (${code}). ${error.replace(/postgres(?:ql)?:\/\/\S+/gi, "[connection]")}`)));
  });
}
const mode = process.argv[2] || "backup";
if (mode === "backup") {
  const { env } = connection(process.env.DATABASE_URL);
  const dir = resolve(process.env.BACKUP_DIR || "backups"); await mkdir(dir, { recursive: true });
  const file = join(dir, `workforce-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}.dump`);
  await run("pg_dump", ["--format=custom", "--file", file], env);
  await run("pg_restore", ["--list", file], env);
  const hash = createHash("sha256").update(await readFile(file)).digest("hex");
  await writeFile(file + ".sha256", hash + "\n", { flag: "wx" });
  console.log(`Backup created and archive listing verified: ${file}`);
} else if (mode === "restore") {
  const file = resolve(process.argv[3] || "");
  if (!process.argv[3] || !(await stat(file)).isFile()) throw new Error("Provide a backup file.");
  const expected = (await readFile(file + ".sha256", "utf8")).trim();
  if (createHash("sha256").update(await readFile(file)).digest("hex") !== expected) throw new Error("Backup checksum does not match.");
  const source = connection(process.env.DATABASE_URL), target = connection(process.env.RESTORE_DATABASE_URL);
  if (source.url.hostname === target.url.hostname && (source.url.port || "5432") === (target.url.port || "5432") &&
      source.url.pathname === target.url.pathname) throw new Error("Restore target must be a separate empty database.");
  const { PrismaClient } = await import("@prisma/client");
  const client = new PrismaClient({ datasources: { db: { url: process.env.RESTORE_DATABASE_URL } } });
  try {
    const tables = await client.$queryRaw`SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    if (tables[0].count !== 0) throw new Error("Restore target must be empty. Create a separate database first.");
    await run("pg_restore", ["--exit-on-error", "--no-owner", "--no-privileges", "--dbname", target.env.PGDATABASE, file], target.env);
    const [companies, workers] = await Promise.all([client.company.count(), client.worker.count()]);
    console.log(`Restore verified in the separate database. Companies ${companies}, workers ${workers}.`);
  } finally { await client.$disconnect(); }
} else throw new Error("Use backup or restore.");
