import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";

const action = readFileSync(
  new URL("../../.github/actions/setup-build-env/action.yml", import.meta.url),
  "utf8",
);
const steps = action.split(/^    - name: /mu);
const buildSetup = readFileSync(new URL("../../.github/actions/wasm-build/action.yml", import.meta.url), "utf8")
  .split(/^    - name: /mu)
  .find((body) => body.startsWith("Set up WASM build environment\n"));
const step = (name) => {
  const body = steps.find((entry) => entry.startsWith(`${name}\n`));
  assert.ok(body, `missing setup step: ${name}`);
  return body;
};

const assertStepsInOrder = (first, second) => {
  assert.ok(steps.indexOf(step(first)) < steps.indexOf(step(second)), `${first} MUST run before ${second}`);
};

const selected = (name, inputs, ref) => {
  const condition = step(name).match(/^      if: (.+)$/mu)?.[1];
  assert.ok(condition, `missing condition: ${name}`);
  return runInNewContext(condition.replaceAll("inputs.cache-save", "inputs.cacheSave").replaceAll("inputs.cache-restore", "inputs.cacheRestore"), {
    inputs: { cacheRestore: "true", ...inputs },
    github: { ref },
  });
};

for (const [name, sccache, cacheSave, ref, saves, restores, cacheRestore] of [
  ["main", "true", "true", "refs/heads/main", true, false],
  ["pull request", "true", "true", "refs/pull/7/merge", false, true],
  ["tag", "true", "true", "refs/tags/v0.15.1", false, true],
  ["restore-only main", "true", "false", "refs/heads/main", false, true],
  ["disabled main", "false", "true", "refs/heads/main", false, false],
  ["disabled pull request", "false", "true", "refs/pull/7/merge", false, false],
  ["no cache, main", "true", "true", "refs/heads/main", false, false, "false"],
  ["no cache, release pull request", "true", "true", "refs/pull/7/merge", false, false, "false"],
]) {
  test(`sccache persistence: ${name}`, () => {
    const inputs = { sccache, cacheSave, ...(cacheRestore ? { cacheRestore } : {}) };
    assert.equal(selected("Cache sccache objects", inputs, ref), saves);
    assert.equal(selected("Restore sccache objects", inputs, ref), restores);
    assert.equal(selected("Configure sccache", inputs, ref), sccache === "true");
    assert.equal(selected("Zero sccache statistics", inputs, ref), sccache === "true");
  });
}

test("both sccache restore paths use the same store and compatible prefix", () => {
  const paths = [step("Cache sccache objects"), step("Restore sccache objects")];
  const entries = paths.map((body) => ({
    path: body.match(/^        path: (.+)$/mu)?.[1],
    key: body.match(/^        key: (.+)$/mu)?.[1],
    prefix: body.match(/restore-keys: \|\n          (.+)/u)?.[1],
  }));
  assert.deepEqual(entries[0], entries[1]);
  assert.equal(entries[0].path, "${{ runner.temp }}/sccache");
  assert.equal(entries[0].key, `${entries[0].prefix}${"${{ github.sha }}"}`);
  assert.match(entries[0].prefix, /github\.job.*runner\.os.*runner\.arch/u);
});

test("sccache setup exports a bounded store", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "wasm-ci-cache-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const envFile = join(directory, "github-env");
  const body = step("Configure sccache").match(/      run: \|\n((?: {8}.*\n|\n)+)/u)?.[1];
  assert.ok(body, "missing sccache setup script");
  execFileSync("bash", ["-e", "-o", "pipefail", "-c", body.replace(/^ {8}/gmu, "")], {
    env: { ...process.env, RUNNER_TEMP: directory, GITHUB_ENV: envFile },
  });
  assert.equal(
    readFileSync(envFile, "utf8"),
    `SCCACHE_DIR=${directory}/sccache\nSCCACHE_CACHE_SIZE=1G\n`,
  );
  assertStepsInOrder("Restore sccache objects", "Zero sccache statistics");
  assertStepsInOrder("Install mise-pinned tools", "Zero sccache statistics");
});

test("CI only installs the Rust compiler cache when it must compile WASM", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const workflowSteps = workflow.split(/^      - name: /mu);
  const build = workflowSteps.find((body) => body.startsWith("Build production WASM\n"));
  const hit = workflowSteps.find((body) => body.startsWith("Set up cached WASM environment\n"));
  assert.ok(buildSetup);
  assert.ok(hit);
  assert.match(build, /if: steps\.wasm-cache\.outputs\.cache-hit != 'true'/u);
  assert.match(build, /uses: \.\/\.github\/actions\/wasm-build/u);
  assert.match(buildSetup, /sccache: "true"/u);
  assert.doesNotMatch(hit, /sccache: "true"/u);
});

test("WASM C cache avoids the native-sized eviction ceiling", () => {
  assert.match(buildSetup, /ccache-maxsize: 1G/u);
  assert.match(action, /ccache-maxsize:[\s\S]*?default: 300M/u);
});

test("sccache comes from the mise pin, not the old apt package", () => {
  const mise = readFileSync(new URL("../../.config/mise.toml", import.meta.url), "utf8");
  assert.match(mise, /^"aqua:mozilla\/sccache" = "0\.17\.0"$/mu);
  assert.match(mise, /^RUSTC_WRAPPER = \{ value = .*, tools = true \}$/mu);
  assert.match(step("Select mise tools"), /WANTED: .*inputs\.sccache == 'true' && ' sccache'/u);
  const install = readFileSync(new URL("./install-system-dependencies.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(install, /INSTALL_SCCACHE/u);
});

// sccache cannot cache incremental compilations, and a cached target would keep their state.
test("CI builds without incremental compilation", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "incremental-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const envFile = join(directory, "github-env");
  const body = step("Turn off incremental Cargo builds");
  assert.doesNotMatch(body, /^      if:/mu);
  execFileSync("bash", ["-e", "-o", "pipefail", "-c", body.match(/^      run: (.+)$/mu)[1]], {
    env: { ...process.env, GITHUB_ENV: envFile },
  });
  assert.equal(readFileSync(envFile, "utf8"), "CARGO_INCREMENTAL=0\n");
  assertStepsInOrder("Turn off incremental Cargo builds", "Install mise-pinned tools");
});

// Any value overrides Cargo's profiles, and a mise value would also replace CI's.
test("local builds leave CARGO_INCREMENTAL unset", () => {
  const mise = readFileSync(new URL("../../.config/mise.toml", import.meta.url), "utf8");
  assert.doesNotMatch(mise, /^CARGO_INCREMENTAL\b/mu);
});
