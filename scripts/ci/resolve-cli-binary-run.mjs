#!/usr/bin/env node

// Finds the release pull request CI run whose CLI binaries the release can reuse, and marks each
// platform in the matrix with that run's id (`ci_run_id`, empty when nothing is reusable).
//
// This only looks up where an artifact might be. The platform build still refuses it unless its
// build.json matches the release commit's tree and every file matches its hash
// (scripts/ci/cli-release-binary.mjs), and then builds from source. So every failure here MUST leave
// `ci_run_id` empty for every platform instead of failing the release.
//
// Required env: GITHUB_REPOSITORY, MATRIX (the platform matrix JSON)
// Optional env: GH_TOKEN, ARTIFACT_SHA (the release pull request's head commit), ARTIFACT_PR (its
// number; without one nothing is reused), GITHUB_OUTPUT

import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { artifactName } from "./cli-release-binary.mjs";
import { findReleaseRun } from "./release-pr-run.mjs";

export function planReuse({ repository, sha, pullRequest, matrix, runGh }) {
  const found = findReleaseRun({ repository, sha, pullRequest, runGh });
  if (!found.run) return { matrix: matrix.map((platform) => ({ ...platform, ci_run_id: "" })), reason: found.reason };
  const { run, artifacts } = found;
  const marked = matrix.map((platform) => ({ ...platform, ci_run_id: artifacts.has(artifactName(platform.package)) ? String(run.id) : "" }));
  const count = marked.filter((platform) => platform.ci_run_id).length;
  return { matrix: marked, reason: `run ${run.id} (${run.html_url}) has ${count} of ${marked.length} CLI binaries` };
}

export function main(env = process.env, runGh) {
  const matrix = JSON.parse(env.MATRIX);
  let result;
  try {
    result = planReuse({ repository: env.GITHUB_REPOSITORY, sha: env.ARTIFACT_SHA, pullRequest: env.ARTIFACT_PR, matrix, runGh });
  } catch (error) {
    result = { matrix: matrix.map((platform) => ({ ...platform, ci_run_id: "" })), reason: `lookup failed: ${error.message}` };
    // A lookup that always fails (a missing permission, an API change) would otherwise turn reuse
    // off for good without anyone noticing.
    process.stdout.write(`::warning title=CLI binary reuse lookup failed::${error.message.replace(/[\r\n]+/gu, " ")}\n`);
  }
  process.stdout.write(`CLI binary reuse: ${result.reason}\n`);
  const line = `matrix=${JSON.stringify(result.matrix)}\n`;
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
