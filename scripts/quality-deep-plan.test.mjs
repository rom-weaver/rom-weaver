import assert from "node:assert/strict";
import test from "node:test";
import { planDeepMutation } from "./quality-deep-plan.mjs";

test("weekly schedule and all dispatch expand to all 64 shards", () => {
  for (const input of [
    { eventName: "schedule", mutationShard: "" },
    { eventName: "schedule", mutationShard: "3/64" },
    { eventName: "workflow_dispatch", mutationShard: "all" },
    { eventName: "workflow_dispatch", mutationShard: " all " },
  ]) {
    const shards = planDeepMutation(input);
    assert.equal(shards.length, 64);
    assert.deepEqual(shards[0], { spec: "0/64", label: "0", artifact: "0" });
    assert.deepEqual(shards[63], { spec: "63/64", label: "63", artifact: "63" });
  }
});

test("single shard dispatch defaults to 0/64 and preserves custom denominators without slashes in artifact names", () => {
  assert.deepEqual(planDeepMutation({ eventName: "workflow_dispatch", mutationShard: "" }), [
    { spec: "0/64", label: "0", artifact: "0" },
  ]);
  assert.deepEqual(planDeepMutation({ eventName: "workflow_dispatch", mutationShard: "25/64" }), [
    { spec: "25/64", label: "25", artifact: "25" },
  ]);
  assert.deepEqual(planDeepMutation({ eventName: "workflow_dispatch", mutationShard: "2/16" }), [
    { spec: "2/16", label: "2/16", artifact: "2-of-16" },
  ]);
});

test("comma-separated shard lists accept bare indices and explicit i/n entries", () => {
  assert.deepEqual(
    planDeepMutation({
      eventName: "workflow_dispatch",
      mutationShard: "1, 3, 4/64, 63",
    }),
    [
      { spec: "1/64", label: "1", artifact: "1" },
      { spec: "3/64", label: "3", artifact: "3" },
      { spec: "4/64", label: "4", artifact: "4" },
      { spec: "63/64", label: "63", artifact: "63" },
    ],
  );
});

test("invalid, out-of-range, empty, and duplicate shard entries fail", () => {
  for (const bad of ["64", "64/64", "17/16", "1,,3", "1,", "abc", "1,1", "1,1/64", "-1"]) {
    assert.throws(
      () => planDeepMutation({ eventName: "workflow_dispatch", mutationShard: bad }),
      /shard/i,
      `expected failure for ${bad}`,
    );
  }
});
