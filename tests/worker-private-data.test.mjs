import assert from "node:assert/strict";
import test from "node:test";
import { mergeWorkerPrivateDetails } from "../backend/src/worker-private-data.ts";

test("worker identity and bank details are encrypted and only masked for display", () => {
  const oldKey = process.env.WORKER_PII_KEY;
  process.env.WORKER_PII_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const saved = mergeWorkerPrivateDetails(null, null, { aadhaar: "1234 5678 9012", uan: "123456789012", bankName: "Example Bank" });
    assert.ok(saved.ciphertext);
    assert.equal(saved.ciphertext.includes("123456789012"), false);
    assert.deepEqual(saved.masked, {
      aadhaar: "••••••••9012", uan: "••••••••9012", esiNumber: "", bankName: "Example Bank", bankAccount: "", ifsc: "",
    });
    const updated = mergeWorkerPrivateDetails(saved.ciphertext, saved.fingerprints, { ifsc: "ABCD0123456" }, saved.masked);
    assert.deepEqual(updated.masked, {
      aadhaar: "••••••••9012", uan: "••••••••9012", esiNumber: "", bankName: "Example Bank", bankAccount: "", ifsc: "ABCD0123456",
    });
    assert.deepEqual(updated.fingerprints, saved.fingerprints);
  } finally {
    if (oldKey === undefined) delete process.env.WORKER_PII_KEY;
    else process.env.WORKER_PII_KEY = oldKey;
  }
});

test("invalid identifiers and missing encryption key fail closed", () => {
  const oldKey = process.env.WORKER_PII_KEY;
  process.env.WORKER_PII_KEY = Buffer.alloc(32, 9).toString("base64");
  try { assert.throws(() => mergeWorkerPrivateDetails(null, null, { aadhaar: "123" }), /Aadhaar must contain 12 digits/); }
  finally {
    if (oldKey === undefined) delete process.env.WORKER_PII_KEY;
    else process.env.WORKER_PII_KEY = oldKey;
  }
  delete process.env.WORKER_PII_KEY;
  try { assert.throws(() => mergeWorkerPrivateDetails(null, null, { bankName: "Example Bank" }), /Configure WORKER_PII_KEY/); }
  finally { if (oldKey !== undefined) process.env.WORKER_PII_KEY = oldKey; }
});
