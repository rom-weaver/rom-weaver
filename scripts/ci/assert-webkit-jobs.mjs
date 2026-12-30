#!/usr/bin/env node

// The WebKit E2E group of the `gate` job. GitHub often has no free macOS runner: it leaves the
// job queued for 15 minutes or more, then cancels it. The gate therefore does not list
// `webapp-webkit-e2e` in `needs`, which would wait for all of that, and reads the legs here.
//
// A leg that got a runner MUST pass on every event: this waits for its verdict. A leg that got
// no runner fails the gate too, except on an ordinary pull request. There it passes with a
// warning once it has waited QUEUE_GRACE_MS, and the nightly runs WebKit for the merged change.
//
// Usage: node scripts/ci/assert-webkit-jobs.mjs <changes-result> <selected> <needs-runner> <leg>...
//   needs-runner  "true" when a leg without a runner MUST fail
//   leg           the full job name, as the Actions API reports it
// Required env: GH_TOKEN (actions:read), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT

import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { createGitHubApi } from "./github-api.mjs";

// Counted from the moment the leg entered the queue. Most legs start at once, and the gate's
// other jobs run for about four minutes after that, so this seldom delays a pull request.
export const QUEUE_GRACE_MS = 5 * 60_000;
export const POLL_MS = 15_000;
// The job list can trail the run by a few seconds.
export const MISSING_GRACE_MS = 60_000;
// One failed request MUST NOT decide the gate; this many in a row do.
const MAX_REQUEST_FAILURES = 4;

const gotRunner = (job) => Boolean(job.runner_id || job.runner_name || job.steps?.length);

// Returns "missing", "pass", "fail", "no-runner" (the leg ended without one), "queued", or "wait".
export function legState(job, now) {
  if (!job) return { state: "missing" };
  if (job.status === "completed") {
    if (job.conclusion === "success") return { state: "pass" };
    if (job.conclusion === "cancelled" && !gotRunner(job)) return { state: "no-runner" };
    return { state: "fail", detail: job.conclusion };
  }
  if (job.status === "in_progress") return { state: "wait" };
  return { state: "queued", waitedMs: now - Date.parse(job.created_at) };
}

async function listJobs(api, { repo, runId, attempt }) {
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const body = await api(`/repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=${page}`);
    jobs.push(...body.jobs);
    if (!body.jobs.length || jobs.length >= body.total_count) return jobs;
  }
}

function isUndecided({ state, waitedMs }, { elapsedMs, mayMissRunner }) {
  if (state === "wait") return true;
  if (state === "missing") return elapsedMs < MISSING_GRACE_MS;
  return state === "queued" && !(mayMissRunner && waitedMs >= QUEUE_GRACE_MS);
}

// Logs a decided leg and returns whether it lets the gate pass.
function reportLeg(leg, { state, detail }, { mayMissRunner, log }) {
  if (state === "pass") {
    log(`${leg}: success`);
    return true;
  }
  if (mayMissRunner && (state === "queued" || state === "no-runner")) {
    log(`::warning::${leg} got no macOS runner, so this pull request was not tested on WebKit. The nightly runs it after the merge.`);
    return true;
  }
  log(`::error::${leg} reported '${state === "fail" ? detail : state}'`);
  return false;
}

export async function assertWebkitJobs({
  changesResult,
  selected,
  needsRunner,
  legs,
  run,
  api,
  now = Date.now,
  sleep = delay,
  log = (line) => process.stdout.write(`${line}\n`),
}) {
  if (changesResult !== "success") {
    log(`::error::changes job reported '${changesResult}'; cannot trust the selection`);
    return false;
  }
  if (selected !== "true") {
    log("webapp-webkit-e2e: skipped (group not selected for this change)");
    return true;
  }
  if (!legs.length) throw new Error("no WebKit legs were named");

  const mayMissRunner = needsRunner === "false";
  const startedAt = now();
  const pending = new Set(legs);
  let passed = true;
  let failures = 0;
  while (true) {
    let jobs;
    try {
      jobs = await listJobs(api, run);
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures >= MAX_REQUEST_FAILURES) throw error;
      log(`::warning::could not read the run's jobs: ${error.message}`);
      await sleep(POLL_MS);
      continue;
    }
    const elapsedMs = now() - startedAt;
    for (const leg of pending) {
      const verdict = legState(jobs.find(({ name }) => name === leg), now());
      if (isUndecided(verdict, { elapsedMs, mayMissRunner })) continue;
      pending.delete(leg);
      if (!reportLeg(leg, verdict, { mayMissRunner, log })) passed = false;
    }
    if (!pending.size) return passed;
    await sleep(POLL_MS);
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [changesResult, selected, needsRunner, ...legs] = argv;
  if (!legs.length) {
    process.stderr.write("usage: node scripts/ci/assert-webkit-jobs.mjs <changes-result> <selected> <needs-runner> <leg>...\n");
    return 2;
  }
  const { api } = createGitHubApi({
    token: env.GH_TOKEN,
    apiUrl: env.GITHUB_API_URL ?? "https://api.github.com",
    name: "assert-webkit-jobs",
  });
  const run = { repo: env.GITHUB_REPOSITORY, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT };
  return (await assertWebkitJobs({ changesResult, selected, needsRunner, legs, run, api })) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
