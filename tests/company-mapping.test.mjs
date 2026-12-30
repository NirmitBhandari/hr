import test from "node:test";
import assert from "node:assert/strict";
import { columnNumber, validateMapping, defaultMapping } from "../backend/src/company-mapping.ts";
import { version } from "../frontend/src/offline.ts";
import { attendanceVersion } from "../backend/src/dashboard.ts";

test("company mapping supports alternative layouts and rejects overlapping columns", () => {
  assert.equal(columnNumber("AQ"), 43);
  assert.equal(validateMapping({ ...defaultMapping, sheet: "Hours", codeColumn: "A", firstDayColumn: "D" }).sheet, "Hours");
  assert.throws(() => validateMapping({ ...defaultMapping, codeColumn: "M" }));
  assert.throws(() => validateMapping({ ...defaultMapping, firstDayColumn: "ZZ" }));
  assert.throws(() => validateMapping({ ...defaultMapping, restLabel: "HLD" }));
});
test("offline and server versions match for recorded and missing attendance", () => {
  for (const [status, hours] of [[undefined, undefined], ["PRESENT", "8.00"], ["ABSENT", "0"], ["HOLIDAY", null]]) {
    assert.equal(version(status, hours), attendanceVersion(status, hours));
  }
});
