import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { listenWithFallback } from "../backend/src/listen.ts";

test("server moves to the next port when the requested port is occupied", async () => {
  const occupied = express().listen(0, "127.0.0.1");
  await new Promise(resolve => occupied.once("listening", resolve));
  const address = occupied.address();
  assert.ok(address && typeof address !== "string");
  const app = express();
  app.get("/", (_req, res) => res.send("ready"));
  let fallback;
  try {
    fallback = await listenWithFallback(app, "127.0.0.1", address.port, 2);
    assert.equal(fallback.address().port, address.port + 1);
    const response = await fetch("http://127.0.0.1:" + (address.port + 1));
    assert.equal(await response.text(), "ready");
  } finally {
    await Promise.all([occupied, fallback].filter(Boolean).map(server => new Promise(resolve => server.close(resolve))));
  }
});
