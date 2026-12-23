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
    assert.deepEqual(select([run({ event })]), ["completed", "success", "https://example.test/run/1"]);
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
    assert.deepEqual(select([latest, run()]), [status, conclusion ?? "", latest.html_url]);
  }
});

const waitScript = workflow
  .match(/name: Wait for successful main CI run[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/)[1]
  .replaceAll(/^ {10}/gm, "");

// The fake `gh` reads one state per poll and repeats the last. A dispatch adds a successful run.
const FAKE_GH = `#!/usr/bin/env node
const { existsSync, readFileSync, appendFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
const log = process.env.FAKE_DIR + "/calls";
const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\\n") : [];
const states = JSON.parse(process.env.FAKE_STATES);
const isPoll = args[1]?.includes("head_sha=");
const polls = calls.filter((call) => call === "poll").length + (isPoll ? 1 : 0);
const state = states[Math.min(polls, states.length) - 1];
if (isPoll) appendFileSync(log, "poll\\n");
if (args[0] === "workflow") { appendFileSync(log, "dispatch\\n"); process.exit(); }
let runs = state.runs ?? [];
if (calls.includes("dispatch")) runs = [...runs, ...(state.dispatched ?? [])];
const body = args[1].endsWith("/commits/main") ? { sha: state.tip } : { workflow_runs: runs };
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
