import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const ci = load(readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"));
const gate = ci.jobs.gate;
const expression = (value) =>
  String(value)
    .replace(/^\$\{\{\s*/u, "")
    .replace(/\s*\}\}$/u, "");

// Publishers and deploys are deliberately non-gating, `wasm-attest` and the release attest jobs
// only sign what the release reuses (an unsigned one is rebuilt from source), `quality-analysis` is
// advisory, and `nightly-alert` reports on the gate
// rather than feeding it. `save-webapp-bundle` saves what the gate passed.
// `wait-webapp-bundle` runs only for tags, which have no gate.
const NON_GATING = new Set([
  "gate",
  "cli-release-attest",
  "deploy",
  "docker-nightly",
  "docker-prebuilt-nightly",
  "emulator-runtime-attest",
  "emulator-runtime-publish",
  "nightly-alert",
  "quality-analysis",
  "save-webapp-bundle",
  "wait-webapp-bundle",
  "wasm-attest",
]);

// Every `name=${{ needs.<job>... }}` pair a gate step asserts, with the
// expression it passes as that group's selection flag.
const assertedGroups = () =>
  gate.steps
    .filter((step) => step.run?.startsWith("node scripts/ci/assert-jobs.mjs"))
    .map((step) => {
      // Arguments are single-quoted and space-separated; a flag expression may
      // itself contain quoted literals, never a quote-space-quote.
      const args = step.run
        .trim()
        .replace(/^[^']*'/u, "")
        .replace(/'$/u, "")
        .split("' '");
      return {
        name: step.name,
        selected: args[1],
        jobs: args.slice(2).map((pair) => pair.match(/\$\{\{ needs\.([\w-]+)\./u)[1]),
      };
    });

// The release starts when its pull request merges and reuses only a completed CI run, so the gate
// also waits for the jobs that sign what it reuses. Checking them would let a signing outage block
// merges.
const WAITED_FOR = new Set(["cli-release-attest", "emulator-runtime-attest", "wasm-attest"]);

// Checked by a gate step that reads the run's jobs, not through `needs`. In `needs`, a leg that
// never gets a macOS runner would hold the gate until GitHub cancels it.
const POLLED = new Set(["webapp-webkit-e2e"]);

test("the gate waits for every gating job and checks each one", () => {
  const gating = Object.keys(ci.jobs).filter((name) => !NON_GATING.has(name) && !POLLED.has(name));
  assert.deepEqual([...gate.needs].sort(), [...gating, ...WAITED_FOR].sort());
  const checked = new Set(
    gate.steps.flatMap((step) =>
      [
        ...JSON.stringify(step).matchAll(/needs\.([\w-]+)\.(?:result|outputs\.(?:bundle|size))/gu),
      ].map(([, job]) => job),
    ),
  );
  for (const job of gate.needs) assert.equal(checked.has(job), !WAITED_FOR.has(job), `${job} is checked by the gate: ${checked.has(job)}`);
});

test("each asserted group shares its selection flags with the jobs' own conditions", () => {
  const groups = assertedGroups();
  assert.ok(groups.length >= 7, "expected one assert-jobs step per selection flag");
  for (const { name, selected, jobs } of groups) {
    const flags = [...selected.matchAll(/needs\.[\w-]+\.outputs\.\w+/gu)].map(([flag]) => flag);
    for (const job of jobs) {
      if (job === "changes") continue;
      const condition = expression(ci.jobs[job].if ?? "");
      for (const flag of flags)
        assert.ok(condition.includes(flag), `${name}: ${job} must be selected by ${flag}`);
    }
  }
  const browser = groups.find(({ jobs }) => jobs.includes("webapp-browser"));
  assert.equal(browser.selected, "${{ needs.changes.outputs.webapp_browser }}");
  assert.deepEqual(browser.jobs, ["webapp-browser"]);
  const lint = groups.find(({ jobs }) => jobs.includes("rust-lint"));
  assert.equal(lint.selected, "${{ needs.changes.outputs.rust_lint }}");
  assert.deepEqual(lint.jobs, ["rust-lint"]);
});

test("every gate step reports on its own, but never on a cancelled run", () => {
  assert.match(expression(gate.if), /^!cancelled\(\)/u);
  for (const step of gate.steps.slice(1))
    assert.match(expression(step.if ?? ""), /^!cancelled\(\)/u, step.name);
});

test("labels never start a run that could hide the required gate", () => {
  // Branch protection reads the newest CI run on a commit, so a label run
  // would replace the real run's `CI gate`, skipped or not.
  for (const type of ["labeled", "unlabeled"])
    assert.ok(!ci.on.pull_request.types.includes(type), type);
  assert.equal(gate.name, "CI gate");
  assert.equal(ci.jobs.changes.if, undefined);
  assert.doesNotMatch(
    readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"),
    /labels\.\*\.name/u,
  );
});

test("pull requests skip Lighthouse only through the shared classifier flag", () => {
  const job = ci.jobs["webapp-lighthouse"];
  assert.equal(
    expression(job.if),
    "github.ref_type != 'tag' && needs.changes.outputs.webapp == 'true' && needs.changes.outputs.lighthouse == 'true'",
  );
  const verify = ci.jobs.gate.steps.find((step) => step.name === "Verify Lighthouse job");
  assert.match(
    expression(verify.run),
    /needs\.changes\.outputs\.webapp == 'true' && needs\.changes\.outputs\.lighthouse == 'true'.*webapp-lighthouse=\$\{\{ needs\.webapp-lighthouse\.result \}\}/u,
  );
  assert.equal(ci.jobs.changes.outputs.lighthouse, "${{ steps.classify.outputs.lighthouse }}");
  assert.equal(
    expression(ci.jobs["webapp-wasm-browser"].if),
    "github.ref_type != 'tag' && needs.changes.outputs.webapp == 'true' && needs.changes.outputs.wasm_runtime == 'true'",
  );
});

test("the gate checks the Lighthouse audit and the WASM browser suite separately", () => {
  // The job's result alone would accept a run that skipped the suite's step.
  for (const [name, output, step, flag, gateStep] of [
    ["webapp-lighthouse", "lighthouse", "performance", "lighthouse", "Verify Lighthouse job"],
    ["webapp-wasm-browser", "wasm-browser", "wasm-browser", "wasm_runtime", "Verify WASM runtime jobs"],
  ]) {
    const job = ci.jobs[name];
    assert.equal(job.outputs[output], `\${{ steps.${step}.outcome }}`);
    assert.ok(job.steps.find(({ id }) => id === step).if.includes(`needs.changes.outputs.${flag} == 'true'`));
    const verify = gate.steps.find(({ name }) => name === gateStep);
    assert.ok(verify.run.includes(`needs.${name}.outputs.${output} || needs.${name}.result`));
  }
});

// `run-webapp-e2e.test.mjs` proves each matrix's shards partition one run; a leg that
// ignored its shard would run the whole suite, so the step has to pass the matrix value on.
test("each Chromium E2E leg runs its own shard", () => {
  assert.match(ci.jobs["webapp-e2e"].steps.at(-1).run, /test:e2e:webapp -- --\$\{\{ matrix\.shard \}\}$/u);
});

test("each WebKit E2E leg runs its own shard", () => {
  assert.match(
    ci.jobs["webapp-webkit-e2e"].steps.at(-1).run,
    /test:e2e:webapp:webkit -- --\$\{\{ matrix\.shard \}\}$/u,
  );
});

test("the gate checks every WebKit leg by name, and only an ordinary pull request may miss a runner", () => {
  const job = ci.jobs["webapp-webkit-e2e"];
  assert.ok(!gate.needs.includes("webapp-webkit-e2e"));
  assert.ok(job.if.includes("needs.changes.outputs.webkit_e2e == 'true'"));
  const legs = job.strategy.matrix.shard.map((shard) => job.name.replace("${{ matrix.shard }}", shard));
  assert.ok(legs.length > 0);
  const verify = gate.steps.find(({ name }) => name === "Verify WebKit E2E job");
  assert.equal(
    verify.run.trim(),
    [
      "node scripts/ci/assert-webkit-jobs.mjs",
      "'${{ needs.changes.result }}'",
      "'${{ needs.changes.outputs.webkit_e2e }}'",
      "'${{ needs.changes.outputs.full_matrix }}'",
      ...legs.map((leg) => `'${leg}'`),
    ].join(" "),
  );
  assert.equal(gate.steps.at(-1), verify, "its wait never delays another group's error");
  assert.deepEqual(gate.permissions, { contents: "read", actions: "read" });
  // A leg may queue, then run for the job's whole timeout.
  assert.ok(gate["timeout-minutes"] > job["timeout-minutes"]);
});
