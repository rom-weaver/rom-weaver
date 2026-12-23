import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

import { makeTempDir } from "../test-temp-dirs.mjs";
import { RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";

const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");
const workflow = (name) => load(read(name));

// GitHub expressions in these conditions are also valid JavaScript.
const evaluate = (expression, event, headRef = "") =>
  runInNewContext(expression, {
    github: { event_name: event, head_ref: headRef },
    startsWith: (value, prefix) => value.startsWith(prefix),
    cancelled: () => false,
  });

const EVENTS = [
  ["schedule", "", true],
  ["workflow_dispatch", "", true],
  ["pull_request", "feature/perf", false],
  ["pull_request", `${RELEASE_PR_BRANCH_PREFIX}cli`, true],
  ["pull_request", `wip-${RELEASE_PR_BRANCH_PREFIX}cli`, false],
];

test("every workflow copy of the release branch prefix matches release-pr.mjs", () => {
  for (const name of ["release.yml", "release-retry.yml", "ci.yml"]) {
    const copies = read(name).match(/release-please--branches--[\w-]*/gu) ?? [];
    assert.ok(copies.length > 0, `${name} tests the release branch prefix`);
    for (const copy of copies) assert.equal(copy, RELEASE_PR_BRANCH_PREFIX, name);
  }
});

test("release pull requests find the last nightly before the classifier runs", () => {
  const step = workflow("ci.yml").jobs.changes.steps.find((s) => s.id === "last-nightly");
  for (const [event, headRef, expected] of EVENTS) {
    assert.equal(evaluate(step.if, event, headRef), expected, `${event} ${headRef}`);
  }
  assert.equal(evaluate(step.if, "push"), false);
});

test("the release notes check runs after Dependabot CI, which starts no push run", () => {
  const { on, jobs } = workflow("release-notes-status.yml");
  assert.deepEqual(on.workflow_run, {
    workflows: [workflow("ci.yml").name],
    types: ["completed"],
    branches: ["dependabot/**"],
  });
  assert.equal(jobs.status.needs, "wait-for-merge");
  assert.match(jobs.status.if, /!cancelled\(\)/u, "other events skip the wait, and the check still runs");
});

test("the perf job times the parity CLI against the latest release", () => {
  const { jobs } = workflow("parity.yml");
  assert.equal(jobs.perf.needs, "parity");
  const upload = jobs.parity.steps.find((s) => s.name === "Upload rom-weaver CLI");
  const parityCheck = jobs.parity.steps.findIndex((s) => s.id === "parity");
  assert.ok(jobs.parity.steps.indexOf(upload) < parityCheck, "the CLI uploads before the parity check");
  const download = jobs.perf.steps.find((s) => s.uses?.startsWith("actions/download-artifact@"));
  assert.equal(download.with.name, upload.with.name);
  const base = jobs.perf.steps.find((s) => s.id === "base");
  assert.ok(base.run.includes("rom-weaver-linux-x64-gnu.tar.gz"));
  const fixtures = jobs.perf.steps.find((s) => s.name === "Write NKit fixtures");
  assert.ok(fixtures.run.includes("candidate/nkit_fixture"), "perf runs the fixture writer the parity job built");
  const compare = jobs.perf.steps.find((s) => s.run?.includes("scripts/bench-compare.py"));
  assert.ok(compare.run.includes("--threshold 1.10"));
  assert.ok(compare.run.includes("set -euo pipefail"), "tee keeps the comparison's exit status");
});

test("a release run for a merged pull request fails when no release was created", () => {
  const { steps } = workflow("release.yml").jobs.release;
  const guard = steps.find(({ name }) => name === "Require a release for the merged pull request");
  assert.ok(steps.indexOf(guard) > steps.findIndex(({ id }) => id === "release"), "the guard reads the release step");
  const blocks = (event, created) =>
    runInNewContext(guard.if, {
      github: { event_name: event },
      steps: { release: { outputs: { release_created: created } } },
    });
  assert.equal(blocks("pull_request", undefined), true);
  assert.equal(blocks("pull_request", "true"), false);
  assert.equal(blocks("workflow_dispatch", undefined), false, "a dispatch usually has no release to create");
  const { status, stdout } = spawnSync("bash", ["-e", "-c", guard.run], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, PR_NUMBER: "7" },
  });
  assert.equal(status, 1);
  assert.match(stdout, /^::error::.*#7/u);
});

test("the Release job pushes the release branch once, after every commit it makes", () => {
  const release = workflow("release.yml").jobs.release;
  const steps = release.steps;
  const pushes = steps.filter((step) => /git push/u.test(step.run ?? ""));
  assert.equal(pushes.length, 1, "one git push step in the release job");
  assert.equal(steps.at(-1), pushes[0], "the push is the last step");
  assert.match(pushes[0].if, /!cancelled\(\)/u);
  for (const step of steps) {
    if (step === pushes[0]) continue;
    assert.equal(step.env?.RELEASE_PR_BRANCH, undefined, `${step.name} must not be able to push`);
  }
});

test("the release push skips a run that made no commit, even when the branch moved", () => {
  const push = workflow("release.yml").jobs.release.steps.at(-1).run;
  const directory = makeTempDir("rom-weaver-release-push-");
  // Git hooks export GIT_DIR, GIT_INDEX_FILE, and friends; inheriting them would point every
  // command below at the repository running the hook instead of the scratch repositories.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const git = (cwd, ...args) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8", env });
    assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const commit = (cwd, message) =>
    git(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-qm", message);
  const run = (cwd) =>
    spawnSync("bash", ["-eu", "-c", push], {
      cwd,
      encoding: "utf8",
      env: { ...env, RELEASE_PR_BRANCH: "release" },
    });
  const origin = join(directory, "origin.git");
  git(directory, "init", "-q", "--bare", origin);
  const job = join(directory, "job");
  const other = join(directory, "other");
  git(directory, "clone", "-q", origin, job);
  commit(job, "base");
  git(job, "push", "-q", "origin", "HEAD:release");
  git(directory, "clone", "-q", "--branch", "release", origin, other);
  commit(other, "outside push");
  git(other, "push", "-q", "origin", "HEAD:release");
  const moved = git(origin, "rev-parse", "release");

  const idle = run(job);
  assert.equal(idle.status, 0, idle.stderr);
  assert.equal(git(origin, "rev-parse", "release"), moved, "nothing was pushed");

  git(job, "reset", "-q", "--hard", moved);
  commit(job, "changelog");
  const busy = run(job);
  assert.equal(busy.status, 0, busy.stderr);
  assert.equal(git(origin, "rev-parse", "release"), git(job, "rev-parse", "HEAD"));
});
