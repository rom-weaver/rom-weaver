import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const ci = load(readFileSync(".github/workflows/ci.yml", "utf8"));
const deep = load(readFileSync(".github/workflows/quality-deep.yml", "utf8"));
const rotation = load(readFileSync(".github/workflows/quality-deep-rotation.yml", "utf8"));
const coverage = load(readFileSync(".github/workflows/coverage.yml", "utf8"));
const parity = load(readFileSync(".github/workflows/parity.yml", "utf8"));
test("nightly, manual, and release pull request analysis runs use the selected source revision", () => {
  // coverageTiers in scripts/ci/classify-changes.mjs decides which events set nightly_checks.
  assert.equal(ci.jobs.changes.outputs.nightly_checks, "${{ steps.classify.outputs.nightly_checks }}");
  assert.equal(ci.jobs.changes.outputs.quality_signals, "${{ steps.classify.outputs.quality_signals }}");
  for (const [name, tier] of [
    ["quality-fast", "nightly_checks"],
    ["quality-analysis", "quality_signals"],
    ["quality-reference", "nightly_checks"],
    ["save-collection", "nightly_checks"],
  ]) {
    assert.ok(ci.jobs[name].if.includes(`needs.changes.outputs.${tier} == 'true'`));
    assert.ok(!ci.jobs[name].if.includes("github.event_name"));
  }
  const checkout = ci.jobs["quality-analysis"].steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
  assert.equal(checkout.with.ref, "${{ github.event.pull_request.head.sha || github.sha }}");
  assert.equal(checkout.with["fetch-depth"], 0);
  assert.equal(ci.jobs.changes.outputs.last_nightly_sha, "${{ steps.last-nightly.outputs.sha }}");
  assert.ok(
    ci.jobs.changes.steps
      .find((step) => step.id === "last-nightly")
      .if.includes("github.event_name == 'workflow_dispatch'"),
  );
  assert.ok(ci.jobs["quality-fast"].needs.includes("changes"));
  const guardrails = ci.jobs["quality-fast"].steps.find((step) => step.id === "guardrails");
  assert.ok(guardrails.env.QUALITY_BASE.includes("needs.changes.outputs.last_nightly_sha"));
  assert.ok(guardrails.run.includes('git rev-parse HEAD^'));
  assert.ok(ci.jobs["quality-analysis"].needs.includes("changes"));
  const mutation = ci.jobs["quality-analysis"].steps.find((step) => step.id === "mutation");
  assert.ok(mutation.env.QUALITY_BASE.startsWith("${{ needs.changes.outputs.mutation_base ||"));
  assert.ok(mutation.env.QUALITY_BASE.includes("needs.changes.outputs.last_nightly_sha"));
  assert.equal(ci.jobs.changes.outputs.mutation_base, "${{ steps.last-nightly.outputs.mutation_sha }}");
  for (const consumer of [guardrails, ci.jobs["quality-fast"].steps.find((step) => step.id === "plan")]) {
    assert.ok(!consumer.env.QUALITY_BASE.includes("mutation_base"), "only mutation uses its own base");
  }
});
test("the save collection job gates the nightly and runs the pinned task", () => {
  const job = ci.jobs["save-collection"];
  assert.equal(job["continue-on-error"], undefined);
  assert.ok(ci.jobs.gate.needs.includes("save-collection"));
  assert.ok(job.steps.some((step) => step.run === "mise run test-save-collection"));
  const task = readFileSync(".config/mise.toml", "utf8").match(/^\[tasks\.test-save-collection\]\n[^]*?^\[/mu)[0];
  assert.match(task, /^commit=[0-9a-f]{40}$/mu, "the collection is fetched at one commit");
});
test("per-change Rust checks do not require the nightly quality jobs", () => {
  assert.ok(ci.jobs.gate.needs.includes("quality-fast"));
  assert.ok(ci.jobs.gate.needs.includes("quality-reference"));
  const fast = ci.jobs.gate.steps.find((step) => step.name === "Verify required quality checks");
  assert.ok(fast.if.includes("needs.changes.outputs.nightly_checks == 'true'"));
  const reference = ci.jobs.gate.steps.find((step) => step.name === "Verify selected pinned reference");
  assert.ok(reference.if.includes("needs.changes.outputs.nightly_checks == 'true'"));
  assert.equal(ci.jobs["quality-fast"]["continue-on-error"], undefined);
  assert.equal(ci.jobs["quality-reference"]["continue-on-error"], undefined);
  assert.equal(ci.jobs["quality-analysis"]["continue-on-error"], true);
});

test("deep browser verification executes real runtime files and uploads failure evidence", () => {
  const job = deep.jobs.browser;
  assert.equal(job.env.ROM_WEAVER_WASM_EXHAUSTIVE, "1");
  assert.ok(job["timeout-minutes"] > 0);
  const runtime = job.steps.find((s) => s.id === "runtime");
  assert.ok(runtime.run.includes("browser-runtime-lifecycle.test.mjs"));
  assert.ok(runtime.run.includes("browser-opfs-many-entries.test.mjs"));
  assert.ok(runtime.run.includes("--reporter=json"));
  assert.ok(job.steps.some((s) => s.run?.includes("runtime-resource-invariants=")));
  assert.ok(job.steps.some((s) => s.with?.["include-hidden-files"] === true));
  assert.ok(
    job.steps.some((s) => s.with?.path?.includes(".vitest/attachments/failure-screenshots")),
  );
  assert.ok(
    deep.jobs.assurance.steps
      .find((s) => s.id === "properties")
      .run.includes("rom-weaver-containers --test integration behavior_properties::"),
  );
});

test("coverage compares supplied base with all four current suite reports", () => {
  assert.equal(coverage.on.workflow_dispatch.inputs.base_ref.default, "main");
  assert.equal(
    coverage.jobs.coverage.steps.find((s) => s.name === "Checkout").with["fetch-depth"],
    0,
  );
  const changed = coverage.jobs.coverage.steps.find((s) => s.id === "changed");
  assert.ok(changed.run.includes("git check-ref-format"));
  assert.ok(changed.run.includes("git rev-parse FETCH_HEAD"));
  for (const suite of ["rust", "react-unit", "react-wasm"])
    assert.ok(changed.run.includes(`dist/coverage/${suite}/lcov.info`));
  assert.ok(changed.run.includes("--webapp-lcov dist/coverage/react-browser "));
  assert.equal((changed.run.match(/--webapp-lcov/g) ?? []).length, 3);
  for (const id of ["rust", "unit", "ui", "wasm"])
    assert.ok(changed.if.includes(`steps.${id}.outcome == 'success'`));
  assert.ok(coverage.jobs.coverage.steps.some((s) => s.run?.includes("changed-coverage=")));
});

test("live upstream parity retains failure and independent reporting", () => {
  const step = parity.jobs.parity.steps.find((s) => s.id === "parity");
  assert.ok(step.run.includes("set -euo pipefail"));
  const failure = spawnSync("bash", ["-c", "set -euo pipefail; false | cat"], { encoding: "utf8" });
  assert.equal(failure.status, 1);
  assert.ok(step.run.includes("node scripts/parity-check.mjs"));
  assert.ok(step.run.includes("tee .agent/quality-signals/live-parity.log"));
  assert.equal(step["continue-on-error"], undefined);
  assert.ok(parity.jobs.parity.steps.some((s) => s.run?.includes("live-upstream-parity=")));
});
test("nightly and deep quality lanes remain bounded and upload artifacts", () => {
  assert.ok(
    ci.jobs["quality-fast"].steps.some((step) =>
      step.run?.includes("quality-trusted-guardrails.mjs"),
    ),
  );
  assert.ok(ci.jobs["quality-analysis"].if.includes("!= '[]'"));
  for (const job of [
    ci.jobs["quality-fast"],
    ci.jobs["quality-reference"],
    ci.jobs["quality-analysis"],
    deep.jobs.assurance,
    rotation.jobs["mutation-wide"],
    rotation.jobs["mutation-webapp"],
  ]) {
    assert.ok(job["timeout-minutes"] > 0);
    assert.ok(job.steps.some((step) => step.uses?.startsWith("actions/upload-artifact@")));
  }
  assert.deepEqual(deep.jobs.assurance.strategy.matrix.signal, [
    "fuzz",
    "sanitizer",
    "miri",
    "kani",
    "properties",
  ]);
  assert.equal(deep.on.pull_request, undefined);
  // Together the two entries start one run on every day of the week.
  assert.deepEqual(deep.on.schedule, [{ cron: "17 0 * * 0-3,5,6" }, { cron: "17 0 * * 4" }]);
});

test("deep mutation plans shards dynamically, runs 1 worker per runner, and supports mutation-only dispatches", () => {
  const plan = deep.jobs["plan-mutation"];
  assert.ok(plan.steps.some((step) => step.run?.includes("scripts/quality-deep-plan.mjs")));
  const sweep = deep.jobs["mutation-sweep"];
  assert.equal(sweep.needs, "plan-mutation");
  assert.equal(sweep.strategy.matrix.shard, "${{ fromJSON(needs.plan-mutation.outputs.shards) }}");
  // A day's 14 shards all start at once, so they end within the night.
  assert.equal(sweep.strategy["max-parallel"], 20);
  assert.equal(
    plan.steps.find((step) => step.id === "plan").env.GITHUB_EVENT_NAME,
    "${{ github.event_name }}",
  );
  // The other lanes run weekly, after the plan job has waited for the night.
  for (const { if: condition } of [deep.jobs.assurance, deep.jobs.browser]) {
    assert.ok(condition.includes("github.event.schedule == '17 0 * * 4'"));
    assert.ok(condition.includes("github.event_name != 'schedule'"));
  }
  for (const job of [deep.jobs.assurance, deep.jobs.browser]) assert.equal(job.needs, "plan-mutation");
  assert.equal(sweep["timeout-minutes"], 360);
  assert.match(deep.concurrency.group, /sweep/);
  assert.match(deep.concurrency.group, /inputs\.mutation_shard/);
  const runStep = sweep.steps.find((step) => step.id === "mutation");
  assert.equal(runStep.env.QUALITY_MUTATION_JOBS, "1");
  assert.ok(runStep.run.includes('quality-mutation broad "${{ matrix.shard.spec }}"'));
  assert.ok(sweep.steps.some((step) => step.run?.includes("scripts/quality-summary.mjs")));
  assert.equal(deep.on.workflow_dispatch.inputs.mutation_only.default, false);
  assert.ok(deep.jobs.assurance.if.includes("!inputs.mutation_only"));
  assert.ok(deep.jobs.browser.if.includes("!inputs.mutation_only"));
  const ciMutation = ci.jobs["quality-analysis"].steps.find((step) => step.id === "mutation");
  assert.equal(ciMutation.env.QUALITY_MUTATION_JOBS, "1");
});

test("rotating mutation lanes run every day and leave runners for the other nightly tests", () => {
  assert.deepEqual(rotation.on.schedule, [{ cron: "27 0 * * *" }]);
  assert.equal(rotation.on.pull_request, undefined);
  assert.equal(rotation.on.workflow_dispatch.inputs.rotation.default, "current");
  // A shared group would let one weekly run cancel the other.
  assert.notEqual(
    rotation.concurrency.group.split("${{")[0],
    deep.concurrency.group.split("${{")[0],
  );
  const { plan } = rotation.jobs;
  const step = plan.steps.find(({ id }) => id === "rotation");
  assert.equal(step.run, "node scripts/quality-deep-plan.mjs rotation");
  assert.equal(step.env.MUTATION_ROTATION, "${{ inputs.rotation || 'current' }}");
  // The schedule has no inputs, so it MUST run its whole part of the week.
  assert.equal(rotation.on.workflow_dispatch.inputs.sample.default, "");
  assert.equal(step.env.MUTATION_SAMPLE, "${{ inputs.sample || '' }}");
  let runners = 0;
  for (const [name, output, command] of [
    ["mutation-wide", "wide_shards", 'quality-mutation wide "${{ matrix.shard.spec }}"'],
    ["mutation-webapp", "webapp_shards", 'quality-mutation-webapp "${{ matrix.shard.spec }}"'],
  ]) {
    const job = rotation.jobs[name];
    assert.equal(plan.outputs[output], `\${{ steps.rotation.outputs.${output} }}`);
    assert.equal(job.needs, "plan");
    // An empty matrix fails the run, and a week has fewer webapp shards than days.
    assert.equal(job.if, `needs.plan.outputs.${output} != '[]'`);
    assert.equal(job.strategy.matrix.shard, `\${{ fromJSON(needs.plan.outputs.${output}) }}`);
    assert.equal(job.strategy["fail-fast"], false);
    assert.ok(job.steps.find(({ id }) => id === "mutation").run.includes(command));
    runners += job.strategy["max-parallel"];
  }
  assert.ok(runners <= 12);
});

test("quality evidence in hidden scratch directories is uploaded", () => {
  for (const job of [
    ci.jobs["quality-fast"],
    ci.jobs["quality-analysis"],
    ci.jobs["quality-reference"],
    deep.jobs.assurance,
    rotation.jobs["mutation-wide"],
    rotation.jobs["mutation-webapp"],
  ]) {
    const upload = job.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
    assert.equal(upload.with["include-hidden-files"], true);
  }
});

test("architecture inspection generates locale imports before walking the complete graph", () => {
  const steps = ci.jobs["quality-fast"].steps;
  const compile = steps.findIndex(
    (s) => s.run === "npm --prefix packages/rom-weaver-webapp run i18n:compile",
  );
  const architecture = steps.findIndex((s) => s.id === "architecture");
  assert.ok(compile >= 0 && compile < architecture);
  assert.equal(steps[compile]["continue-on-error"], undefined);
});
