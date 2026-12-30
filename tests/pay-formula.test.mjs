import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePayFormula as evaluate } from "../backend/src/pay-formula.ts";

test("reviewed formulas use decimal arithmetic and supported functions", () => {
  assert.equal(evaluate("=ROUND(BASE + MAX(0, HOURS-8)*RATE, 2)", { BASE: "800", HOURS: "10", RATE: "100" }), "1000.00");
  assert.equal(evaluate("=MIN(0.1+0.2, 1)", {}), "0.30");
  assert.equal(evaluate("=ROUND(1.005, 2)", {}), "1.01");
});
test("unsupported formulas and invalid results fail closed", () => {
  for (const f of ["=A1+B1", "=SUM(A1:A2)", "=1/0", "=process.exit()", "=ROUND(1, 99)", "=1  +  "]) {
    assert.throws(() => evaluate(f, {}));
  }
});
