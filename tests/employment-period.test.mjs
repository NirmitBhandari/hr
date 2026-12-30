import assert from "node:assert/strict";
import test from "node:test";
import { isEmploymentDateWithin, previousEmploymentDate } from "../shared/employment-period.ts";

test("employment periods include their start and end dates only", () => {
  const temporary = { startsOn: "2026-12-01", endsOn: "2026-12-20" };
  const permanent = { startsOn: "2026-12-21", endsOn: null };
  assert.equal(isEmploymentDateWithin(temporary, "2026-11-30"), false);
  assert.equal(isEmploymentDateWithin(temporary, "2026-12-20"), true);
  assert.equal(isEmploymentDateWithin(temporary, "2026-12-21"), false);
  assert.equal(isEmploymentDateWithin(permanent, "2026-12-20"), false);
  assert.equal(isEmploymentDateWithin(permanent, "2026-12-21"), true);
  assert.equal(isEmploymentDateWithin(permanent, "2027-01-01"), true);
});

test("conversion closes the temporary period on the day before its effective date", () => {
  assert.equal(previousEmploymentDate("2026-12-21"), "2026-12-20");
  assert.equal(previousEmploymentDate("2027-01-01"), "2026-12-31");
  assert.throws(() => previousEmploymentDate("2026-02-30"), /Invalid employment date/);
});
