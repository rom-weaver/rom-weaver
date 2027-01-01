import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

import { MAX_WAIT_MINUTES, minutesUntilNight, waitUntilNight } from "./wait-until-night.mjs";

const { load } = createRequire(import.meta.url)("js-yaml");
const MINUTE_MS = 60_000;

async function simulate(start) {
  let now = Date.parse(start);
  const lines = [];
  await waitUntilNight({
    clock: () => now,
    sleep: async (ms) => {
      assert.ok(ms > 0);
      now += ms;
    },
    log: (line) => lines.push(line),
  });
  return { end: new Date(now).toISOString().slice(0, 16), lines };
}

test("a run that starts in the evening or at night waits for 3 AM in New York", () => {
  for (const [start, minutes] of [
    ["2027-01-06T05:00:00Z", 180], // midnight EST
    ["2027-01-06T07:59:30Z", 1],
    ["2027-01-06T00:17:00Z", 463], // 7:17 PM EST
    ["2027-07-07T05:00:00Z", 120], // 1 AM EDT
  ])
    assert.equal(minutesUntilNight(Date.parse(start)), minutes, start);
});

test("a late run starts at once", () => {
  for (const start of [
    "2027-01-06T08:00:00Z", // 3 AM EST
    "2027-01-06T14:29:34Z", // 9:29 AM EST
    "2027-01-06T23:26:50Z", // 6:26 PM EST
    "2027-07-07T07:00:00Z", // 3 AM EDT
  ])
    assert.equal(minutesUntilNight(Date.parse(start)), 0, start);
});

test("the wait ends at 3 AM, also on a night when the clocks change", async () => {
  assert.equal((await simulate("2027-01-06T04:07:12Z")).end, "2027-01-06T08:00");
  // March 14 skips 2 AM, so 3 AM comes an hour sooner.
  assert.equal((await simulate("2027-03-14T05:00:00Z")).end, "2027-03-14T07:00");
  assert.equal((await simulate("2027-11-07T05:00:00Z")).end, "2027-11-07T08:00");
});

test("the wait stops at its limit, so the job keeps time for its tests", async () => {
  const start = "2027-01-06T00:17:00Z";
  const { end } = await simulate(start);
  assert.equal((Date.parse(`${end}Z`) - Date.parse(start)) / MINUTE_MS, MAX_WAIT_MINUTES);
});

test("every scheduled test run starts in the evening and waits before its first test", () => {
  const dir = ".github/workflows/";
  const workflows = new Map(
    readdirSync(dir).map((name) => [name, load(readFileSync(`${dir}${name}`, "utf8"))]),
  );
  // Clean-up, status and core update schedules run no tests.
  const upkeep = [
    "cache-cleanup.yml",
    "cloudflare-preview-cleanup.yml",
    "emulator-core-updates.yml",
    "release-notes-status.yml",
  ];
  const scheduled = [...workflows].filter(([name, { on }]) => on?.schedule && !upkeep.includes(name));
  assert.deepEqual(scheduled.map(([name]) => name).sort(), [
    "ci.yml",
    "codeql.yml",
    "coverage.yml",
    "parity.yml",
    "quality-deep-rotation.yml",
    "quality-deep.yml",
  ]);
  for (const [name, { on, jobs }] of scheduled) {
    // 00:00 to 01:59 UTC is the evening in New York all year.
    for (const { cron } of on.schedule) assert.match(cron, /^\d+ [01] \* \* \S+$/u, name);
    for (const [id, job] of Object.entries(jobs)) {
      if (job.needs) continue;
      const wait = job.steps.findIndex((step) => step.run === "node scripts/ci/wait-until-night.mjs");
      assert.equal(wait, 1, `${name}: ${id} waits right after its checkout`);
      // A run that someone starts again MUST NOT wait for the next night.
      assert.equal(job.steps[wait].if, "github.event_name == 'schedule' && github.run_attempt == 1");
      const limit = job["timeout-minutes"];
      const scheduledLimit = Number(/== 'schedule' && (\d+)/u.exec(limit)?.[1] ?? limit);
      assert.ok(scheduledLimit >= MAX_WAIT_MINUTES + 10 && scheduledLimit <= 360, `${name}: ${id}`);
    }
  }
});
