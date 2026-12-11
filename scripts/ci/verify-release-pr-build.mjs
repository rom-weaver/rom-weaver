#!/usr/bin/env node

// Checks files that the release pull request's CI run built before a release ships them, and prints
// the commit they were built from. build.json is not signed, so its commit counts only once that
// commit has the release's tree and every file's attestation names it, the pull request's merge
// ref, ci.yml as the signer, and a GitHub-hosted runner. Exits non-zero with the reason otherwise.
//
// Usage: verify-release-pr-build.mjs --pr <number> --tree <release tree> --build-json <path> <file>...
// Env: GITHUB_REPOSITORY, GITHUB_SERVER_URL, GH_TOKEN

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { certIdentityFor, sourceRefFor, verifyArgs } from "./fetch-verified-wasm.mjs";

const OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const PR_NUMBER = /^[1-9][0-9]*$/u;
const COMMIT = /^[0-9a-f]{40}$/u;

const gh = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

export function verifyReleasePrBuild({ repository, serverUrl, pullRequest, tree, buildJson, files, runGh = gh }) {
  if (!PR_NUMBER.test(pullRequest ?? "")) throw new Error("no release pull request number");
  if (!files.length) throw new Error("no files to verify");
  const source = JSON.parse(readFileSync(buildJson, "utf8")).sourceSha;
  if (!COMMIT.test(source ?? "")) throw new Error(`${buildJson} names no commit`);
  const sourceTree = runGh(["api", `repos/${repository}/git/commits/${source}`, "--jq", ".tree.sha"]);
  if (sourceTree !== tree) throw new Error(`commit ${source} has tree ${sourceTree}, not ${tree}`);
  const event = "pull_request";
  const identity = certIdentityFor({ serverUrl, repository, event, prNumber: pullRequest });
  const sourceRef = sourceRefFor({ event, prNumber: pullRequest });
  for (const file of files) {
    // --signer-digest pins the workflow that signed to that commit's own ci.yml.
    runGh([...verifyArgs({ file, repository, identity, sourceRef, sourceDigest: source }), "--cert-oidc-issuer", OIDC_ISSUER, "--signer-digest", source]);
  }
  return source;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { pr: { type: "string" }, tree: { type: "string" }, "build-json": { type: "string" } },
  });
  const source = verifyReleasePrBuild({
    repository: process.env.GITHUB_REPOSITORY,
    serverUrl: process.env.GITHUB_SERVER_URL,
    pullRequest: values.pr,
    tree: values.tree,
    buildJson: values["build-json"],
    files: positionals,
  });
  process.stdout.write(`${source}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
