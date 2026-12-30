import { createServer } from "vite";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const browser = process.env.BROWSER_EXE || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const run = promisify(execFile);
const profile = await mkdtemp(join(tmpdir(), "worker-portal-browser-"));
let server;
try {
  server = await createServer({ root: resolve("frontend"), server: { host: "127.0.0.1", port: 5198, strictPort: true } });
  await server.listen();
  const results = [];
  for (const width of [390, 768, 1280]) {
    for (let i = 0; i < 3; i++) {
      const { stdout } = await run(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
        "--user-data-dir=" + profile, "--window-size=1400,950", "--virtual-time-budget=3000",
        "--dump-dom", "http://127.0.0.1:5198/portal-measure-frame.html?width=" + width], { timeout: 30000, maxBuffer: 5_000_000 });
      const match = /<pre id="measurement"[^>]*>([^<]+)<\/pre>/.exec(stdout);
      if (!match) throw new Error("Browser did not produce a measurement. DOM ending: " + stdout.slice(-3500));
      results.push({ requestedWidth: width, ...JSON.parse(match[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&")) });
    }
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  if (server) await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
