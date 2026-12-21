import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (path) => readFile(new URL(path, import.meta.url), "utf8");

test("draft rules retain review status and ordered salary bands", async () => {
  const rules = JSON.parse(await read("../config/punjab-excel-draft.json"));
  assert.equal(rules.status, "REQUIRES_REVIEW");
  const thresholds = rules.basicBands.filter(b => b.below).map(b => Number(b.below));
  assert.deepEqual(thresholds, [...thresholds].sort((a, b) => a - b));
  assert.equal(rules.basicBands.at(-1).base, "13486");
});

test("attendance mapping matches the reference daily range", async () => {
  const mapping = JSON.parse(await read("../config/attendance-mapping.json"));
  const columnNumber = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  assert.equal(columnNumber(mapping.dailyHours.lastColumn) -
    columnNumber(mapping.dailyHours.firstColumn) + 1, 31);
  assert.equal(mapping.fields.workerCode, "B");
});

test("money uses PostgreSQL decimal and attendance has a unique daily key", async () => {
  const schema = await read("../prisma/schema.prisma");
  assert.match(schema, /@db\.Decimal\(18, 2\)/);
  assert.match(schema, /@@unique\(\[companyId, workerId, day\]\)/);
  assert.match(schema, /@@unique\(\[companyId, workerId, startsOn\]\)/);
});
