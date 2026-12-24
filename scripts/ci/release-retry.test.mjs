import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";

const REPO = "rom-weaver/rom-weaver";
const workflow = readFileSync(new URL("../../.github/workflows/release-retry.yml", import.meta.url), "utf8");
const validateScript = workflow
  .match(/name: Validate run[\s\S]*?run: \|\n((?: {10}.*\n)+)/)[1]
  .replaceAll(/^ {10}/gm, "");

const accepts = (overrides) => {
  const run = { name: "Release", head_branch: "main", conclusion: "failure", head_repository: { full_name: REPO }, ...overrides };
  const { status, error } = spawnSync("bash", ["-c", `gh() { printf '%s' "$RUN_JSON"; }\n${validateScript}`], {
    env: { PATH: process.env.PATH, REPOSITORY: REPO, RUN_ID: "1", RUN_JSON: JSON.stringify(run) },
  });
  assert.ifError(error);
  return status === 0;
};

const releaseBranch = `${RELEASE_PR_BRANCH_PREFIX}cli`;
const fork = { full_name: "someone/rom-weaver" };

for (const [name, run, expected] of [
  ["a failed run from main", {}, true],
  ["a cancelled run from a release pull request", { head_branch: releaseBranch, conclusion: "cancelled" }, true],
  ["a run from another branch", { head_branch: `wip-${releaseBranch}` }, false],
  ["a release branch in a fork", { head_branch: releaseBranch, head_repository: fork }, false],
  ["the main branch of a fork", { head_repository: fork }, false],
  ["another workflow", { name: "CI" }, false],
  ["a successful run", { conclusion: "success" }, false],
]) {
  test(`release retry ${expected ? "accepts" : "rejects"} ${name}`, () => assert.equal(accepts(run), expected));
}
