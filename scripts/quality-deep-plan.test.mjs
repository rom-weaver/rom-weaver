import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { planDeepMutation, planRotation, ROTATION_WEEKS } from "./quality-deep-plan.mjs";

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

test("eight scheduled weeks in a row run every rotating shard exactly once", () => {
  const saturday = Date.UTC(2026, 11, 26, 8);
  for (const lane of ["wide", "webapp"]) {
    const specs = [];
    for (let week = 0; week < ROTATION_WEEKS; week++) {
      const now = saturday + week * 7 * 24 * 60 * 60 * 1000;
      const shards = planRotation(lane, { eventName: "schedule", now });
      assert.ok(shards.length > 0, lane);
      // A run that GitHub starts hours late still belongs to its week.
      const late = planRotation(lane, { eventName: "schedule", now: now + 12 * 60 * 60 * 1000 });
      assert.deepEqual(late, shards);
      specs.push(...shards.map((shard) => shard.spec));
    }
    const count = Number(specs[0].split("/")[1]);
    assert.equal(specs.length, count, lane);
    const all = Array.from({ length: count }, (_, index) => `${index}/${count}`);
    assert.deepEqual(new Set(specs), new Set(all));
  }
});

test("a dispatch runs the rotating lanes only for the week it names", () => {
  const dispatch = { eventName: "workflow_dispatch", now: Date.UTC(2026, 11, 26, 8) };
  assert.deepEqual(planRotation("wide", dispatch), []);
  assert.deepEqual(
    planRotation("wide", { ...dispatch, selection: "current" }),
    planRotation("wide", { ...dispatch, eventName: "schedule" }),
  );
  assert.match(planRotation("webapp", { ...dispatch, selection: "3" })[0].spec, /^3\//);
  for (const selection of ["8", "-1", " 1", "all", "1.5"])
    assert.throws(() => planRotation("wide", { ...dispatch, selection }), /Invalid rotation/);
  assert.throws(() => planRotation("other", dispatch), /Unknown rotating mutation lane/);
});

test("the rotation command writes one output for each lane", (context) => {
  const scratch = path.resolve(".agent/quality-deep-plan-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const dir = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outputPath = path.join(dir, "github-output.txt");
  const result = spawnSync(
    process.execPath,
    [path.resolve("scripts/quality-deep-plan.mjs"), "rotation"],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: "workflow_dispatch",
        MUTATION_ROTATION: "2",
        GITHUB_OUTPUT: outputPath,
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const outputs = Object.fromEntries(
    fs
      .readFileSync(outputPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => {
        const [name, value] = line.split("=");
        return [name, JSON.parse(value)];
      }),
  );
  assert.deepEqual(outputs, {
    wide_shards: planRotation("wide", { selection: "2" }),
    webapp_shards: planRotation("webapp", { selection: "2" }),
  });
});
