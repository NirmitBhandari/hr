import test from "node:test";
import assert from "node:assert/strict";
import { shiftCutoff, shiftSeconds } from "../backend/src/shift-time.ts";

test("shift estimates use the India day boundary", () => {
  assert.equal(shiftCutoff("2026-12-24").toISOString(), "2026-12-24T18:30:00.000Z");
  const start = new Date("2026-12-24T17:30:00Z");
  assert.equal(shiftSeconds(start, new Date("2026-12-24T19:00:00Z"), "2026-12-24"), 3600);
  assert.equal(shiftSeconds(start, new Date("2026-12-24T17:29:00Z"), "2026-12-24"), 0);
});
