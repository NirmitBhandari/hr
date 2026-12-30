import test from "node:test";
import assert from "node:assert/strict";
import { aiEnabled, embeddingKey, embeddings, generate } from "../backend/src/ai-provider.ts";

test("NVIDIA provider uses hosted chat and distinct query/passage embeddings", async () => {
  const saved = { ...process.env }, original = globalThis.fetch;
  const calls = [];
  try {
    process.env.AI_PROVIDER = "nvidia";
    process.env.RAG_AI_ENABLED = "true";
    process.env.NVIDIA_API_KEY = "test-only";
    delete process.env.NVIDIA_CHAT_MODEL;
    delete process.env.NVIDIA_EMBED_MODEL;
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body); calls.push({ url, body });
      return new Response(JSON.stringify(String(url).endsWith("/embeddings") ?
        { data: [{ index: 0, embedding: [1, 0] }] } : { choices: [{ message: { content: "Answer" } }] }));
    };
    assert.equal(aiEnabled(), true);
    assert.equal(embeddingKey(), "nvidia:nvidia/nemotron-3.5-embed-1b");
    await embeddings(["policy"], "passage");
    await embeddings(["question"], "query");
    assert.equal(await generate("Answer safely", "question"), "Answer");
    assert.equal(calls[0].body.input_type, "passage");
    assert.equal(calls[1].body.input_type, "query");
    assert.equal(calls[2].body.model, "nvidia/nemotron-3-ultra-550b-a55b");
    assert.equal(calls[2].url, "https://integrate.api.nvidia.com/v1/chat/completions");
  } finally {
    globalThis.fetch = original;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
