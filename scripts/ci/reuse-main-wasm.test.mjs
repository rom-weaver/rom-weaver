import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { load } from "js-yaml";

import { git, isolatedEnv } from "../test-git.mjs";
import { makeTempDir } from "../test-temp-dirs.mjs";
import { WORKFLOW_PATH } from "./resolve-wasm-run.mjs";
import { MODULE_FILES, readWasmInputs, reuseMainWasm } from "./reuse-main-wasm.mjs";
import { buildManifest, MANIFEST_NAME } from "./wasm-manifest.mjs";

const REPO = "octo/rom-weaver";
const RELEASE = "a".repeat(40);
const MAIN = "b".repeat(40);
const OLDER = "c".repeat(40);
const ARTIFACT = { ...Object.fromEntries(MODULE_FILES.map((name) => [name, name])), NOTICE: "main's notice" };

const write = (root, files) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
};
const mainRun = (overrides = {}) => ({
  id: 100,
  path: WORKFLOW_PATH,
  event: "push",
  head_branch: "main",
  head_sha: MAIN,
  status: "completed",
  conclusion: "success",
  created_at: "2026-01-02T00:00:00Z",
  repository: { full_name: REPO },
  head_repository: { full_name: REPO },
  ...overrides,
});

function reuse({ runs = [mainRun()], inputs = { [RELEASE]: "same", [MAIN]: "same" }, artifact = ARTIFACT, signed = artifact, unsigned = [] }) {
  const manifest = buildManifest(write(makeTempDir("main-wasm-signed-"), signed));
  const destination = makeTempDir("main-wasm-destination-");
  const verified = [];
  const runGh = (args) => {
    if (args[0] === "api" && args[1].includes("/workflows/ci.yml/runs?")) return JSON.stringify(runs);
    if (args[0] === "api") return JSON.stringify(runs.find((run) => args[1].endsWith(`/runs/${run.id}`)));
    if (args[0] === "run") {
      const isModule = args[args.indexOf("--name") + 1] === "wasm-prod";
      write(args[args.indexOf("--dir") + 1], isModule ? artifact : { [MANIFEST_NAME]: manifest });
      return "";
    }
    const digest = args[args.indexOf("--source-digest") + 1];
    if (unsigned.includes(digest)) throw new Error("no matching attestation");
    verified.push(args);
    return "";
  };
  const readInputs = (commit) => {
    if (!(commit in inputs)) throw new Error(`no such commit ${commit}`);
    return inputs[commit];
  };
  const run = () => reuseMainWasm({ repository: REPO, expectedSha: RELEASE, destination, workDir: makeTempDir("main-wasm-work-"), readInputs, runGh });
  return { destination, run, verified };
}

test("installs only the module files from a signed main run with the same inputs", () => {
  const { destination, run, verified } = reuse({});
  assert.equal(run().runId, "100");
  assert.deepEqual(readdirSync(destination).sort(), [...MODULE_FILES].sort(), "attribution comes from the release checkout");
  assert.equal(verified.length, 1);
  assert.ok(verified[0].includes(`https://github.com/${REPO}/${WORKFLOW_PATH}@refs/heads/main`));
});

test("falls back to an older run of main when the newest one cannot be used", () => {
  const runs = [mainRun(), mainRun({ id: 90, head_sha: OLDER, created_at: "2026-01-01T00:00:00Z" })];
  assert.equal(reuse({ runs, inputs: { [RELEASE]: "same", [MAIN]: "changed", [OLDER]: "same" } }).run().runId, "90");
  assert.equal(reuse({ runs, inputs: { [RELEASE]: "same", [MAIN]: "same", [OLDER]: "same" }, unsigned: [MAIN] }).run().runId, "90");
});

test("installs nothing when no run of main provably built the same module", () => {
  const cases = {
    "different inputs": [{ inputs: { [RELEASE]: "same", [MAIN]: "changed" } }, /inputs of .* differ/u],
    "unknown commit": [{ inputs: { [RELEASE]: "same" } }, /no such commit/u],
    "no attestation": [{ unsigned: [MAIN] }, /no matching attestation/u],
    "altered module": [{ artifact: { ...ARTIFACT, "rom-weaver-app.wasm": "altered" }, signed: ARTIFACT }, /rom-weaver-app\.wasm/u],
    "missing module file": [{ artifact: { NOTICE: "notice" } }, /lacks rom-weaver-app\.wasm/u],
    "pull request run": [{ runs: [mainRun({ event: "pull_request" })] }, /no candidate run/u],
    "other branch": [{ runs: [mainRun({ head_branch: "feature" })] }, /no candidate run/u],
    "other workflow": [{ runs: [mainRun({ path: ".github/workflows/other.yml" })] }, /no candidate run/u],
    "failed run": [{ runs: [mainRun({ conclusion: "failure" })] }, /no candidate run/u],
    "no runs": [{ runs: [] }, /no candidate run/u],
  };
  for (const [name, [setup, error]] of Object.entries(cases)) {
    const { destination, run } = reuse(setup);
    assert.throws(run, error, name);
    assert.deepEqual(readdirSync(destination), [], name);
  }
});

test("module files match the ones the wasm cache stores", () => {
  const action = load(readFileSync(new URL("../../.github/actions/wasm-cache/action.yml", import.meta.url), "utf8"));
  const paths = action.runs.steps.find((step) => step.id === "paths").run;
  assert.ok(paths.includes(`cache_names=(${MODULE_FILES.join(" ")})`));
});

test("real commits: a version bump keeps the inputs, a source or toolchain edit changes them", () => {
  const repo = makeTempDir("main-wasm-repo-");
  const inputsOf = (commit) => readWasmInputs(commit, { cwd: repo, env: isolatedEnv() });
  const commit = (files) => {
    write(repo, files);
    git(repo, "add", "-A");
    git(repo, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "commit");
    return inputsOf(git(repo, "rev-parse", "HEAD"));
  };
  const manifest = (version) => `[package]\nname = "core"\nversion = "${version}"\n`;
  git(repo, "init", "-q");
  const base = commit({
    "Cargo.toml": '[workspace]\nmembers = ["crates/core"]\n',
    "crates/core/Cargo.toml": manifest("1.0.0"),
    "crates/core/src/lib.rs": "",
    ".config/mise.toml": '[tools]\nrust = "1.0.0"\n',
  });
  assert.equal(commit({ "crates/core/Cargo.toml": manifest("1.1.0"), "docs/a.md": "docs" }), base);
  assert.notEqual(commit({ "crates/core/src/lib.rs": "// edit" }), base);
  assert.notEqual(commit({ "crates/core/src/lib.rs": "", ".config/mise.toml": '[tools]\nrust = "1.1.0"\n' }), base);
  assert.throws(() => inputsOf("f".repeat(40)));
});
