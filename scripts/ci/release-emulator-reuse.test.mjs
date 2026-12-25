import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { makeTempDir } from "../test-temp-dirs.mjs";
import { isReleasePullRequest, RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";
import { RUNTIME_MANIFEST, runtimeFiles } from "./published-runtime-manifest.mjs";
import { main, planRuntimeReuse, runtimeArtifactName } from "./resolve-emulator-runtime-run.mjs";

const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const workflow = (name) => load(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8"));
const runtimeWorkflow = workflow("emulator-runtime.yml");
const ciJobs = workflow("ci.yml").jobs;
const attest = ciJobs["emulator-runtime-attest"];
const releaseJobs = workflow("release.yml").jobs;
const reuseJob = releaseJobs["emulator-runtime-reuse"];
const selectStep = load(readFileSync(new URL("../../.github/actions/select-emulator-runtimes/action.yml", import.meta.url), "utf8")).runs.steps[0];
const PLATFORMS = JSON.parse(readFileSync(new URL("../emulator-runtime/sources.json", import.meta.url), "utf8")).platforms;
const REPOSITORY = "rom-weaver/rom-weaver";
const RELEASE = `${RELEASE_PR_BRANCH_PREFIX}cli`;
const TREE = "a".repeat(40);
const SOURCE = "b".repeat(40);
const HEAD = "c".repeat(40);
const PR = "1999";
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

// GitHub expressions are JavaScript here once hyphenated names are quoted.
const evaluate = (expression, { github = {}, needs = {}, inputs = {} }) =>
  runInNewContext(
    expression.replace(/^\$\{\{|\}\}$/gu, "").replace(/needs\.([\w-]+)/gu, 'needs["$1"]').replace(/(outputs|inputs)\.([\w-]+)/gu, '$1["$2"]'),
    { github, needs, inputs, cancelled: () => false, startsWith: (value, prefix) => value.startsWith(prefix) },
  );

const pullRequestContext = ({ headRef = RELEASE, headRepository = REPOSITORY, baseRef = "main", event = "pull_request" } = {}) => ({
  event_name: event,
  head_ref: headRef,
  base_ref: event === "pull_request" ? baseRef : "",
  repository: REPOSITORY,
  event: event === "pull_request" ? { pull_request: { head: { repo: { full_name: headRepository } } } } : {},
});
const releaseCases = [
  [{}, true, "this repository's release pull request into main"],
  [{ headRepository: "someone/rom-weaver" }, false, "a fork that copies the branch name"],
  [{ baseRef: "evil-base" }, false, "a release head opened into another base"],
  [{ headRef: "feature/perf" }, false, "an ordinary pull request"],
  ...["push", "schedule", "workflow_dispatch"].map((event) => [{ event }, false, event]),
];

test("only this repository's release pull request into main uploads runtimes and gets them signed", () => {
  const releasePr = ciJobs["emulator-runtime"].with["release-pr"];
  for (const [context, expected, label] of releaseCases) {
    const github = pullRequestContext(context);
    const changes = { outputs: { release_pr: String(isReleasePullRequest(github.event_name, github.head_ref)) } };
    assert.equal(evaluate(releasePr, { github, needs: { changes } }), expected, label);
    assert.equal(evaluate(attest.if, { github, needs: { changes, "emulator-runtime": { result: "success" } } }), expected, label);
  }
  const github = pullRequestContext();
  const changes = { outputs: { release_pr: "true" } };
  assert.equal(evaluate(attest.if, { github, needs: { changes, "emulator-runtime": { result: "failure" } } }), false, "a failed build is not signed");

  const upload = runtimeWorkflow.jobs.build.steps.find((step) => step.id === "runtime-upload");
  const uploads = (event, action, releasePrInput) => evaluate(upload.if, { github: { event_name: event, event: { action } }, needs: { key: { outputs: { cached: "false" } } }, inputs: { "release-pr": releasePrInput } });
  assert.equal(uploads("pull_request", "synchronize", true), true, "the release pull request uploads");
  assert.equal(uploads("pull_request", "synchronize", false), false, "another pull request does not");
  assert.equal(uploads("pull_request", "closed", false), true, "the release fan-out does");
  assert.equal(uploads("push", undefined, false), true, "main does");
});

test("only an ordinary pull request leaves out the Intel Mac leg", () => {
  const skip = ciJobs["emulator-runtime"].with["skip-intel-mac"];
  const skips = (event, fullNative) => evaluate(skip, { github: pullRequestContext({ event }), needs: { changes: { outputs: { full_native: fullNative } } } });
  assert.equal(skips("pull_request", "false"), true);
  assert.equal(skips("pull_request", "true"), false, "the release pull request builds every platform");
  assert.equal(skips("push", "false"), false, "main publishes every platform");
  assert.equal(skips("schedule", "true"), false);
  assert.equal(runtimeWorkflow.on.workflow_call.inputs["skip-intel-mac"].default, false, "a release builds every platform");

  const plan = runtimeWorkflow.jobs.key.steps.find((step) => step.id === "plan");
  const planned = (env) => {
    const output = join(makeTempDir("runtime-legs-"), "output");
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-e", "-c", plan.run], { encoding: "utf8", env: { ...process.env, CACHED: "false", GITHUB_OUTPUT: output, LEGS: plan.env.LEGS, SKIP_INTEL_MAC: "false", SKIP_MACOS: "true", ...env } });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(output, "utf8").replace("matrix=", "")).include.map((leg) => leg.platform).toSorted();
  };
  assert.deepEqual(planned({}), PLATFORMS.toSorted());
  assert.deepEqual(planned({ SKIP_INTEL_MAC: "true" }), ["darwin-arm64", "linux-x64-gnu", "win32-x64"]);
  assert.deepEqual(planned({ CACHED: "true", SKIP_INTEL_MAC: "true" }), ["linux-x64-gnu", "win32-x64"]);
  assert.deepEqual(planned({ CACHED: "true", SKIP_MACOS: "false" }), PLATFORMS.toSorted());
});

test("the release pull request reuses the published runtime on every platform; the nightly builds it", () => {
  const { reuse, ...inputs } = ciJobs["emulator-runtime"].with;
  const evaluateWith = (expression, event, outputs, context = {}) => evaluate(expression, { github: pullRequestContext({ event, ...context }), needs: { changes: { outputs } } });
  const releasePr = { full_native: "true", release_pr: "true" };
  assert.equal(evaluateWith(reuse, "pull_request", releasePr), true);
  assert.equal(evaluateWith(inputs["skip-macos-when-reused"], "pull_request", releasePr), false);
  for (const event of ["pull_request", "push"])
    assert.equal(evaluateWith(inputs["skip-macos-when-reused"], event, { full_native: "false", release_pr: "false" }), true, `${event} leaves the darwin legs to the nightly`);
  assert.equal(evaluateWith(inputs["skip-macos-when-reused"], "schedule", { full_native: "true", release_pr: "false" }), false);
  assert.equal(evaluateWith(reuse, "pull_request", releasePr, { headRepository: "someone/rom-weaver" }), false, "a fork that copies the branch name builds");
  assert.equal(evaluateWith(reuse, "schedule", { full_native: "true", release_pr: "false" }), false, "the nightly builds from source");
  assert.equal(evaluateWith(reuse, "push", { full_native: "false", release_pr: "false" }), true);

  const step = (match) => runtimeWorkflow.jobs.build.steps.find(match);
  const context = (releasePrInput) => ({
    github: { event_name: "pull_request", event: { action: "synchronize" } },
    needs: { key: { outputs: { cached: "true" } } },
    inputs: { "release-pr": releasePrInput },
  });
  const upload = step(({ id }) => id === "runtime-upload").if;
  assert.equal(evaluate(upload, context(true)), true, "a reused runtime is uploaded for the release");
  assert.equal(evaluate(upload, context(false)), false);
  assert.equal(evaluate(step(({ name }) => name === "Record the runtime's source commit").if, context(true)), true);
});

test("the release pull request reuses only a complete published runtime that verifies as main's build", () => {
  const step = runtimeWorkflow.jobs.key.steps.find(({ id }) => id === "lookup");
  assert.equal(step.env.RELEASE_PR, "${{ inputs.release-pr }}");
  assert.equal(step.env.KEY, "${{ steps.key.outputs.key }}");
  assert.equal(runtimeWorkflow.jobs.key.permissions.attestations, "read");
  for (const caller of [ciJobs["emulator-runtime"], releaseJobs["emulator-runtime"]])
    assert.equal(caller.permissions.attestations, "read", "a called workflow gets no more than its caller");
  const complete = runtimeFiles(PLATFORMS);
  const cached = ({ verifies = true, names = complete, releasePr = "true", reuse = "true" }) => {
    const directory = makeTempDir("emulator-lookup-");
    mkdirSync(join(directory, "scripts", "emulator-runtime"), { recursive: true });
    mkdirSync(join(directory, "scripts", "ci"));
    writeFileSync(join(directory, "scripts", "emulator-runtime", "sources.json"), JSON.stringify({ platforms: PLATFORMS }));
    writeFileSync(join(directory, "scripts", "ci", "published-runtime-manifest.mjs"), `process.exitCode = ${verifies} && process.argv.slice(2).join(" ") === "verify --key test --tag emulator-runtime-ci-test" ? 0 : 1;\n`);
    writeFileSync(join(directory, "names"), `${names.join("\n")}\n`);
    writeFileSync(join(directory, "gh"), '#!/bin/sh\ncat "$ASSET_NAMES"\n');
    chmodSync(join(directory, "gh"), 0o755);
    const output = join(directory, "output");
    writeFileSync(output, "");
    const env = {
      ...cleanEnv(),
      PATH: `${directory}:${process.env.PATH}`,
      ASSET_NAMES: join(directory, "names"),
      GITHUB_OUTPUT: output,
      GITHUB_REPOSITORY: REPOSITORY,
      KEY: "test",
      REUSE: reuse,
      TAG: "emulator-runtime-ci-test",
      RELEASE_PR: releasePr,
    };
    if (releasePr === null) delete env.RELEASE_PR;
    const result = spawnSync("bash", ["-e", "-c", step.run], { cwd: directory, encoding: "utf8", env });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8").trim();
  };
  assert.equal(cached({}), "cached=true");
  assert.equal(cached({ verifies: false }), "cached=false", "a runtime main did not sign is never shipped");
  assert.equal(cached({ verifies: false, releasePr: null }), "cached=false", "a lost input checks rather than skips");
  assert.equal(cached({ verifies: false, releasePr: "false" }), "cached=true", "other runs only test it");
  assert.equal(cached({ names: complete.slice(1) }), "cached=false");
  assert.equal(cached({ reuse: "false" }), "cached=false");
});

test("main signs the manifest before it publishes the runtimes", () => {
  const { steps, if: condition, permissions } = ciJobs["emulator-runtime-publish"];
  const index = (match) => steps.findIndex(match);
  const write = index(({ run }) => run?.includes("published-runtime-manifest.mjs write"));
  const sign = index(({ uses }) => uses === "./.github/actions/attest-retry");
  const publish = index(({ name }) => name === "Create runtime release");
  assert.ok(write >= 0 && write < sign && sign < publish);
  assert.equal(steps[write].run, 'node scripts/ci/published-runtime-manifest.mjs write --key "$KEY" --source "$GITHUB_SHA" --directory target/emulator-artifacts');
  assert.equal(steps[write].env.KEY, "${{ needs.emulator-runtime.outputs.key }}");
  assert.equal(runtimeWorkflow.jobs.build.steps.find(({ id }) => id === "runtime-id").if, "steps.runtime-upload.outputs.artifact-id != ''");
  assert.equal(steps[sign].with["subject-path"], `target/emulator-artifacts/${RUNTIME_MANIFEST}`);
  assert.match(condition, /github\.ref == 'refs\/heads\/main'/u);
  assert.equal(permissions["id-token"], "write");
});

test("every job that signs or ships runtimes selects them by upload id", () => {
  for (const job of [attest, ciJobs["emulator-runtime-publish"], releaseJobs["publish-emulator-runtime"]]) {
    const select = job.steps.find(({ id }) => id === "runtimes");
    assert.equal(select.uses, "./.github/actions/select-emulator-runtimes");
    assert.equal(select.with.artifacts, "${{ toJSON(needs.emulator-runtime.outputs) }}");
    for (const { with: inputs } of job.steps.filter(({ uses }) => uses?.startsWith("actions/download-artifact@"))) {
      assert.equal(inputs.pattern, undefined);
      assert.match(inputs["artifact-ids"], /^\$\{\{ (steps\.runtimes\.outputs\.ids|needs\.emulator-runtime-reuse\.outputs\.artifact-ids) \}\}$/u);
    }
  }
});

test("the attest job holds the only signing token and runs no repository code", () => {
  assert.deepEqual(runtimeWorkflow.jobs.build.permissions, { contents: "read" }, "build scripts run in the legs");
  assert.ok(!JSON.stringify(runtimeWorkflow.jobs.build.steps).includes("attest"), "the legs attest nothing");
  assert.deepEqual(attest.permissions, { contents: "read", attestations: "write", "artifact-metadata": "write", "id-token": "write" });
  assert.equal(attest["continue-on-error"], true, "an attestation outage must not fail CI");
  const scripts = attest.steps.filter((step) => step.run);
  assert.deepEqual(scripts, []);
  assert.doesNotMatch(selectStep.run, /node|npm|cargo|scripts\/ci/u);
  const download = attest.steps.find((step) => step.uses?.startsWith("actions/download-artifact@"));
  assert.equal(download.with.pattern, undefined, "never by name: any job in the run can replace or add an artifact by name");
  assert.equal(download.with["artifact-ids"], "${{ steps.runtimes.outputs.ids }}");
  const sign = attest.steps.find((step) => step.uses === "./.github/actions/attest-retry");
  assert.equal(sign.with["subject-path"], `${download.with.path}/**/*.tar.gz`);
});

test("each leg reports its upload id under its own output, for every platform in sources.json", () => {
  assert.deepEqual(
    runtimeWorkflow.jobs.build.outputs,
    Object.fromEntries(PLATFORMS.map((platform) => [`artifact-${platform}`, `\${{ steps.runtime-id.outputs.artifact-${platform} }}`])),
  );
  const exposed = runtimeWorkflow.on.workflow_call.outputs;
  for (const platform of PLATFORMS) assert.equal(exposed[`artifact-${platform}`].value, `\${{ jobs.build.outputs.artifact-${platform} }}`);
  assert.equal(runtimeWorkflow.jobs.build.strategy.matrix, "${{ fromJSON(needs.key.outputs.matrix) }}");
  const legs = JSON.parse(runtimeWorkflow.jobs.key.steps.find((step) => step.id === "plan").env.LEGS);
  assert.deepEqual(legs.map((leg) => leg.platform).toSorted(), PLATFORMS.toSorted());
});

// Runs the attest job's real selection step against a sources.json listing `platforms`.
function selectRuntimes(platforms, artifacts) {
  const directory = makeTempDir("rom-weaver-runtime-select-");
  mkdirSync(join(directory, "scripts", "emulator-runtime"), { recursive: true });
  writeFileSync(join(directory, "scripts", "emulator-runtime", "sources.json"), JSON.stringify({ platforms }));
  const output = join(directory, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-c", selectStep.run], { cwd: directory, encoding: "utf8", env: { ...cleanEnv(), GITHUB_OUTPUT: output, ARTIFACTS: JSON.stringify(artifacts) } });
  return { status: result.status, output: readFileSync(output, "utf8").trim() };
}

test("the attest job signs exactly the uploads every leg reported, or nothing", () => {
  assert.deepEqual(selectRuntimes(["linux-x64-gnu", "win32-x64"], { key: "k", cached: "false", "artifact-linux-x64-gnu": "11", "artifact-win32-x64": "22" }), { status: 0, output: "ids=11,22" });
  assert.notEqual(selectRuntimes([], { "artifact-linux-x64-gnu": "11" }).status, 0, "empty ids would download every artifact in the run");
  for (const artifacts of [{ "artifact-linux-x64-gnu": "11" }, { "artifact-linux-x64-gnu": "11", "artifact-win32-x64": "" }, { "artifact-linux-x64-gnu": "11", "artifact-win32-x64": "1,2" }])
    assert.notEqual(selectRuntimes(["linux-x64-gnu", "win32-x64"], artifacts).status, 0, JSON.stringify(artifacts));
});

const releasePull = { merged: true, head: { sha: HEAD, ref: RELEASE, repo: { full_name: REPOSITORY } }, base: { ref: "main", repo: { full_name: REPOSITORY } } };
const ciRun = { id: 700, head_sha: HEAD, event: "pull_request", conclusion: "success", path: ".github/workflows/ci.yml", head_repository: { full_name: REPOSITORY }, head_branch: RELEASE, created_at: "2026-12-11T02:30:20Z", html_url: "https://example.test/runs/700" };
const fakeGh = (artifacts) => (args) => {
  if (args[1] === `repos/${REPOSITORY}/pulls/${PR}`) return JSON.stringify(releasePull);
  if (args[1].startsWith(`repos/${REPOSITORY}/actions/runs?`)) return JSON.stringify({ workflow_runs: [ciRun] });
  if (args[1] === `repos/${REPOSITORY}/actions/runs/700/artifacts?per_page=100`) return JSON.stringify({ artifacts });
  throw new Error(`unexpected: ${args.join(" ")}`);
};
const runtimeArtifacts = (platforms) => platforms.map((platform, index) => ({ id: 50 + index, name: runtimeArtifactName(platform), expired: false }));

test("the lookup names the run and one upload per platform, in sources.json order, or nothing", () => {
  const platforms = ["linux-x64-gnu", "darwin-x64"];
  const plan = (artifacts, overrides = {}) => planRuntimeReuse({ repository: REPOSITORY, sha: HEAD, pullRequest: PR, platforms, runGh: fakeGh(artifacts), ...overrides });
  const artifacts = [{ id: 9, name: "release-cli-linux-x64-gnu", expired: false }, ...runtimeArtifacts(platforms).toReversed()];
  assert.deepEqual([plan(artifacts).runId, plan(artifacts).artifactIds], ["700", "50,51"]);
  for (const [label, missing] of [
    ["one platform's upload is missing", runtimeArtifacts(platforms).slice(0, 1)],
    ["one platform's upload expired", runtimeArtifacts(platforms).map((artifact, index) => ({ ...artifact, expired: index === 1 }))],
  ]) {
    const result = plan(missing);
    assert.deepEqual([result.runId, result.artifactIds], ["", ""], label);
    assert.match(result.reason, /darwin-x64/u, label);
  }
  assert.deepEqual([plan(artifacts, { pullRequest: "" }).artifactIds, plan(artifacts, { sha: "" }).artifactIds], ["", ""]);
});

test("a failing lookup prints empty outputs and a warning instead of failing the release", () => {
  const directory = makeTempDir("rom-weaver-runtime-lookup-");
  const output = join(directory, "output");
  writeFileSync(output, "");
  const written = [];
  const write = process.stdout.write;
  process.stdout.write = (chunk) => written.push(String(chunk));
  try {
    main({ GITHUB_REPOSITORY: REPOSITORY, ARTIFACT_SHA: HEAD, ARTIFACT_PR: PR, GITHUB_OUTPUT: output }, () => {
      throw new Error("HTTP 403");
    }, PLATFORMS);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(readFileSync(output, "utf8"), "run-id=\nartifact-ids=\n");
  assert.match(written.join(""), /::warning title=Emulator runtime reuse lookup failed::HTTP 403/u);
});

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// Runs the release's real verify step on uploads for `platforms`, with `gh` and `git` stubbed and
// their calls logged, so the exact attestation policy is checked.
function runVerifyStep({ platforms = ["linux-x64-gnu", "win32-x64"], tree = TREE, apiTree = TREE, attestExit = 0, pr = PR, change = () => {} } = {}) {
  const root = makeTempDir("rom-weaver-runtime-verify-");
  mkdirSync(join(root, "scripts", "emulator-runtime"), { recursive: true });
  writeFileSync(join(root, "scripts", "emulator-runtime", "sources.json"), JSON.stringify({ platforms }));
  cpSync(fileURLToPath(new URL(".", import.meta.url)), join(root, "scripts", "ci"), { recursive: true });
  for (const platform of platforms) {
    const dir = join(root, "target", "emulator-reuse", runtimeArtifactName(platform));
    mkdirSync(dir, { recursive: true });
    const runtime = `rom-weaver-emulator-${platform}.tar.gz`;
    writeFileSync(join(dir, runtime), `runtime ${platform}`);
    writeFileSync(join(dir, `${runtime}.sha256`), `${sha256(`runtime ${platform}`)}  ${runtime}\n`);
    writeFileSync(join(dir, `rom-weaver-emulator-sources-${platform}.tar.gz`), `sources ${platform}`);
    writeFileSync(join(dir, "build.json"), `${JSON.stringify({ sourceSha: SOURCE })}\n`);
  }
  change(join(root, "target", "emulator-reuse"));
  const log = join(root, "calls.log");
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf 'gh %s\\n' "$*" >> ${JSON.stringify(log)}\ncase "$1" in api) echo ${apiTree} ;; attestation) exit ${attestExit} ;; esac\n`);
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$1" in rev-parse) echo ${tree} ;; esac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  chmodSync(join(bin, "git"), 0o755);
  const output = join(root, "output");
  const summary = join(root, "summary");
  for (const file of [output, summary, log]) writeFileSync(file, "");
  const script = reuseJob.steps.find((step) => step.id === "verify").run;
  const result = spawnSync("bash", ["-c", script], {
    cwd: root,
    encoding: "utf8",
    env: { ...cleanEnv(), PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, GITHUB_REPOSITORY: REPOSITORY, GITHUB_SERVER_URL: "https://github.com", ARTIFACT_PR: pr, RUN_ID: "700", ARTIFACT_IDS: "50,51" },
  });
  return { status: result.status, output: readFileSync(output, "utf8").trim(), calls: readFileSync(log, "utf8").trim().split("\n"), log: result.stdout + result.stderr };
}

test("the release reuses runtimes pinned to the release pull request and its tree", () => {
  const result = runVerifyStep();
  assert.equal(result.status, 0, result.log);
  assert.equal(result.output, "run-id=700\nartifact-ids=50,51", result.log);
  const attestations = result.calls.filter((call) => call.startsWith("gh attestation verify"));
  assert.deepEqual(
    attestations.map((call) => call.split(" ")[3].split("/").at(-1)),
    ["rom-weaver-emulator-linux-x64-gnu.tar.gz", "rom-weaver-emulator-sources-linux-x64-gnu.tar.gz", "rom-weaver-emulator-win32-x64.tar.gz", "rom-weaver-emulator-sources-win32-x64.tar.gz"],
  );
  for (const call of attestations)
    assert.equal(
      call.split(" ").slice(4).join(" "),
      `--repo ${REPOSITORY} --cert-identity https://github.com/${REPOSITORY}/.github/workflows/ci.yml@refs/pull/${PR}/merge ` +
        `--source-ref refs/pull/${PR}/merge --source-digest ${SOURCE} --deny-self-hosted-runners --limit 1000 ` +
        `--cert-oidc-issuer https://token.actions.githubusercontent.com --signer-digest ${SOURCE}`,
    );
  assert.ok(result.calls.includes(`gh api repos/${REPOSITORY}/git/commits/${SOURCE} --jq .tree.sha`), result.calls.join("\n"));
});

test("the release builds the runtimes from source when any check fails", () => {
  const edit = (platform, file, content) => (dir) => writeFileSync(join(dir, runtimeArtifactName(platform), file), content);
  for (const [label, options] of [
    ["the release checkout has another tree", { tree: "d".repeat(40) }],
    ["the recorded commit has another tree", { apiTree: "d".repeat(40) }],
    ["a failed attestation", { attestExit: 1 }],
    ["no release pull request number", { pr: "" }],
    ["a malformed pull request number", { pr: "1/merge --cert-identity x" }],
    ["an extra archive in one upload", { change: edit("win32-x64", "extra.tar.gz", "x") }],
    ["a runtime that does not match its checksum", { change: edit("win32-x64", "rom-weaver-emulator-win32-x64.tar.gz", "tampered") }],
    ["a build.json with no commit", { change: edit("linux-x64-gnu", "build.json", '{"sourceSha":"main"}') }],
    ["a platform with no upload", { platforms: ["linux-x64-gnu", "win32-x64"], change: (dir) => spawnSync("rm", ["-r", join(dir, runtimeArtifactName("win32-x64"))]) }],
  ]) {
    const result = runVerifyStep(options);
    assert.equal(result.status, 0, `${label}: ${result.log}`);
    assert.equal(result.output, "", label);
    assert.match(result.log, /building from source/u, label);
  }
});

const releaseNeeds = (artifactIds, built) => ({
  release: { result: "success", outputs: { release_created: "true" } },
  "emulator-runtime-reuse": { outputs: { "artifact-ids": artifactIds } },
  "emulator-runtime": { result: built },
});

test("the release builds from source exactly when nothing verified, and publishes either way", () => {
  const build = releaseJobs["emulator-runtime"];
  const publish = releaseJobs["publish-emulator-runtime"];
  assert.equal(evaluate(build.if, { needs: releaseNeeds("50,51", "skipped") }), false, "verified runtimes are not rebuilt");
  assert.equal(evaluate(build.if, { needs: releaseNeeds("", "skipped") }), true, "anything else is built from source");
  assert.equal(evaluate(publish.if, { needs: releaseNeeds("50,51", "skipped") }), true);
  assert.equal(evaluate(publish.if, { needs: releaseNeeds("", "success") }), true);
  assert.equal(evaluate(publish.if, { needs: releaseNeeds("", "failure") }), false);
  assert.deepEqual(reuseJob.outputs, { "run-id": "${{ steps.verify.outputs.run-id }}", "artifact-ids": "${{ steps.verify.outputs.artifact-ids }}" }, "only the verify step can enable reuse");
});

test("the release publishes the reused runtimes by the ids that verified", () => {
  const downloads = releaseJobs["publish-emulator-runtime"].steps.filter((step) => String(step.uses).startsWith("actions/download-artifact@"));
  const [reused] = downloads.filter((step) => step.with["run-id"]);
  assert.equal(reused.with["artifact-ids"], "${{ needs.emulator-runtime-reuse.outputs.artifact-ids }}");
  assert.equal(reused.with["run-id"], "${{ needs.emulator-runtime-reuse.outputs.run-id }}");
  const taken = downloads.filter((step) => evaluate(step.if, { needs: releaseNeeds("50,51", "skipped") }));
  assert.deepEqual(taken, [reused], "a verified reuse downloads only those ids");
});
