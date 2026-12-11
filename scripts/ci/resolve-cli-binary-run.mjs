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

import process from "node:process";
import { pathToFileURL } from "node:url";

import { artifactName } from "./cli-release-binary.mjs";
import { findReleaseRun, writeReuseLookup } from "./release-pr-run.mjs";

const unmarked = (matrix, reason) => ({ matrix: matrix.map((platform) => ({ ...platform, ci_run_id: "" })), reason });

export function planReuse({ repository, sha, pullRequest, matrix, runGh }) {
  const found = findReleaseRun({ repository, sha, pullRequest, runGh });
  if (!found.run) return unmarked(matrix, found.reason);
  const { run, artifacts } = found;
  const marked = matrix.map((platform) => ({ ...platform, ci_run_id: artifacts.has(artifactName(platform.package)) ? String(run.id) : "" }));
  const count = marked.filter((platform) => platform.ci_run_id).length;
  return { matrix: marked, reason: `run ${run.id} (${run.html_url}) has ${count} of ${marked.length} CLI binaries` };
}

export function main(env = process.env, runGh) {
  const matrix = JSON.parse(env.MATRIX);
  return writeReuseLookup({
    env,
    label: "CLI binary",
    lookup: () => planReuse({ repository: env.GITHUB_REPOSITORY, sha: env.ARTIFACT_SHA, pullRequest: env.ARTIFACT_PR, matrix, runGh }),
    fallback: (reason) => unmarked(matrix, reason),
    outputs: (result) => `matrix=${JSON.stringify(result.matrix)}\n`,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
