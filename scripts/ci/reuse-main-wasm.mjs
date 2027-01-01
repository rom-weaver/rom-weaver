#!/usr/bin/env node

// Installs the WASM module that a run of main signed, for the release pull request. Versions and docs
// make their trees differ, so this compares the module's inputs instead.
// fetch-verified-wasm.mjs makes every other check.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { WASM_APP_MODULE, WASM_MODULES } from "../wasm/wasm-modules.mjs";
import { fetchVerifiedWasm, firstVerifiedRun, gh, reportVerified, WASM_DIRECTORY } from "./fetch-verified-wasm.mjs";
import { DEFAULT_BRANCH, isTrustedRun, newestFirst } from "./resolve-wasm-run.mjs";

// The files the build emits. The job regenerates the attribution files from its own checkout.
export const MODULE_FILES = [...WASM_MODULES.flatMap((name) => [name, `${name}.br`]), `${WASM_APP_MODULE}.prod.sha256`];

const LISTED_RUNS = 10;
const BASIS_SCRIPT = fileURLToPath(new URL("../wasm/wasm-cache-basis.sh", import.meta.url));

export const readWasmInputs = (commit, { cwd, env } = {}) =>
  execFileSync("bash", [BASIS_SCRIPT, commit], { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const selectModuleFiles = (files) => {
  const missing = MODULE_FILES.filter((file) => !files.includes(file));
  if (missing.length) throw new Error(`the signed artifact lacks ${missing.join(", ")}`);
  return MODULE_FILES;
};

export function reuseMainWasm({ repository, expectedSha, destination, workDir, readInputs = readWasmInputs, runGh = gh, serverUrl }) {
  const expectedInputs = readInputs(expectedSha);
  const requireSameSource = ({ sourceDigest }) => {
    if (readInputs(sourceDigest) !== expectedInputs) throw new Error(`the WASM inputs of ${sourceDigest} differ from ${expectedSha}`);
  };
  const query = `branch=${DEFAULT_BRANCH}&status=success&per_page=${LISTED_RUNS}`;
  const runs = JSON.parse(runGh(["api", `repos/${repository}/actions/workflows/ci.yml/runs?${query}`, "--jq", ".workflow_runs"]) || "[]");
  // Without a pull request number, only push and dispatch runs of main are trusted.
  const candidates = new Map(newestFirst(runs).filter((run) => isTrustedRun(run, { repository })).map((run) => [String(run.id), run]));
  return firstVerifiedRun(candidates.keys(), (runId) => {
    // Checked again on the signed commit; here it saves the download.
    requireSameSource({ sourceDigest: candidates.get(runId).head_sha });
    return fetchVerifiedWasm({ repository, runId, expectedSha, destination, workDir: join(workDir, runId), requireSameSource, selectFiles: selectModuleFiles, runGh, serverUrl });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repository, DESTINATION: destination = WASM_DIRECTORY, GITHUB_SERVER_URL: serverUrl } = process.env;
  reportVerified((workDir) => reuseMainWasm({ repository, expectedSha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), destination, workDir, serverUrl: serverUrl || undefined }));
}
