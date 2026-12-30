import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, finishRecovery } from "../backend/src/auth.ts";

test("password hashes use a unique salt and do not store plaintext", async () => {
  const a = await hashPassword("fictional-test-password");
  const b = await hashPassword("fictional-test-password");
  assert.match(a, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes("fictional-test-password"));
});

test("malformed recovery links are rejected before database access", async () => {
  let status, body;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  await finishRecovery({ ip: "test-invalid-token", body: { token: "invalid", password: "fictional-password" } }, res);
  assert.equal(status, 400);
  assert.ok(body.error);
});
