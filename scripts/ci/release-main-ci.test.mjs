import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

const targetSha = "a".repeat(40);
const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const filter = workflow.match(/jq --arg sha "\$TARGET_SHA" -r '([^']+)'/)[1];
const run = (overrides = {}) => ({
  head_branch: "main",
  head_sha: targetSha,
  event: "push",
  id: 1,
  created_at: "2026-10-03T00:00:00Z",
  status: "completed",
  conclusion: "success",
  html_url: "https://example.test/run/1",
  ...overrides,
});
const select = (runs) => execFileSync("jq", ["--arg", "sha", targetSha, "-r", filter], {
  input: JSON.stringify({ workflow_runs: runs }),
  encoding: "utf8",
}).replace(/\n$/, "").split("\t");

for (const event of ["push", "workflow_dispatch"]) {
  test(`the release gate accepts ${event} CI on the exact main commit`, () => {
    assert.deepEqual(select([run({ event })]), ["completed", "1", "https://example.test/run/1"]);
  });
}

test("the release gate rejects pull request CI, other branches, and other commits", () => {
  assert.deepEqual(select([
    run({ event: "pull_request" }),
    run({ head_branch: "feature" }),
    run({ head_sha: "b".repeat(40) }),
  ]), ["", "", ""]);
});

test("the latest eligible CI failure or pending run cannot hide behind an earlier success", () => {
  for (const [status, conclusion] of [["completed", "failure"], ["in_progress", null]]) {
    const latest = run({ event: "workflow_dispatch", created_at: "2026-10-03T01:00:00Z", status, conclusion });
    assert.deepEqual(select([latest, run()]), [status, "1", latest.html_url]);
  }
});

const waitScript = workflow
  .match(/name: Wait for successful main CI gate[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)[1]
  .replaceAll(/^ {10}/gm, "");

// The fake `gh` reads one state per poll and repeats the last. A dispatch adds a successful run.
const FAKE_GH = `#!/usr/bin/env node
const { existsSync, readFileSync, appendFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
const log = process.env.FAKE_DIR + "/calls";
const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\\n") : [];
const states = JSON.parse(process.env.FAKE_STATES);
const isPoll = args.some((arg) => arg.includes("head_sha="));
const polls = calls.filter((call) => call === "poll").length + (isPoll ? 1 : 0);
const state = states[Math.min(polls, states.length) - 1];
if (isPoll) appendFileSync(log, "poll\\n");
if (args[0] === "workflow") { appendFileSync(log, "dispatch\\n"); process.exit(); }
let runs = state.runs ?? [];
if (calls.includes("dispatch")) runs = [...runs, ...(state.dispatched ?? [])];
const path = args.find((arg) => arg.startsWith("repos/"));
const id = path.match(/runs\\/(\\d+)\\/jobs/)?.[1];
let body = { workflow_runs: runs };
if (path.endsWith("/commits/main")) body = { sha: state.tip };
// A run without its own job list has a gate that agrees with the run.
if (id) {
  const found = runs.find((each) => String(each.id) === id);
  body = { jobs: found.jobs ?? [{ name: "CI gate", status: found.status, conclusion: found.conclusion }] };
}
const jq = args.indexOf("--jq");
process.stdout.write(jq < 0 ? JSON.stringify(body) : execFileSync("jq", ["-r", args[jq + 1]], { input: JSON.stringify(body) }));
`;

const waitForCi = (states) => {
  const dir = mkdtempSync(join(tmpdir(), "release-main-ci-"));
  try {
    for (const [name, body] of [["gh", FAKE_GH], ["sleep", "#!/bin/sh\n"]]) {
      writeFileSync(join(dir, name), body);
      chmodSync(join(dir, name), 0o755);
    }
    const { status, stdout } = spawnSync("bash", ["-c", waitScript], {
      encoding: "utf8",
      timeout: 60_000,
      env: {
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        FAKE_DIR: dir,
        FAKE_STATES: JSON.stringify(states),
        REPOSITORY: "rom-weaver/rom-weaver",
        TARGET_SHA: targetSha,
      },
    });
    const calls = readFileSync(join(dir, "calls"), "utf8").trim().split("\n");
    return { status, stdout, dispatches: calls.filter((call) => call === "dispatch").length, polls: calls.filter((call) => call === "poll").length };
  } finally {
    rmSync(dir, { recursive: true });
  }
};

const tip = targetSha;
const missing = { tip };

test("a main commit without CI gets one run, and the gate waits for it", () => {
  const started = { tip, dispatched: [run({ event: "workflow_dispatch" })] };
  const { status, dispatches } = waitForCi([missing, missing, missing, missing, missing, started]);
  assert.deepEqual({ status, dispatches }, { status: 0, dispatches: 1 });
});

test("the gate starts no CI when the push run appears late", () => {
  const { status, dispatches } = waitForCi([missing, missing, { tip, runs: [run()] }]);
  assert.deepEqual({ status, dispatches }, { status: 0, dispatches: 0 });
});

test("the gate starts CI only after other main runs finish", () => {
  const busy = { tip, runs: [run({ head_sha: "b".repeat(40), status: "queued", conclusion: null })] };
  const idle = { tip, dispatched: [run({ event: "workflow_dispatch" })] };
  const { status, dispatches, polls } = waitForCi([busy, busy, busy, busy, idle]);
  assert.deepEqual({ status, dispatches, polls }, { status: 0, dispatches: 1, polls: 6 });
});

test("the gate fails when main moves past a commit without CI", () => {
  const { status, stdout, polls } = waitForCi([missing, missing, missing, { tip: "b".repeat(40) }]);
  assert.deepEqual({ status, polls }, { status: 1, polls: 4 });
  assert.match(stdout, /run the Release workflow again/);
});

const job = (name, conclusion, status = "completed") => ({ name, status, conclusion });
const gate = (conclusion, status) => job("CI gate", conclusion, status);

// The shapes of nightly runs 51334408575 (mutation timed out) and 51944030143 (mutation failed).
for (const [label, conclusion, mutation] of [
  ["an advisory timeout cancels the run", "cancelled", "cancelled"],
  ["an advisory job fails", "success", "failure"],
]) {
  test(`the release gate passes on CI gate when ${label}`, () => {
    const jobs = [job("Quality signal (mutation)", mutation), gate("success")];
    const { status } = waitForCi([{ tip, runs: [run({ event: "workflow_dispatch", conclusion, jobs })] }]);
    assert.equal(status, 0);
  });
}

test("the release gate passes while an advisory job still runs after CI gate", () => {
  const jobs = [job("Quality signal (mutation)", null, "in_progress"), gate("success")];
  const { status, polls } = waitForCi([{ tip, runs: [run({ status: "in_progress", conclusion: null, jobs })] }]);
  assert.deepEqual({ status, polls }, { status: 0, polls: 1 });
});

test("the release gate blocks a failed, cancelled, skipped, or missing CI gate", () => {
  for (const jobs of [[gate("failure")], [gate("cancelled")], [gate("skipped")], [job("Lint", "success")]]) {
    const { status, polls } = waitForCi([{ tip, runs: [run({ jobs })] }]);
    assert.deepEqual({ status, polls }, { status: 1, polls: 1 }, JSON.stringify(jobs));
  }
});

test("the release gate waits for an unfinished CI gate", () => {
  const running = (jobs) => ({ tip, runs: [run({ status: "in_progress", conclusion: null, jobs })] });
  const { status, polls } = waitForCi([running([]), running([gate(null, "queued")]), running([gate("failure")])]);
  assert.deepEqual({ status, polls }, { status: 1, polls: 3 });
});

test("the gate starts CI while a nightly or a fork's main branch still runs", () => {
  const others = ["schedule", "pull_request"].map((event) =>
    run({ event, head_sha: "b".repeat(40), status: "in_progress", conclusion: null }),
  );
  const busy = { tip, runs: others, dispatched: [run({ event: "workflow_dispatch", id: 2 })] };
  const { status, dispatches, polls } = waitForCi([busy, busy, busy, busy]);
  assert.deepEqual({ status, dispatches, polls }, { status: 0, dispatches: 1, polls: 4 });
});

// The fake `gh` records each call and answers the release branch head.
const rejectStaleNotes = (parent, releaseCreated = "") => {
  const rejectStep = workflow
    .match(/name: Reject release notes that a merge outran[\s\S]*?run: \|\n((?: {10}.*\n)+)/)[1]
    .replaceAll(/^ {10}/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "release-notes-base-"));
  try {
    writeFileSync(
      join(dir, "gh"),
      `#!/usr/bin/env node
const args = process.argv.slice(2);
require("node:fs").appendFileSync(process.env.FAKE_DIR + "/calls", JSON.stringify(args) + "\\n");
if (args[1].endsWith("/commits/release-branch")) console.log("head\\ttree\\t${parent}");
else if (args[1].endsWith("/git/commits")) console.log("marker");
else if (args[1] === "view") console.log("notes");
`,
    );
    chmodSync(join(dir, "gh"), 0o755);
    const { status, stdout } = spawnSync("bash", ["-c", rejectStep], {
      encoding: "utf8",
      env: {
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        FAKE_DIR: dir,
        GITHUB_REPOSITORY: "rom-weaver/rom-weaver",
        NOTES_BASE: targetSha,
        BRANCH: "release-branch",
        NUMBER: "7",
        RELEASE_CREATED: releaseCreated,
      },
    });
    const calls = readFileSync(join(dir, "calls"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    return { status, stdout, calls };
  } finally {
    rmSync(dir, { recursive: true });
  }
};

test("a release commit on the recorded main commit is left alone", () => {
  const { status, calls } = rejectStaleNotes(targetSha);
  assert.deepEqual({ status, calls: calls.length }, { status: 0, calls: 1 });
});

test("a run that also created a draft release marks stale notes without failing", () => {
  const { status, stdout, calls } = rejectStaleNotes("b".repeat(40), "true");
  assert.equal(status, 0);
  assert.match(stdout, /^::warning::/m);
  assert.ok(calls.some((args) => args.includes("sha=marker")));
});

test("a release commit that a merge outran is marked and fails the job", () => {
  const { status, stdout, calls } = rejectStaleNotes("b".repeat(40));
  assert.equal(status, 1);
  assert.match(stdout, /run the Release workflow again/);
  const sent = calls.map((args) => args.join(" "));
  assert.match(sent[1], /message=chore\(release\): mark stale release notes -f tree=tree -f parents\[\]=head/);
  assert.match(sent[2], /PATCH .*refs\/heads\/release-branch -f sha=marker/);
  assert.match(sent.at(-1), /^pr edit 7 .*--body notes\n\n<!-- release-notes-stale -->$/s);
});
