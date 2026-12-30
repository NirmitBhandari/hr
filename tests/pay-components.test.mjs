import test from "node:test";
import assert from "node:assert/strict";
import { applyComponents, validateComponents } from "../backend/src/pay-components.ts";
import { explainWorkerPay } from "../backend/src/pay-explanation.ts";
import { advanceColumns } from "../backend/src/advance-evidence.ts";

test("reviewed deductions use decimal arithmetic and an explicit cap", () => {
  const result = applyComponents([{ label: "Synthetic deduction", kind: "PERCENT", value: "10", base: "GROSS", cap: "1000", source: "Test rule" },
    { label: "Fixed", kind: "FIXED", value: "12.35", base: "BASE", source: "Test rule" }], "1234.56", "1000");
  assert.deepEqual(result.map(r => r.value), ["100.00", "12.35"]);
  assert.throws(() => validateComponents([{ label: "Missing source", kind: "PERCENT", value: "10", base: "GROSS" }]));
});
test("advance evidence uses only explicit positive numeric columns", () => {
  assert.deepEqual(advanceColumns([{ column: "X", label: "Advance", value: "1,200.50" },
    { column: "Y", label: "Net", value: "300" }, { column: "Z", label: "Advance", value: "unknown" }]),
    [{ column: "X", label: "Advance", amount: "1200.50" }]);
});
test("worker explanations use supplied amounts and flag unavailable payroll", () => {
  const result = explainWorkerPay("Why is my pay lower?", { gross: null, payable: null, adjustments: null, components: [],
    recordedPaid: "0.00", balance: null, hours: "8", previousPayable: null, payableChange: null,
    liveEstimate: { gross: "800.00", payable: null, provisional: true } }, "en");
  assert.match(result, /₹800\.00/); assert.match(result, /awaiting reviewed payroll/);
});
