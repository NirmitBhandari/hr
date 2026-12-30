import test from "node:test";
import assert from "node:assert/strict";
import { calculatePayExtras, validateContributions } from "../backend/src/pay-contributions.ts";
import { testRule } from "../backend/src/company-pay-rules.ts";

const pf = { scheme: "PF", basis: "BASE", employeeRate: "10", employerRate: "12", cap: "600",
  rounding: "PAISE", scope: "ALL", source: "Fictional test policy" };
const esi = { scheme: "ESI", basis: "GROSS", employeeRate: "0.5", employerRate: "3", rounding: "CEIL_RUPEE",
  scope: "CODES", codes: ["W-1"], source: "Fictional test policy" };
const allowances = [{ label: "Site allowance", kind: "FIXED", value: "100", base: "BASE", source: "Fictional test policy" }];

test("allowances increase gross and employee shares reduce net independently of employer shares", () => {
  const result = testRule("BASE", "GROSS", [], null, allowances, [pf, esi]);
  assert.equal(result.gross, "1100.00");
  assert.equal(result.net, "1034.00");
  assert.deepEqual(result.employeeContributions.map(c => c.value), ["60.00", "6.00"]);
  assert.deepEqual(result.employerContributions.map(c => c.amount), ["72.00", "33.00"]);
});

test("eligibility, caps and rounding are explicit", () => {
  const result = calculatePayExtras({ allowances, contributions: [pf, esi] }, "800", "800", "W-2");
  assert.equal(result.gross, "900.00");
  assert.deepEqual(result.deductions.map(c => c.value), ["60.00"]);
  assert.deepEqual(result.employerContributions.map(c => c.amount), ["72.00"]);
  assert.throws(() => validateContributions([pf, pf]));
  assert.throws(() => validateContributions([{ ...esi, codes: [] }]));
  assert.throws(() => validateContributions([{ ...pf, source: "" }]));
});
