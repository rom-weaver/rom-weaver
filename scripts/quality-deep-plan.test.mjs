import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { planDeepMutation, planRotation, ROTATION_WEEKS } from "./quality-deep-plan.mjs";

const { load } = createRequire(import.meta.url)("js-yaml");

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

test("the two scheduled days split the sweep evenly and together run every shard once", () => {
  const { schedule } = load(fs.readFileSync(".github/workflows/quality-deep.yml", "utf8")).on;
  const days = schedule.map(({ cron }) =>
    planDeepMutation({ eventName: "schedule", schedule: cron }).map((shard) => shard.spec),
  );
  assert.deepEqual(days.map((day) => day.length), [32, 32]);
  const all = Array.from({ length: 64 }, (_, index) => `${index}/64`);
  assert.deepEqual(new Set(days.flat()), new Set(all));
  // A manual full sweep is never halved.
  assert.equal(
    planDeepMutation({
      eventName: "workflow_dispatch",
      mutationShard: "all",
      schedule: schedule[0].cron,
    }).length,
    64,
  );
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

test("eleven scheduled weeks in a row run every rotating shard exactly once", () => {
  const friday = Date.UTC(2027, 0, 1, 8);
  for (const lane of ["wide", "webapp"]) {
    const specs = [];
    for (let week = 0; week < ROTATION_WEEKS; week++) {
      const now = friday + week * 7 * 24 * 60 * 60 * 1000;
      const shards = planRotation(lane, { now });
      assert.ok(shards.length > 0, lane);
      // A run that GitHub starts hours late still belongs to its week.
      const late = planRotation(lane, { now: now + 24 * 60 * 60 * 1000 });
      assert.deepEqual(late, shards);
      specs.push(...shards.map((shard) => shard.spec));
    }
    const count = Number(specs[0].split("/")[1]);
    assert.equal(specs.length, count, lane);
    const all = Array.from({ length: count }, (_, index) => `${index}/${count}`);
    assert.deepEqual(new Set(specs), new Set(all));
  }
});

test("a rotation runs the week it names, or the current one", () => {
  const now = Date.UTC(2027, 0, 1, 8);
  assert.deepEqual(
    planRotation("wide", { now, selection: "current" }),
    planRotation("wide", { now }),
  );
  assert.match(planRotation("webapp", { now, selection: "3" })[0].spec, /^3\//);
  for (const selection of ["", "11", "-1", " 1", "all", "1.5"])
    assert.throws(() => planRotation("wide", { now, selection }), /Invalid rotation/);
  assert.throws(() => planRotation("other", { now }), /Unknown rotating mutation lane/);
});

test("a sample keeps a few shards of the week, spread over the whole lane", () => {
  for (const lane of ["wide", "webapp"]) {
    const week = planRotation(lane, { selection: "3" });
    const sample = planRotation(lane, { sample: "3", selection: "3" });
    assert.equal(new Set(sample.map(({ spec }) => spec)).size, 3);
    const positions = sample.map(({ spec }) => week.findIndex((shard) => shard.spec === spec));
    const third = Math.floor(week.length / 3);
    assert.deepEqual(positions.map((position) => Math.min(2, Math.floor(position / third))), [0, 1, 2]);
    assert.deepEqual(planRotation(lane, { sample: "999", selection: "3" }), week);
  }
  for (const sample of ["0", "-1", "1.5", "all", " 2"])
    assert.throws(() => planRotation("wide", { sample }), /Invalid sample/);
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
        MUTATION_ROTATION: "2",
        MUTATION_SAMPLE: "2",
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
    wide_shards: planRotation("wide", { sample: "2", selection: "2" }),
    webapp_shards: planRotation("webapp", { sample: "2", selection: "2" }),
  });
});
