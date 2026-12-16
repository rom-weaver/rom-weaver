import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { git } from "../test-git.mjs";
import { ciWorkflowRegions, classifyChanges, scopeCiWorkflowEdits } from "./classify-changes.mjs";

const CI = ".github/workflows/ci.yml";

const WORKFLOW = `name: CI
on: pull_request
jobs:
  changes:
    runs-on: ubuntu-24.04
  # A comment above emulator-runtime belongs to the job before it.
  emulator-runtime:
    uses: ./.github/workflows/emulator-runtime.yml
    with:
      reuse: true
  deploy:
    runs-on: ubuntu-24.04
    steps:
      - run: echo deploy
  gate:
    runs-on: ubuntu-24.04
`;

// A scratch repository with `ci.yml` at `base`, edited by `edit` at `head`.
function edited(t, edit, extra = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "ci-workflow-scope-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "-q");
  const write = (path, body) => {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), body);
  };
  write(CI, WORKFLOW);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", "base");
  const base = git(cwd, "rev-parse", "HEAD");
  write(CI, edit(WORKFLOW));
  for (const [path, body] of Object.entries(extra)) write(path, body);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", "head");
  const head = git(cwd, "rev-parse", "HEAD");
  const paths = git(cwd, "diff", "--name-only", base, head).split("\n");
  return scopeCiWorkflowEdits(paths, base, head, cwd);
}

const selected = (paths) =>
  Object.entries(classifyChanges(paths, false, "pull_request"))
    .filter(([, value]) => value)
    .map(([key]) => key);

test("splits ci.yml into the lines before the first job and one region per job", () => {
  const regions = ciWorkflowRegions(WORKFLOW);
  assert.deepEqual([...regions.keys()], ["", "changes", "emulator-runtime", "deploy", "gate"]);
  assert.match(regions.get("changes"), /A comment above emulator-runtime/u);
  assert.match(regions.get(""), /^name: CI\non: pull_request\njobs:$/u);
  assert.equal(ciWorkflowRegions("name: CI\n"), null);
});

test("an edit inside the emulator-runtime job selects the emulator legs and repo lint", (t) => {
  const paths = edited(t, (text) => text.replace("reuse: true", "reuse: false"));
  assert.deepEqual(paths, [`${CI}#emulator-runtime`]);
  assert.deepEqual(selected(paths), ["emulator_runtime", "repo_lint"]);
});

test("an edit inside the deploy job selects repo lint, since wasm and deploy already run", (t) => {
  const paths = edited(t, (text) => text.replace("echo deploy", "echo deploy preview"), {
    "docs/development/ci.md": "deploy\n",
  });
  assert.deepEqual(paths, ["docs/development/ci.md", `${CI}#deploy`]);
  assert.deepEqual(selected(paths), ["repo_lint"]);
});

test("any other ci.yml edit keeps selecting everything", async (t) => {
  for (const [label, edit] of [
    ["the lines before jobs:", (text) => text.replace("on: pull_request", "on: [pull_request, push]")],
    ["the changes job", (text) => text.replace("  changes:\n    runs-on: ubuntu-24.04", "  changes:\n    runs-on: ubuntu-22.04")],
    ["a comment that belongs to the changes job", (text) => text.replace("belongs to the job", "sits with the job")],
    ["the gate", (text) => text.replace(/  gate:\n    runs-on: ubuntu-24.04/u, "  gate:\n    runs-on: ubuntu-22.04")],
    ["a scoped job and the gate", (text) => text.replace("reuse: true", "reuse: false").replace(/(  gate:\n    runs-on:) ubuntu-24.04/u, "$1 ubuntu-22.04")],
    ["a new job", (text) => `${text}  extra:\n    runs-on: ubuntu-24.04\n`],
    ["a renamed job", (text) => text.replace("  deploy:", "  publish:")],
  ]) {
    await t.test(label, (t) => {
      const paths = edited(t, edit);
      assert.deepEqual(paths, [CI]);
      assert.equal(classifyChanges(paths, false, "pull_request").full, true);
    });
  }
});

test("without both commits, or without ci.yml in the diff, the paths are unchanged", () => {
  const paths = [CI, "README.md"];
  assert.equal(scopeCiWorkflowEdits(paths, "", "HEAD"), paths);
  assert.equal(scopeCiWorkflowEdits(paths, "0".repeat(40), "1".repeat(40), tmpdir()), paths);
  const other = ["README.md"];
  assert.equal(scopeCiWorkflowEdits(other, "a", "b"), other);
  assert.equal(scopeCiWorkflowEdits(null, "a", "b"), null);
});

test("the scoped jobs exist in ci.yml", () => {
  const regions = ciWorkflowRegions(readFileSync(new URL(`../../${CI}`, import.meta.url), "utf8"));
  for (const job of ["emulator-runtime", "emulator-runtime-attest", "emulator-runtime-publish", "deploy"])
    assert.ok(regions.has(job), job);
});

test("the workflow classifier scopes both the pull request diff and the diff since the last green run", () => {
  const source = readFileSync(new URL("./classify-workflow.mjs", import.meta.url), "utf8");
  assert.match(source, /scopedPaths\(paths, process\.env\.BASE_SHA, process\.env\.HEAD_SHA\)/u);
  assert.match(source, /scopedPaths\(sincePaths, process\.env\.PRIOR_GREEN_SHA, process\.env\.HEAD_SHA\)/u);
});
