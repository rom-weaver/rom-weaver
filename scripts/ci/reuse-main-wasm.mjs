#!/usr/bin/env node

// Installs the WASM module that a run of main signed, for the release pull request. Its tree differs
// from main's by versions and docs, so this compares the module's own inputs, which ignore both,
// instead of the whole tree. fetch-verified-wasm.mjs makes every other check.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { fetchVerifiedWasm, reportVerified, WASM_DIRECTORY } from "./fetch-verified-wasm.mjs";
import { DEFAULT_BRANCH, isTrustedRun, newestFirst } from "./resolve-wasm-run.mjs";

// The files the build emits. The job regenerates the attribution files from its own checkout.
export const MODULE_FILES = ["rom-weaver-app.wasm", "rom-weaver-app.wasm.br", "rom-weaver-app.wasm.prod.sha256"];

const LISTED_RUNS = 10;
const BASIS_SCRIPT = fileURLToPath(new URL("../wasm/wasm-cache-basis.sh", import.meta.url));

export const readWasmInputs = (commit, { cwd, env } = {}) =>
  execFileSync("bash", [BASIS_SCRIPT, commit], { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const selectModuleFiles = (files) => {
  const missing = MODULE_FILES.filter((file) => !files.includes(file));
  if (missing.length) throw new Error(`the signed artifact lacks ${missing.join(", ")}`);
  return MODULE_FILES;
};

export function reuseMainWasm({ repository, expectedSha, destination, workDir, readInputs = readWasmInputs, runGh, serverUrl }) {
  const expectedInputs = readInputs(expectedSha);
  const requireSameSource = ({ sourceDigest }) => {
    if (readInputs(sourceDigest) !== expectedInputs) throw new Error(`the WASM inputs of ${sourceDigest} differ from ${expectedSha}`);
  };
  const query = `branch=${DEFAULT_BRANCH}&status=success&per_page=${LISTED_RUNS}`;
  const runs = JSON.parse(runGh(["api", `repos/${repository}/actions/workflows/ci.yml/runs?${query}`, "--jq", ".workflow_runs"]) || "[]");
  const failures = [];
  // Without a pull request number, only push and dispatch runs of main are trusted.
  for (const run of newestFirst(runs).filter((candidate) => isTrustedRun(candidate, { repository }))) {
    try {
      requireSameSource({ sourceDigest: run.head_sha });
      const runId = String(run.id);
      const result = fetchVerifiedWasm({ repository, runId, expectedSha, destination, workDir: join(workDir, runId), requireSameSource, selectFiles: selectModuleFiles, runGh, serverUrl });
      return { runId, ...result };
    } catch (error) {
      failures.push(`run ${run.id}: ${String(error.message).split("\n")[0]}`);
    }
  }
  throw new Error(failures.length ? failures.join("; ") : "main has no trusted run");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repository, DESTINATION: destination = WASM_DIRECTORY, GITHUB_SERVER_URL: serverUrl } = process.env;
  const runGh = (args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
  reportVerified((workDir) => reuseMainWasm({ repository, expectedSha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), destination, workDir, runGh, serverUrl: serverUrl || undefined }));
}
