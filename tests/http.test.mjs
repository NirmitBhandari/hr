import test from "node:test";
import assert from "node:assert/strict";
import { requestJson } from "../frontend/src/http.ts";

test("empty and HTML responses give an actionable error", async () => {
  const original = globalThis.fetch;
  const storage = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: () => null };
  try {
    for (const response of [new Response("", { status: 200 }), new Response("<html>Not found</html>", { status: 404 })]) {
      globalThis.fetch = async () => response;
      await assert.rejects(() => requestJson("/api/assistant/guide", {}), /restart npm run dev/i);
    }
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "AI is disabled." }), { status: 400 });
    await assert.rejects(() => requestJson("/api/assistant/guide", {}), /AI is disabled/);
  } finally { globalThis.fetch = original; globalThis.sessionStorage = storage; }
});
