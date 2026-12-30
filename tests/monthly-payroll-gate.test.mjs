import assert from "node:assert/strict";
import test from "node:test";
import { previewRule } from "../backend/src/company-pay-rules.ts";

test("monthly salary cannot enter daily payroll until the company rule is reviewed", async () => {
  const payRule = { id: "rule-1", startsOn: new Date("2026-10-01T00:00:00.000Z"), settings: {
    kind: "DAILY_PREVIEW", grossFormula: "BASE", netFormula: "GROSS", components: [],
  } };
  const client = {
    payRule: { findFirst: async () => payRule },
    contractor: { findUniqueOrThrow: async () => ({ normalHours: 8 }) },
    worker: { findMany: async () => [{ id: "worker-1", workerCode: "TEMP-1",
      rates: [{ basis: "MONTHLY", amount: "21000", startsOn: new Date("2026-10-21T00:00:00.000Z") }],
      attendance: [{ day: new Date("2026-10-21T00:00:00.000Z"), hours: "8" }] }] },
  };
  const result = await previewRule("2026-10", client, { companyId: "company-1", contractorId: "contractor-1" });
  assert.equal(result.workers[0].gross, null);
  assert.match(result.workers[0].error, /reviewed Excel formula and month-proration rule/);
});
