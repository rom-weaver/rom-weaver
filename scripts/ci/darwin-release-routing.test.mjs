import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { isDarwin, planFallback, reusedOutput, splitDarwin } from "./darwin-release-plan.mjs";

const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const build = load(read(".github/workflows/npm-build.yml")).jobs;
const publish = load(read(".github/workflows/npm-publish.yml")).jobs;
const matrix = JSON.parse(read(".github/cli-platforms.json"));
const darwin = matrix.filter(isDarwin);
const MACOS = /^macos-/u;

// GitHub expressions are close enough to JavaScript once hyphenated job names are quoted.
const evaluate = (expression, context) =>
  runInNewContext(expression.replace(/^\$\{\{|\}\}$/gu, "").replace(/needs\.([a-z-]+)/gu, 'needs["$1"]'), {
    cancelled: () => false,
    startsWith: (value, prefix) => value.startsWith(prefix),
    ...context,
  });

test("the platform matrix has the two Darwin packages, each built on macOS and run on macOS", () => {
  assert.deepEqual(darwin.map((platform) => platform.package), ["darwin-arm64", "darwin-x64"]);
  for (const platform of darwin) {
    assert.match(platform.runner, MACOS);
    assert.match(platform.native_runner, MACOS);
  }
});

test("splitDarwin keeps every platform exactly once and only Darwin in the Darwin list", () => {
  const { build: other, darwin: onlyDarwin } = splitDarwin(matrix);
  assert.deepEqual(onlyDarwin, darwin);
  assert.equal(other.length + onlyDarwin.length, matrix.length);
  assert.ok(other.every((platform) => !platform.package.startsWith("darwin-")));
  assert.ok(other.every((platform) => !MACOS.test(platform.runner)), "non-Darwin builds never use a macOS runner");
});

test("a verified CI binary for both Darwin packages plans no macOS build", () => {
  const reused = Object.fromEntries(darwin.map((platform) => [reusedOutput(platform), "true"]));
  assert.deepEqual(planFallback(darwin, reused), { matrix: [], count: 0 });
});

test("every Darwin package without a confirmed reuse falls back to a macOS build", () => {
  const [arm, x64] = darwin;
  const fallbackOf = (reused) => planFallback(darwin, reused).matrix.map((platform) => platform.package);
  assert.deepEqual(fallbackOf({ [reusedOutput(arm)]: "true" }), ["darwin-x64"], "one package missing a CI binary");
  assert.deepEqual(fallbackOf({ [reusedOutput(x64)]: "true", [reusedOutput(arm)]: "false" }), ["darwin-arm64"], "a binary that failed verification");
  assert.deepEqual(fallbackOf({}), ["darwin-arm64", "darwin-x64"], "a reuse job that failed or never ran reports nothing");
  assert.deepEqual(fallbackOf(undefined), ["darwin-arm64", "darwin-x64"]);
  assert.deepEqual(fallbackOf({ [reusedOutput(arm)]: "TRUE", [reusedOutput(x64)]: "1" }), ["darwin-arm64", "darwin-x64"], "only exactly true counts");
  for (const platform of planFallback(darwin, {}).matrix) assert.match(platform.runner, MACOS, "the fallback builds on the macOS build runner");
});

test("the workflow steps run the planner through GITHUB_OUTPUT", () => {
  const directory = mkdtempSync(join(tmpdir(), "rom-weaver-darwin-plan-"));
  try {
    const run = (command, env) => {
      const output = join(directory, `${command}.out`);
      writeFileSync(output, "");
      const script = fileURLToPath(new URL("./darwin-release-plan.mjs", import.meta.url));
      const result = spawnSync(process.execPath, [script, command], { encoding: "utf8", env: { ...process.env, ...env, GITHUB_OUTPUT: output } });
      assert.equal(result.status, 0, result.stderr);
      return Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    };
    const split = run("split", { MATRIX: JSON.stringify(matrix) });
    assert.deepEqual(JSON.parse(split.darwin), darwin);
    const fallback = run("fallback", { DARWIN: split.darwin, REUSED: JSON.stringify({ "reused-darwin-x64": "true" }) });
    assert.equal(fallback.count, "1");
    assert.deepEqual(JSON.parse(fallback.matrix).map((platform) => platform.package), ["darwin-arm64"]);
    assert.equal(run("fallback", { DARWIN: split.darwin, REUSED: "" }).count, "2", "an empty outputs object builds both");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("only the fallback job requests the Darwin build runner", () => {
  const plan = build.plan;
  const split = plan.steps.find((step) => step.id === "split");
  assert.equal(split.run, "node scripts/ci/darwin-release-plan.mjs split");
  assert.equal(split.env.MATRIX, "${{ steps.reuse.outputs.matrix }}", "split sees the matrix marked with ci_run_id");
  assert.equal(plan.outputs.platforms, "${{ steps.reuse.outputs.matrix }}", "dry-runs and publish still get every platform");
  assert.equal(build["platform-build"].strategy.matrix.include, "${{ fromJSON(needs.plan.outputs.build) }}");
  assert.equal(build["platform-build"]["runs-on"], "${{ matrix.runner }}");
  assert.equal(build["platform-reuse-darwin"].strategy.matrix.include, "${{ fromJSON(needs.plan.outputs.darwin) }}");
  assert.equal(build["platform-reuse-darwin"]["runs-on"], "ubuntu-24.04");
  const macos = build["platform-build-macos"];
  assert.equal(macos["runs-on"], "${{ matrix.runner }}");
  assert.equal(macos.strategy.matrix.include, "${{ fromJSON(needs.platform-build-macos-plan.outputs.matrix) }}");
  assert.equal(build["platform-build-macos-plan"]["runs-on"], "ubuntu-24.04");
  // Nothing else builds or stages on a runner chosen from the matrix besides the dry-run.
  const matrixRunners = Object.entries(build).filter(([, job]) => String(job["runs-on"]).includes("matrix.")).map(([name]) => name).sort();
  assert.deepEqual(matrixRunners, ["platform-build", "platform-build-macos", "platform-dry-run"]);
  assert.equal(build["platform-dry-run"]["runs-on"], "${{ matrix.native_runner }}");
  assert.equal(build["platform-dry-run"].strategy.matrix.include, "${{ fromJSON(needs.plan.outputs.platforms) }}");
});

test("the fallback is planned from exactly the outputs the reuse job sets, and only after a confirmed upload", () => {
  const reuse = build["platform-reuse-darwin"];
  assert.deepEqual(Object.keys(reuse.outputs).sort(), darwin.map(reusedOutput).sort());
  for (const [name, value] of Object.entries(reuse.outputs)) assert.equal(value, `\${{ steps.mark.outputs.${name} }}`);
  const names = reuse.steps.map((step) => step.id ?? step.name ?? step.uses);
  const upload = reuse.steps.find((step) => step.uses === "actions/upload-artifact@v7");
  assert.equal(upload.with.name, "npm-platform-${{ matrix.package }}");
  assert.equal(upload.if, "steps.reuse.outputs.reused == 'true'");
  assert.ok(reuse.steps.findIndex((step) => step === upload) < names.indexOf("mark"), "marked only after the upload");
  assert.equal(reuse.steps.find((step) => step.id === "mark").if, "steps.reuse.outputs.reused == 'true'");
  const planner = build["platform-build-macos-plan"];
  assert.equal(planner.steps.find((step) => step.id === "fallback").env.REUSED, "${{ toJSON(needs.platform-reuse-darwin.outputs) }}");
  assert.match(planner.if, /!cancelled\(\)/u, "a failed reuse job still plans the fallback");
  const compile = build["platform-build-macos"].steps.find((step) => step.uses === "./.github/actions/build-cli-platform");
  assert.equal(compile.with.package, "${{ matrix.package }}");
  assert.equal(compile.with["identify-release-tree"], "build");
  assert.ok(build["platform-build-macos"].steps.some((step) => step.uses === "actions/upload-artifact@v7" && step.with.name === "npm-platform-${{ matrix.package }}"));
});

test("a failed reuse leg still leads to a macOS build", () => {
  assert.equal(build["platform-reuse-darwin"]["continue-on-error"], true, "the failed leg does not fail the release");
  const reuse = build["platform-reuse-darwin"];
  const stepMinutes = reuse.steps.reduce((total, step) => total + step["timeout-minutes"], 0);
  assert.ok(stepMinutes < reuse["timeout-minutes"], "a hung step fails the leg before the job limit cancels it");
  const fallback = build["platform-build-macos"].if;
  // GitHub adds an implicit success() over the whole chain to a condition without a status function.
  assert.match(fallback, /!cancelled\(\)/u);
  const runs = (result, count) =>
    evaluate(fallback, { needs: { "platform-build-macos-plan": { result, outputs: { count } } } });
  assert.equal(runs("success", "1"), true);
  assert.equal(runs("success", "0"), false, "everything was reused");
  assert.equal(runs("failure", ""), false, "no plan to build from");
});

// platform-dry-run starts only when every package was built, whichever path built it.
const gate = (results) =>
  evaluate(build["platform-dry-run"].if, {
    needs: {
      "platform-build": { result: results.build },
      "platform-build-macos-plan": { result: results.plan, outputs: { count: results.count } },
      "platform-build-macos": { result: results.macos },
    },
  });

test("the dry-run waits for every package, from the reuse leg or from a macOS build", () => {
  assert.deepEqual(build["platform-dry-run"].needs, ["plan", "platform-build", "platform-build-macos-plan", "platform-build-macos"]);
  const ok = { build: "success", plan: "success", count: "0", macos: "skipped" };
  assert.equal(gate(ok), true, "everything reused on Linux");
  assert.equal(gate({ ...ok, count: "1", macos: "success" }), true, "a fallback built on macOS");
  assert.equal(gate({ ...ok, count: "1", macos: "failure" }), false, "the macOS build failed");
  assert.equal(gate({ ...ok, count: "1", macos: "skipped" }), false, "a planned fallback that never ran");
  assert.equal(gate({ ...ok, count: "1", macos: "cancelled" }), false);
  assert.equal(gate({ ...ok, count: "", macos: "skipped" }), false, "no count is not zero");
  assert.equal(gate({ ...ok, build: "failure" }), false, "a failed non-Darwin build");
  assert.equal(gate({ ...ok, build: "skipped" }), false);
  assert.equal(gate({ ...ok, plan: "failure", count: "" }), false, "the plan itself failed");
});

test("publishing Darwin packages uses a Linux runner and everything else keeps its native runner", () => {
  const runsOn = publish.platform["runs-on"];
  for (const platform of matrix) {
    const runner = evaluate(runsOn, { matrix: platform });
    assert.equal(runner, isDarwin(platform) ? "ubuntu-24.04" : platform.native_runner, platform.package);
  }
  const steps = publish.platform.steps.map((step) => JSON.stringify(step));
  assert.ok(steps.every((step) => !/macOS|Darwin/u.test(step)), "no step is macOS-specific");
  assert.ok(steps.some((step) => step.includes("test -x")), "the executable-bit check is still there");
});
