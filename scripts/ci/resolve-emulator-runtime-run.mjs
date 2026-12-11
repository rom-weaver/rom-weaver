#!/usr/bin/env node

// Finds the release pull request CI run whose emulator runtimes the release can reuse, and that
// run's `emulator-runtime-<platform>` upload for every platform in sources.json. Prints `run-id` and
// `artifact-ids` (comma-separated, in sources.json order), both empty unless every platform has one.
//
// This only looks up where the runtimes might be. The release still refuses them unless every
// archive's attestation and recorded commit pin it to that pull request and the release tree
// (release.yml), and then builds from source. So every failure here MUST print empty outputs
// instead of failing the release.
//
// Required env: GITHUB_REPOSITORY
// Optional env: GH_TOKEN, ARTIFACT_SHA (the release pull request's head commit), ARTIFACT_PR (its
// number; without one nothing is reused), GITHUB_OUTPUT

import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { findReleaseRun, writeReuseLookup } from "./release-pr-run.mjs";

const SOURCES = new URL("../emulator-runtime/sources.json", import.meta.url);

/** Name of the artifact emulator-runtime.yml uploads for a platform's runtime. */
export const runtimeArtifactName = (platform) => `emulator-runtime-${platform}`;

const none = (reason) => ({ runId: "", artifactIds: "", reason });

export function planRuntimeReuse({ repository, sha, pullRequest, platforms, runGh }) {
  const found = findReleaseRun({ repository, sha, pullRequest, runGh });
  if (!found.run) return none(found.reason);
  const { run, artifacts } = found;
  const missing = platforms.filter((platform) => !artifacts.has(runtimeArtifactName(platform)));
  if (missing.length) return none(`run ${run.id} has no emulator runtime for ${missing.join(", ")}`);
  return {
    runId: String(run.id),
    artifactIds: platforms.map((platform) => artifacts.get(runtimeArtifactName(platform)).id).join(","),
    reason: `run ${run.id} (${run.html_url}) has every emulator runtime`,
  };
}

export function main(env = process.env, runGh, platforms = JSON.parse(readFileSync(SOURCES, "utf8")).platforms) {
  return writeReuseLookup({
    env,
    label: "Emulator runtime",
    lookup: () => planRuntimeReuse({ repository: env.GITHUB_REPOSITORY, sha: env.ARTIFACT_SHA, pullRequest: env.ARTIFACT_PR, platforms, runGh }),
    fallback: none,
    outputs: (result) => `run-id=${result.runId}\nartifact-ids=${result.artifactIds}\n`,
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
