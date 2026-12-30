import test from "node:test";
import assert from "node:assert/strict";
import { workerAccessView } from "../frontend/src/worker-access-view.ts";

test("worker access roster filters remain consistent across large fictional rosters", () => {
  const workers = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i), code: "W-" + i, name: "Fictional worker " + i,
  }));
  const accounts = workers.filter((_, i) => i % 4 !== 0).map(w => ({
    workerId: w.id, username: "login-" + w.id, mustChange: Number(w.id) % 4 === 1,
  }));
  for (let i = 0; i < 500; i++) {
    const filter = ["all", "missing", "pending", "ready"][i % 4];
    const view = workerAccessView(workers, accounts, "", filter);
    assert.equal(view.missing, 2500);
    assert.equal(view.pending, 2500);
    assert.equal(view.visible.length, [10000, 2500, 2500, 5000][i % 4]);
    const search = workerAccessView(workers, accounts, "login-" + (i * 4 + 1), "pending");
    assert.ok(search.visible.some(w => w.id === String(i * 4 + 1)));
  }
});
