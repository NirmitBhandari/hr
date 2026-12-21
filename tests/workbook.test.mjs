import test from "node:test";
import assert from "node:assert/strict";
import { numeric, sumHours, extraPay } from "../backend/src/workbook.ts";

test("reads cached numbers and leaves Excel errors unknown", () => {
  assert.equal(numeric({ formula: "A1+B1", result: 8.5 }), "8.5");
  assert.equal(numeric(" 12,345 "), "12345");
  assert.equal(numeric({ error: "#REF!" }), null);
  assert.equal(numeric(null), null);
});

test("sums fictional attendance with decimal arithmetic", () => {
  assert.equal(sumHours([8, 6.5, null, 9]), "23.50");
});

test("calculates the illustrative 1x extra-hours estimate", () => {
  assert.equal(extraPay("24000", 30, 2), "200.00");
  assert.equal(extraPay("400", 30, 2), "100.00");
});
