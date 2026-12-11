#!/usr/bin/env node

// Finds the release pull request's CI run, whose artifacts the release reuses once they verify.

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";

import { RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";

const gh = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

// The merged release pull request itself: this repository's release branch at that head commit,
// into main. Another pull request can share the same head commit and branch while targeting a base
// whose ci.yml its author wrote, so the number and base are what tell them apart. A run's
// `pull_requests` cannot: GitHub fills it at query time from the pull requests open now, so after the
// merge it is empty or names the next release pull request.
export function isReleasePull(pull, { repository, sha }) {
  const head = pull?.head;
  const isReleaseHead =
    head?.sha === sha && head.repo?.full_name === repository && (head.ref ?? "").startsWith(RELEASE_PR_BRANCH_PREFIX);
  const isIntoMain = pull?.base?.ref === "main" && pull.base.repo?.full_name === repository;
  return pull?.merged === true && isReleaseHead && isIntoMain;
}

// A successful ci.yml run of that head from the pull request's branch. A run cannot say which pull
// request it ran for, so another pull request from the same branch can be picked; its attestations
// name that pull request's merge ref, so the release rejects its artifacts and builds from source.
export function latestReleaseRun(runs, { repository, sha, branch = "" }) {
  const isReleaseCiRun = (run) => {
    const isSuccessfulCi = run.event === "pull_request" && run.conclusion === "success" && run.path === ".github/workflows/ci.yml";
    const isThisHead = run.head_sha === sha && run.head_repository?.full_name === repository;
    const isReleaseBranch = run.head_branch?.startsWith(RELEASE_PR_BRANCH_PREFIX) && (!branch || run.head_branch === branch);
    return isSuccessfulCi && isThisHead && isReleaseBranch;
  };
  return runs.filter(isReleaseCiRun).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}

// The successful CI run of merged release pull request `pullRequest` at head `sha`, with its
// unexpired artifacts by name, or `{ reason }` when there is none. Callers MUST still verify each
// artifact's attestation before using it.
export function findReleaseRun({ repository, sha, pullRequest, runGh = gh }) {
  if (!sha) return { reason: "no release pull request head commit" };
  if (!/^[1-9][0-9]*$/u.test(pullRequest ?? "")) return { reason: "no merged release pull request to reuse from" };
  const pull = JSON.parse(runGh(["api", `repos/${repository}/pulls/${pullRequest}`]));
  if (!isReleasePull(pull, { repository, sha }))
    return { reason: `pull request ${pullRequest} is not the merged release pull request of ${sha} into main` };
  const runs = JSON.parse(runGh(["api", `repos/${repository}/actions/runs?head_sha=${sha}&event=pull_request&status=success&per_page=30`])).workflow_runs;
  const run = latestReleaseRun(runs ?? [], { repository, sha, branch: pull.head.ref });
  if (!run) return { reason: `no successful release pull request CI run for ${sha}` };
  const artifacts = JSON.parse(runGh(["api", `repos/${repository}/actions/runs/${run.id}/artifacts?per_page=100`])).artifacts ?? [];
  return { run, artifacts: new Map(artifacts.filter((artifact) => !artifact.expired).map((artifact) => [artifact.name, artifact])) };
}

const oneLine = (text) => text.replace(/[\r\n]+/gu, " ");

// Runs a reuse `lookup` and writes `outputs(result)` to GITHUB_OUTPUT (stdout without one). A lookup
// that throws warns and writes `fallback(reason)` instead: the release then builds from source,
// which MUST never fail it.
export function writeReuseLookup({ env, label, lookup, fallback, outputs }) {
  let result;
  try {
    result = lookup();
  } catch (error) {
    result = fallback(`lookup failed: ${error.message}`);
    // A lookup that always fails (a missing permission, an API change) would otherwise turn reuse
    // off for good without anyone noticing.
    process.stdout.write(`::warning title=${label} reuse lookup failed::${oneLine(error.message)}\n`);
  }
  process.stdout.write(`${label} reuse: ${oneLine(result.reason)}\n`);
  const lines = outputs(result);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
  return result;
}
