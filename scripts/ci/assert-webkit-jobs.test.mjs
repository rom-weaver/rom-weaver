import assert from "node:assert/strict";
import test from "node:test";

import { assertWebkitJobs, MISSING_GRACE_MS, POLL_MS, QUEUE_GRACE_MS } from "./assert-webkit-jobs.mjs";

const LEGS = ["leg one", "leg two"];
const START = Date.parse("2026-12-25T12:00:00Z");
const at = (ms) => new Date(START + ms).toISOString();

const passed = (name) => ({ name, status: "completed", conclusion: "success", runner_id: 7, created_at: at(0) });
const failed = (name, conclusion = "failure") => ({ ...passed(name), conclusion });
const running = (name) => ({ name, status: "in_progress", conclusion: null, runner_id: 7, created_at: at(0) });
const queued = (name, createdMs = 0) => ({ name, status: "queued", conclusion: null, runner_id: 0, steps: [], created_at: at(createdMs) });
const dropped = (name) => ({ ...queued(name), status: "completed", conclusion: "cancelled" });

// `jobsAt` answers each poll from the elapsed time.
async function check(jobsAt, { needsRunner = "false", selected = "true", changesResult = "success", legs = LEGS, limitMs = 60 * 60_000 } = {}) {
  let elapsed = 0;
  const lines = [];
  const paths = [];
  const ok = await assertWebkitJobs({
    changesResult,
    selected,
    needsRunner,
    legs,
    run: { repo: "owner/repo", runId: "12", attempt: "3" },
    api: async (path) => {
      paths.push(path);
      const jobs = jobsAt(elapsed);
      return { total_count: jobs.length, jobs };
    },
    now: () => START + elapsed,
    sleep: async (ms) => {
      elapsed += ms;
      if (elapsed > limitMs) throw new Error("still waiting");
    },
    log: (line) => lines.push(line),
  });
  return { ok, elapsed, output: lines.join("\n"), paths };
}

test("passed legs pass at once, and the jobs come from this run attempt", async () => {
  const result = await check(() => LEGS.map(passed));
  assert.equal(result.ok, true);
  assert.equal(result.elapsed, 0);
  assert.match(result.paths[0], /^\/repos\/owner\/repo\/actions\/runs\/12\/attempts\/3\/jobs\?/u);
});

test("a leg that got a runner decides the gate on every event", async () => {
  for (const needsRunner of ["true", "false"]) {
    for (const conclusion of ["failure", "timed_out", "cancelled"]) {
      const result = await check(() => [passed("leg one"), failed("leg two", conclusion)], { needsRunner });
      assert.equal(result.ok, false, `${needsRunner} ${conclusion}`);
      assert.match(result.output, new RegExp(`::error::leg two reported '${conclusion}'`, "u"));
    }
    const late = await check((ms) => [passed("leg one"), ms < 20 * 60_000 ? running("leg two") : failed("leg two")], { needsRunner });
    assert.equal(late.ok, false);
    assert.equal(late.elapsed, 20 * 60_000, "a running leg is awaited past the queue grace");
  }
});

test("an ordinary pull request passes without a leg that got no runner", async () => {
  const waiting = await check(() => [passed("leg one"), queued("leg two")]);
  assert.equal(waiting.ok, true);
  assert.equal(waiting.elapsed, QUEUE_GRACE_MS);
  assert.match(waiting.output, /::warning::leg two got no macOS runner/u);

  const cancelled = await check(() => [passed("leg one"), dropped("leg two")]);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.elapsed, 0);
});

test("the grace counts from the moment the leg was queued", async () => {
  const result = await check(() => [passed("leg one"), queued("leg two", -QUEUE_GRACE_MS)]);
  assert.equal(result.ok, true);
  assert.equal(result.elapsed, 0);
});

test("a leg that starts within the grace is awaited, and one missing leg never hides the other's failure", async () => {
  const started = await check((ms) => [passed("leg one"), ms < 60_000 ? queued("leg two") : ms < 10 * 60_000 ? running("leg two") : passed("leg two")]);
  assert.equal(started.ok, true);
  assert.equal(started.elapsed, 10 * 60_000);
  assert.doesNotMatch(started.output, /::warning::/u);

  const mixed = await check((ms) => [queued("leg one"), ms < 8 * 60_000 ? running("leg two") : failed("leg two")]);
  assert.equal(mixed.ok, false);
});

test("every other event needs a runner for each leg", async () => {
  await assert.rejects(check(() => [passed("leg one"), queued("leg two")], { needsRunner: "true" }), /still waiting/u);
  assert.equal((await check(() => [passed("leg one"), dropped("leg two")], { needsRunner: "true" })).ok, false);
  // An empty flag must not loosen the gate.
  assert.equal((await check(() => [passed("leg one"), dropped("leg two")], { needsRunner: "" })).ok, false);
});

test("a selected leg that never appears fails, and one that appears late does not", async () => {
  const absent = await check(() => [passed("leg one")]);
  assert.equal(absent.ok, false);
  assert.ok(absent.elapsed >= MISSING_GRACE_MS);
  assert.match(absent.output, /::error::leg two reported 'missing'/u);
  assert.equal((await check((ms) => (ms < POLL_MS ? [] : LEGS.map(passed)))).ok, true);
});

test("an unselected group passes without a request, and a broken selection never does", async () => {
  const skipped = await check(() => assert.fail("no request expected"), { selected: "false" });
  assert.equal(skipped.ok, true);
  assert.equal((await check(() => LEGS.map(passed), { changesResult: "failure", selected: "" })).ok, false);
  await assert.rejects(check(() => [], { legs: [] }), /no WebKit legs/u);
});

test("one failed request is retried, and repeated failures stop the gate", async () => {
  let calls = 0;
  const flaky = await check(() => {
    calls += 1;
    if (calls === 1) throw new Error("502");
    return LEGS.map(passed);
  });
  assert.equal(flaky.ok, true);
  await assert.rejects(
    check(() => {
      throw new Error("503");
    }),
    /503/u,
  );
});
