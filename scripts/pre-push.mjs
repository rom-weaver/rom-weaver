#!/usr/bin/env node

// Pre-push hook: the bundle checks of
// docs/development/reproduce-ci-locally.md#prevent-repeat-failures, selected by
// the same classifier CI uses, so a push runs them exactly when CI's webapp
// build would.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { changedPathsBetween, classifyChanges } from "./ci/classify-changes.mjs";
import { resolveNpmCli } from "./ci/npm-publish-package.mjs";

const WEBAPP = "packages/rom-weaver-webapp";

const PRODUCTION_WASM_STEP = { label: "production WASM", command: "mise", args: ["run", "build-wasm-prod"] };
// Same layout, without link-time optimization (LTO) or wasm-opt, and with a quality-1 Brotli sidecar. Enough for the bundle guards, not for size or speed.
const FAST_WASM_STEP = { label: "fast WASM", command: "mise", args: ["run", "build-wasm-fast"] };

const WEBAPP_STEPS = [
  { label: "production webapp build", command: "npm", args: ["--prefix", WEBAPP, "run", "build"], env: { ROM_WEAVER_CHANNEL: "prod" } },
  { label: "worker chunk guard", command: "npm", args: ["--prefix", WEBAPP, "run", "check:worker-chunk"] },
];

export const WEBAPP_BUNDLE_STEPS = [FAST_WASM_STEP, ...WEBAPP_STEPS];
export const PRODUCTION_BUNDLE_STEPS = [PRODUCTION_WASM_STEP, ...WEBAPP_STEPS];

// The bundle from the steps above MUST be the one E2E reuses; a rebuild would default to the dev channel.
export const A11Y_STEP = {
  label: "accessibility E2E",
  command: "npm",
  args: ["--prefix", WEBAPP, "run", "test:e2e:a11y"],
  env: { ROM_WEAVER_CHANNEL: "prod", ROM_WEAVER_E2E_USE_PREBUILT_DIST: "1" },
};

// git writes one "<local ref> <local sha> <remote ref> <remote sha>" line per
// pushed ref; an all-zero local sha deletes the remote ref.
export function pushedCommits(stdin) {
  const refs = stdin
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields.length === 4);
  return { refs: refs.length, commits: refs.map((fields) => fields[1]).filter((sha) => !/^0+$/.test(sha)) };
}

// changedPaths is undefined when no base resolves; every check then runs, the
// classifier's own fail-open default.
export function planPrePush({ pushed, head, changedPaths, e2e = false, productionWasm = false }) {
  if (pushed.refs === 0) return { steps: [], reason: "git reported no pushed refs" };
  if (pushed.commits.length === 0) return { steps: [], reason: "the push only deletes refs" };
  // The checks build the working tree, which only matches a pushed HEAD.
  if (!pushed.commits.includes(head)) return { steps: [], reason: "HEAD is not among the pushed commits" };
  // A push to a branch reaches CI as its pull request, whose event narrows webapp_browser.
  const selection = classifyChanges(changedPaths ?? [], changedPaths === undefined, "pull_request");
  if (!selection.webapp) return { steps: [], reason: "no webapp or published-doc change since the base" };
  const browser = selection.webapp_browser;
  const steps = productionWasm ? PRODUCTION_BUNDLE_STEPS : WEBAPP_BUNDLE_STEPS;
  return { steps: browser && e2e ? [...steps, A11Y_STEP] : steps, browser };
}

const git = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();

const tryGit = (args) => {
  try {
    return git(args);
  } catch {
    return undefined;
  }
};

// CI classifies a pull request against its base, so diff from the merge base
// with the remote's default branch rather than the remote branch's old tip.
function changedSinceBase(remote) {
  const base = [`refs/remotes/${remote}/HEAD`, `refs/remotes/${remote}/main`]
    .map((ref) => tryGit(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]))
    .find(Boolean);
  const mergeBase = base && tryGit(["merge-base", base, "HEAD"]);
  if (!mergeBase) return undefined;
  return changedPathsBetween(mergeBase, "HEAD");
}

const FILE_CHUNK_BYTES = 1 << 20;
const GIT_OUTPUT_LIMIT_BYTES = 1 << 29;

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// Reads in chunks because readFileSync refuses files over 2 GiB.
function hashFile(file) {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(FILE_CHUNK_BYTES);
  const fd = openSync(file, "r");
  try {
    for (let bytes = readSync(fd, buffer); bytes > 0; bytes = readSync(fd, buffer)) hash.update(buffer.subarray(0, bytes));
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

const untrackedDigest = (root, path) => (statSync(join(root, path), { throwIfNoEntry: false })?.isFile() ? hashFile(join(root, path)) : "");

// Identifies the state the steps build: the plan, HEAD's tree, uncommitted tracked changes, and
// untracked unignored files. Ignored files, installed dependencies, and toolchains are not part of it.
// Each input is a string or digest, so the JSON framing keeps neighbouring inputs from running together.
export function checkedStateKey({ steps, tree, trackedDiffDigest, untracked }) {
  return sha256(JSON.stringify([steps, tree, trackedDiffDigest, untracked]));
}

const gitBytes = (root, args) => execFileSync("git", args, { cwd: root, maxBuffer: GIT_OUTPUT_LIMIT_BYTES });

function readCheckedState(steps, root) {
  const paths = gitBytes(root, ["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0").filter(Boolean);
  return checkedStateKey({
    steps,
    tree: git(["rev-parse", "HEAD^{tree}"]),
    // The user's diff.external and textconv settings would change the bytes, so skip them.
    trackedDiffDigest: sha256(gitBytes(root, ["diff", "HEAD", "--binary", "--no-ext-diff", "--no-textconv"])),
    untracked: paths.map((path) => [path, untrackedDigest(root, path)]),
  });
}

// The key only enables a skip, so failing to compute it must not stop the push.
function tryReadCheckedState(steps, root, log) {
  try {
    return readCheckedState(steps, root);
  } catch (error) {
    log(`warning: could not fingerprint the checked state (${error.message}); running the checks`);
    return undefined;
  }
}

// One stamp per checkout, outside the repository, so a worktree's passing run never counts for another.
const stampFile = (root, env) =>
  join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "rom-weaver", "pre-push", `${createHash("sha256").update(resolve(root)).digest("hex")}.txt`);

function readStamp(file) {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return undefined;
  }
}

function recordPass(stamp, key, log) {
  try {
    mkdirSync(dirname(stamp), { recursive: true });
    writeFileSync(stamp, `${key}\n`);
  } catch (error) {
    log(`warning: could not record the passing run (${error.message}); the next push reruns the checks`);
  }
}

// A synchronous read of fd 0 fails with EAGAIN when the pipe git or lefthook
// hands over is non-blocking; the stream API waits for the data instead.
async function readStdin() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

function runStep(step, root, env, log) {
  log(`${step.label}: ${step.command} ${step.args.join(" ")}`);
  try {
    const npmCli = step.command === "npm" && process.platform === "win32" ? resolveNpmCli({ env }) : undefined;
    execFileSync(npmCli ? process.execPath : step.command, npmCli ? [npmCli, ...step.args] : step.args, { cwd: root, stdio: "inherit", env: { ...env, ...step.env } });
  } catch (error) {
    throw new Error(`${step.label} failed (${error.message.split("\n")[0]}); fix it, or push with --no-verify to skip these checks`);
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const remote = argv[0] || "origin";
  const head = git(["rev-parse", "HEAD"]);
  const plan = planPrePush({
    pushed: pushedCommits(await readStdin()),
    head,
    changedPaths: changedSinceBase(remote),
    e2e: env.ROM_WEAVER_PRE_PUSH_E2E === "1",
    productionWasm: env.ROM_WEAVER_PRE_PUSH_WASM === "prod",
  });
  // stderr: lefthook does not show a passing command's stdout when push runs without a terminal.
  const log = (message) => process.stderr.write(`[pre-push] ${message}\n`);
  if (plan.steps.length === 0) {
    log(`skipped bundle checks: ${plan.reason}`);
    return;
  }
  if (git(["status", "--porcelain", "--untracked-files=no"])) log("warning: uncommitted changes are part of the checked bundle");
  const root = git(["rev-parse", "--show-toplevel"]);
  const stamp = stampFile(root, env);
  const key = tryReadCheckedState(plan.steps, root, log);
  if (key && readStamp(stamp) === key) {
    log("skipped bundle checks: this exact tree already passed them");
    return;
  }
  for (const step of plan.steps) runStep(step, root, env, log);
  if (key) recordPass(stamp, key, log);
  if (plan.browser && env.ROM_WEAVER_PRE_PUSH_E2E !== "1")
    log("UI change: run the affected browser tests from docs/development/reproduce-ci-locally.md#prevent-repeat-failures, or push with ROM_WEAVER_PRE_PUSH_E2E=1 to add the accessibility E2E on this bundle");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`[pre-push] ${error.message}\n`);
    process.exitCode = 1;
  });
}
