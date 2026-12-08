import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { planDeepMutation } from "./quality-deep-plan.mjs";

test("weekly schedule and case-insensitive all dispatch expand to all 64 shards", () => {
  for (const input of [
    { eventName: "schedule", mutationShard: "" },
    { eventName: "schedule", mutationShard: "3/64" },
    { eventName: "workflow_dispatch", mutationShard: "all" },
    { eventName: "workflow_dispatch", mutationShard: "ALL" },
    { eventName: "workflow_dispatch", mutationShard: "All" },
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

test("invalid, padded all, whitespace-only, out-of-range, empty, and duplicate shard entries fail", () => {
  for (const bad of [" all ", "   ", "64", "64/64", "17/16", "1,,3", "1,", "abc", "1,1", "1,1/64", "-1"]) {
    assert.throws(
      () => planDeepMutation({ eventName: "workflow_dispatch", mutationShard: bad }),
      /shard/i,
      `expected failure for ${JSON.stringify(bad)}`,
    );
  }
});

test("shard list enforces the GitHub Actions 256-job matrix limit", () => {
  const maxAllowed = Array.from({ length: 256 }, (_, index) => `${index}/257`).join(",");
  assert.equal(
    planDeepMutation({ eventName: "workflow_dispatch", mutationShard: maxAllowed }).length,
    256,
  );
  const tooMany = Array.from({ length: 257 }, (_, index) => `${index}/257`).join(",");
  assert.throws(
    () => planDeepMutation({ eventName: "workflow_dispatch", mutationShard: tooMany }),
    /256-job limit/,
  );
});

test("CLI writes planned shards JSON to stdout and GITHUB_OUTPUT", (context) => {
  const scratch = path.resolve(".agent/quality-deep-plan-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const dir = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outputPath = path.join(dir, "github-output.txt");
  const result = spawnSync(process.execPath, [path.resolve("scripts/quality-deep-plan.mjs")], {
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: "workflow_dispatch",
      MUTATION_SHARD: "1,3,63",
      GITHUB_OUTPUT: outputPath,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const expected = JSON.stringify([
    { spec: "1/64", label: "1", artifact: "1" },
    { spec: "3/64", label: "3", artifact: "3" },
    { spec: "63/64", label: "63", artifact: "63" },
  ]);
  assert.equal(result.stdout.trim(), expected);
  assert.equal(fs.readFileSync(outputPath, "utf8"), `shards=${expected}\n`);
});
