#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { DOC_SOURCES } from "../../packages/rom-weaver-webapp/src/webapp/docs-routing.mjs";
import { isWasmCompilerInput } from "../wasm/wasm-compiler-inputs.mjs";
import { isReleasePullRequest } from "./release-pr.mjs";

// Published documentation MUST select the webapp build.
// The route table distinguishes published pages from unpublished maintainer notes in the same folder.
const PUBLISHED_DOCS = new Set(DOC_SOURCES.map((source) => `docs/${source.file}`));

// These files decide which parts of CI run or set up its shared toolchains. A
// missed dependency here can skip or break any consumer, so their changes MUST
// keep the full matrix.
const FULL_CI_PLUMBING = new Set([
  "scripts/ci/classify-changes.mjs",
  "scripts/ci/classify-workflow.mjs",
  "scripts/ci/install-system-dependencies.mjs",
  "scripts/ci/mise-disable-tools.mjs",
  "scripts/ci/release-pr.mjs",
  "scripts/ci/select-mise-tools.mjs",
]);

// These deployment, cleanup, release-time, and scheduled-only helpers have
// repo-lint coverage and do not affect an application build. An ordinary pull
// request runs them only in non-gating deploy jobs, from the default branch,
// or not at all (release pull requests select every stack anyway), so the full
// matrix would test nothing more than their own tests already do. New CI
// helpers stay fail-open below until their consumers have the same proof; each
// entry MUST have a sibling `.test.mjs` unless classify-changes.test.mjs names
// it as an exception.
export const REPO_LINT_CI_HELPERS = new Set([
  "scripts/ci/cache-cleanup.mjs",
  "scripts/ci/cla-gate.mjs",
  "scripts/ci/cleanup-preview-deployments.sh",
  "scripts/ci/deploy-pages.mjs",
  "scripts/ci/deployment-status.mjs",
  "scripts/ci/docker-tag-policy.mjs",
  "scripts/ci/ensure-cloudflare-assets-cache-rule.mjs",
  "scripts/ci/ensure-cloudflare-pages-project.mjs",
  "scripts/ci/github-api.mjs",
  "scripts/ci/nightly-alert.mjs",
  "scripts/ci/npm-publish-package.mjs",
  "scripts/ci/parity-cli-key.mjs",
  "scripts/ci/publication-freshness.mjs",
  "scripts/ci/publish-apply-video.mjs",
  "scripts/ci/purge-cloudflare-pages-cache.mjs",
  "scripts/ci/release-notes-status.mjs",
  "scripts/ci/rerun-infra-failures.mjs",
  "scripts/ci/semver-plan.mjs",
  "scripts/ci/wait-until-night.mjs",
]);

// Root scripts that no build, image, or CI job imports or runs on a pull
// request. Their tests MUST run in `repo-lint` without webapp dependencies;
// `classify-changes.test.mjs` checks that its test step lists every one.
export const ROOT_LEAF_SCRIPTS = [
  "bench-browser-compare",
  "bench-disc-tools",
  "generate-compressed-disc-sample",
  "markdownlint-no-soft-line-breaks",
  "pre-push",
  "quality-deep-plan",
  "quality-diff-coverage",
  "quality-fuzz",
  "quality-kani",
  "quality-miri",
  "quality-mutation",
  "quality-mutation-webapp",
  "quality-native-unaligned",
  "quality-plan",
  "quality-reference",
  "quality-reference-encoder",
  "quality-regression-proof",
  "quality-sanitizer",
  "quality-summary",
  "quality-test-selection",
  "quality-trusted-guardrails",
  "quality-workflows",
  "release-metadata",
  "remove-worktree",
  "setup-worktree",
  "strip-ai-attribution",
  "update-markdown-toc",
];
const ROOT_LEAF_SCRIPT = new RegExp(
  `^scripts/(?:${ROOT_LEAF_SCRIPTS.join("|")})(?:\\.test)?\\.mjs$`,
);

// Webapp static assets that live under docs/ but are not guide Markdown.
const DOCS_WEBAPP_ASSET = /^docs\/(?:screenshots\/|samples\/|rom-weaver-[\w-]+\.schema\.json$)/;

// Where case tables shared by a crate test and a webapp unit test live, so
// the Rust and TypeScript checks stay in step; an edit MUST run both suites.
// `wasm-runtime-coverage.test.mjs` (in `repo-lint`) fails if the unit suite
// imports a crate file that does not select the webapp.
const SHARED_CASE_TABLE = /^crates\/[^/]+\/tests\/fixtures\/[^/]+\.json$/;

const WEBAPP_PACKAGE = "packages/rom-weaver-webapp/";

// Inputs that can change the bundle the Lighthouse gates audit. Webapp tests,
// guide Markdown, and Rust-only targets cannot; build scripts fail open.
const isLighthouseInput = (path) =>
  (path.startsWith(WEBAPP_PACKAGE) &&
    !/(?:^|\/)tests?\/|\.test\.[cm]?[jt]sx?$/.test(path.slice(WEBAPP_PACKAGE.length))) ||
  isWasmCompilerInput(path) ||
  (path.startsWith("scripts/wasm/") &&
    !path.endsWith(".test.mjs") &&
    path !== "scripts/wasm/README.md") ||
  (/^scripts\/[^/]+\.mjs$/.test(path) &&
    !path.endsWith(".test.mjs") &&
    !ROOT_LEAF_SCRIPT.test(path)) ||
  path.startsWith("design/") ||
  /^(?:data\/rom-hack-links\.json|Cargo\.(?:toml|lock)|package(?:-lock)?\.json)$/.test(path);

// Webapp files whose behaviour is WebKit-specific: the OPFS runtime and browser
// storage that Linux WebKit cannot exercise, the WebKit platform shim, the E2E
// runner itself, and the manifest and lockfile that pin Playwright's WebKit
// build. On a pull request, WebKit E2E runs only when one of these changed.
// Every other change gets WebKit on the nightly and on the release pull
// request, so a macOS runner shortage cannot hold a pull request that WebKit
// rarely judges differently from Chromium.
const WEBKIT_PULL_REQUEST_INPUT =
  /^(?:src\/(?:wasm|workers)\/(?:[^/]+\/)*[^/]*opfs[^/]*$|src\/wasm\/kept-rom-file-worker\.ts$|src\/storage\/browser\/|src\/platform\/shared\/webkit-runtime\.ts$|scripts\/run-webapp-e2e\.mjs$|package(?:-lock)?\.json$)/;
const isWebkitPullRequestInput = (path) =>
  path.startsWith(WEBAPP_PACKAGE) && WEBKIT_PULL_REQUEST_INPUT.test(path.slice(WEBAPP_PACKAGE.length));

// Whether the gated browser jobs can observe a path, given the `webapp` flag
// that path selected on its own.
const observingBrowserJobs = (path, { webapp }) => ({
  browser: webapp && !PUBLISHED_DOCS.has(path) && !SHARED_CASE_TABLE.test(path),
});

// The real runtime lifecycle suite imports these host helpers outside the worker layers.
// The import-graph test MUST reject newly reachable helpers missing from this list.
const WASM_RUNTIME_SUPPORT = new Set([
  "packages/rom-weaver-webapp/src/lib/cheats/model.ts",
  "packages/rom-weaver-webapp/src/lib/checksum-algorithms.ts",
  "packages/rom-weaver-webapp/src/lib/compression/codec-parser.ts",
  "packages/rom-weaver-webapp/src/lib/compression/compression-metadata.ts",
  "packages/rom-weaver-webapp/src/lib/compression/container-format-registry.ts",
  "packages/rom-weaver-webapp/src/lib/compression/disc-image-policy.ts",
  "packages/rom-weaver-webapp/src/lib/compression/rom-specific-format-support.ts",
  "packages/rom-weaver-webapp/src/lib/compression/z3ds-subtypes.ts",
  "packages/rom-weaver-webapp/src/lib/errors.ts",
  "packages/rom-weaver-webapp/src/lib/file-name-rule.ts",
  "packages/rom-weaver-webapp/src/lib/identify/checksum-router.mjs",
  "packages/rom-weaver-webapp/src/lib/identify/identify-catalog.ts",
  "packages/rom-weaver-webapp/src/lib/identify/serial-index.mjs",
  "packages/rom-weaver-webapp/src/lib/identify/sha256-hex.ts",
  "packages/rom-weaver-webapp/src/lib/identify/title-index.mjs",
  "packages/rom-weaver-webapp/src/lib/input/input-assets.ts",
  "packages/rom-weaver-webapp/src/lib/input/input-classification.ts",
  "packages/rom-weaver-webapp/src/lib/input/path-utils.ts",
  "packages/rom-weaver-webapp/src/lib/input/patch-archive-replacement.ts",
  "packages/rom-weaver-webapp/src/lib/input/path-utils.ts",
  "packages/rom-weaver-webapp/src/lib/input/rom-specific-file-utils.ts",
  "packages/rom-weaver-webapp/src/lib/omit-undefined.ts",
  "packages/rom-weaver-webapp/src/lib/patch-format-classification.ts",
  "packages/rom-weaver-webapp/src/lib/path-utils.ts",
  "packages/rom-weaver-webapp/src/lib/perf/op-perf-marks.ts",
  "packages/rom-weaver-webapp/src/lib/trim/trim-output-name.ts",
  "packages/rom-weaver-webapp/src/lib/workflow/source-preparation.ts",
  "packages/rom-weaver-webapp/src/presentation/formatting/index.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/catalog.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/de.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/en.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/es.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/fr.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/id.ts",
  "packages/rom-weaver-webapp/src/presentation/localization/locales/pt-br.ts",
  "packages/rom-weaver-webapp/src/webapp/build-version.ts",
  "packages/rom-weaver-webapp/src/webapp/components/save-platform.ts",
  "packages/rom-weaver-webapp/src/webapp/offline-warmup.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/docs-image-format.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/download-batch.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/install-weight.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/offline-copy-policy.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/offline-download-log.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/offline-install-percent.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/offline-progress-reporter.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/offline-warmup-client.ts",
  "packages/rom-weaver-webapp/src/webapp/pwa/response-encoded-size.ts",
]);

// The runtime build inputs and the CLI code that drives the runtime. Other Rust
// changes leave the emulator check out; the main-push and full runs keep it.
const EMULATOR_RUNTIME_FILES = new Set([
  ".github/workflows/emulator-runtime.yml",
  // `ci.yml` edits inside the jobs that call or publish it (see `scopeCiWorkflowEdits`).
  ".github/workflows/ci.yml#emulator-runtime",
  ".github/workflows/ci.yml#emulator-runtime-attest",
  ".github/workflows/ci.yml#emulator-runtime-publish",
  "crates/rom-weaver-cli/src/source_resolution.rs",
  "scripts/ci/check-emulator-runtime.mjs",
  "scripts/ci/emulator-fixtures.json",
  "packages/rom-weaver-webapp/scripts/first-sample-assets.mjs",
  "packages/rom-weaver-webapp/vendor/emulatorjs.lock.json",
  "tests/fixtures/trim/nds-downloadplay.input.nds",
]);
const EMULATOR_RUNTIME_PATTERN =
  /^(?:scripts\/emulator-runtime\/|crates\/rom-weaver-cli\/src\/(?:emulator_runtime|rom_test)(?:\.rs$|\/))/;
const isEmulatorRuntimeInput = (path) =>
  EMULATOR_RUNTIME_FILES.has(path) || EMULATOR_RUNTIME_PATTERN.test(path);

const EMPTY = {
  rust: false,
  // `rust-lint` alone: a fuzz-target change needs its build check but no
  // test or platform build.
  rust_lint: false,
  // The fuzz workspace build check inside `rust-lint`.
  fuzz: false,
  // The `emulator-runtime` job: runtime build inputs and the CLI code that
  // drives the runtime. It reuses a complete prerelease for its inputs,
  // except on full native runs, which always build.
  emulator_runtime: false,
  webapp: false,
  // `webapp-browser`. A pull request that changes only published guide
  // Markdown keeps the static checks and Chromium E2E.
  webapp_browser: false,
  // `webapp-webkit-e2e`, on the scarce macOS runners: `webapp_browser` minus
  // pushes to main and pull requests that change no WebKit-specific input.
  webkit_e2e: false,
  // The audit in the `webapp-lighthouse` job. Every event but a pull request
  // audits; a pull request audits when a bundle input changed.
  lighthouse: false,
  wasm_runtime: false,
  security: false,
  docker_cli: false,
  docker_webapp: false,
  // Ordinary pull requests limit arm64 builds to image-definition changes to reduce
  // compile cost; full runs also check architecture-specific source and dependency failures.
  docker_cli_arm64: false,
  docker_webapp_arm64: false,
  // The prebuilt image uses the wasm job's webapp bundle and skips the builder stage.
  docker_prebuilt: false,
  repo_lint: false,
  full: false,
};

const CI_WORKFLOW = ".github/workflows/ci.yml";
const ARM_IMAGE_FILES = new Set(["packages/rom-weaver-webapp/Dockerfile", ".dockerignore"]);
const LOCAL_ACTION_PATH = /^\.github\/actions\/([^/]+)\//u;
// A step line such as `- uses: ./.github/actions/<name>`, optionally quoted.
const LOCAL_ACTION_USE = /^\s*(?:-\s+)?uses:\s*["']?\.\/\.github\/actions\/([^/\s"'#]+)/gmu;

// Docker-only compiler inputs are outside the module fingerprint, so ARM MUST
// compile them before merge. In `.github/` only the `ci.yml` lines before
// `jobs:`, its `docker` job, and the local actions that job calls reach the image.
// Without a readable head `docker` job, any `ci.yml` or action change compiles.
export function canReuseArmDockerWasm(paths, base, head) {
  if (paths === null || paths.some((path) => ARM_IMAGE_FILES.has(path))) return false;
  const isWorkflowChanged = paths.includes(CI_WORKFLOW);
  const changedActions = new Set(paths.map((path) => LOCAL_ACTION_PATH.exec(path)?.[1]).filter(Boolean));
  if (!isWorkflowChanged && changedActions.size === 0) return true;
  const headInputs = ciDockerJobInputs(head);
  if (headInputs === null) return false;
  if (isWorkflowChanged && ciDockerJobInputs(base) !== headInputs) return false;
  return ![...headInputs.matchAll(LOCAL_ACTION_USE)].some(([, name]) => changedActions.has(name));
}

// The lines before `jobs:` plus the `docker` job (it ends at the next job key);
// null when the commit, file, or job is missing.
function ciDockerJobInputs(commit) {
  if (!commit) return null;
  let text;
  try {
    text = execFileSync("git", ["show", `${commit}:${CI_WORKFLOW}`], {
      encoding: "utf8",
      maxBuffer: Infinity,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
  const lines = text.split("\n");
  const jobs = lines.indexOf("jobs:");
  const start = lines.indexOf("  docker:");
  if (jobs < 0 || start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^ {2}[^\s#]/u.test(line));
  return [...lines.slice(0, jobs), ...lines.slice(start, end < 0 ? undefined : end)].join("\n");
}

// `ci.yml` jobs whose own lines a pull request can test without every stack.
// The emulator jobs classify like `emulator-runtime.yml`, so the emulator legs
// run. `deploy` follows `wasm`, which every same-repository pull request runs.
// So it needs only the repo lint any workflow edit selects. An edit elsewhere
// keeps `ci.yml` selecting everything: the lines before `jobs:`, `changes`,
// `gate`, a shared job, or a job added, removed or renamed.
const SCOPED_CI_JOBS = new Set(["emulator-runtime", "emulator-runtime-attest", "emulator-runtime-publish", "deploy"]);

// The lines before `jobs:` and each job's lines up to the next job key; comments
// above a job belong to the job before it. Null when the text has no `jobs:`.
export function ciWorkflowRegions(text) {
  const lines = text.split("\n");
  const jobs = lines.indexOf("jobs:");
  if (jobs < 0) return null;
  const starts = [];
  for (let index = jobs + 1; index < lines.length; index += 1) {
    const key = /^ {2}([^\s#][^:]*):\s*$/u.exec(lines[index]);
    if (key) starts.push([key[1], index]);
  }
  const end = (position) => starts[position]?.[1] ?? lines.length;
  const regions = new Map([["", lines.slice(0, end(0)).join("\n")]]);
  starts.forEach(([name, start], position) => regions.set(name, lines.slice(start, end(position + 1)).join("\n")));
  return regions;
}

// A git hook exports `GIT_DIR` and other `GIT_*` variables; with an explicit `cwd`, git must read that repository instead.
const gitEnv = (cwd) =>
  cwd ? Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))) : process.env;

function ciWorkflowAt(commit, cwd) {
  try {
    return execFileSync("git", ["show", `${commit}:${CI_WORKFLOW}`], {
      cwd,
      env: gitEnv(cwd),
      encoding: "utf8",
      maxBuffer: Infinity,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

// Replaces `ci.yml` with one `ci.yml#<job>` path per changed job when every
// change between the two commits falls inside `SCOPED_CI_JOBS`; otherwise
// returns the paths unchanged, so `ci.yml` selects everything.
export function scopeCiWorkflowEdits(paths, base, head, cwd = undefined) {
  if (!paths?.includes(CI_WORKFLOW) || !base || !head) return paths;
  const before = ciWorkflowAt(base, cwd);
  const after = ciWorkflowAt(head, cwd);
  const old = before === null ? null : ciWorkflowRegions(before);
  const current = after === null ? null : ciWorkflowRegions(after);
  if (!old || !current) return paths;
  if ([...old.keys()].join("\n") !== [...current.keys()].join("\n")) return paths;
  const changed = [...current.keys()].filter((name) => current.get(name) !== old.get(name));
  if (changed.length === 0 || !changed.every((name) => SCOPED_CI_JOBS.has(name))) return paths;
  return [...paths.filter((path) => path !== CI_WORKFLOW), ...changed.map((name) => `${CI_WORKFLOW}#${name}`)];
}

/** Paths that differ between two commits. A move counts at both paths, because rename pairing is off. */
export function changedPathsBetween(base, head, cwd) {
  return execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, head], {
    cwd,
    env: gitEnv(cwd),
    encoding: "utf8",
    maxBuffer: Infinity,
  })
    .split("\0")
    .filter(Boolean);
}

const RUST_ONLY_INPUTS = new Set([
  "Cross.toml",
  "docs/reference/cli.md",
  "packages/rom-weaver-alias/package.json",
  "scripts/ci/cli-platform-matrix.mjs",
  "scripts/install-jwasm.sh",
]);

// Only ordinary pull requests narrow checks; missing event names and release pull requests preserve the full selected matrix.
// The event default MUST agree with scripts/ci/cli-platform-matrix.mjs.
export function classifyChanges(paths, all = false, eventName = undefined, headRef = undefined) {
  const result = { ...EMPTY };
  if (all || isReleasePullRequest(eventName, headRef)) {
    const everything = Object.fromEntries(Object.keys(result).map((key) => [key, true]));
    // A push to main leaves WebKit E2E to the nightly (see `webkit_e2e` below).
    if (eventName === "push") everything.webkit_e2e = false;
    return everything;
  }

  // `browserInput`: a path other than published guide Markdown or a shared case
  // table selected the webapp; the jobs `webapp_browser` gates cannot observe those.
  // `webkitInput`: a path is one of the WebKit-specific webapp inputs above.
  // `webapp` and `wasm_runtime` are cleared per path so each path's own
  // selection is visible.
  let browserInput = false;
  let webkitInput = false;
  for (const path of paths.filter(Boolean)) {
    const webappBefore = result.webapp;
    const wasmRuntimeBefore = result.wasm_runtime;
    result.webapp = false;
    result.wasm_runtime = false;
    if (
      // Not `emulator-runtime.yml`. Its only callers are the `emulator-runtime` job
      // and the release. The release pull request selects everything. So an edit
      // selects that job and repo lint, not every stack.
      /^\.github\/workflows\/(?:ci|coverage)\.yml$/.test(path) ||
      /^\.github\/actions\/(?:setup-build-env|cargo-profile-hash|wasm-build|wasm-cache|webapp-build-cache)\//.test(path) ||
      path.startsWith(".cargo/") ||
      path === ".config/lefthook.yml" ||
      path === ".config/mise.toml" ||
      FULL_CI_PLUMBING.has(path) ||
      (path.startsWith("scripts/ci/") &&
        !path.endsWith(".test.mjs") &&
        !REPO_LINT_CI_HELPERS.has(path) &&
        path !== "scripts/ci/cli-platform-matrix.mjs" &&
        path !== "scripts/ci/docker-matrix.mjs" &&
        path !== "scripts/ci/docker-smoke.mjs" &&
        path !== "scripts/ci/check-emulator-runtime.mjs")
    )
      result.full = true;

    if (path.startsWith("crates/")) {
      result.rust = true;
      if (isWasmCompilerInput(path)) {
        result.webapp = true;
        result.wasm_runtime = true;
        // Pull requests already compile the release CLI directly. Rebuild its
        // source Docker image after merge for nightly, or when image/toolchain
        // inputs below changed and the Docker path itself needs proving.
        if (eventName !== "pull_request") result.docker_cli = true;
      }
      if (SHARED_CASE_TABLE.test(path)) result.webapp = true;
    }

    if (
      path.startsWith("scripts/emulator-runtime/") ||
      path === "scripts/ci/check-emulator-runtime.mjs"
    ) {
      result.rust = true;
    }

    if (
      /^(?:data\/rom-hack-links(?:-seed)?\.json|Cargo\.toml|Cargo\.lock|\.config\/deny\.toml|package\.json|package-lock\.json)$/.test(
        path,
      ) ||
      /^\.github\/workflows\/(?:npm-build|npm-publish|release)\.yml$/.test(path) ||
      path.startsWith(".github/actions/build-cli-platform/") ||
      path === ".github/cli-platforms.json" ||
      path.startsWith("packages/rom-weaver-cli-platforms/") ||
      /^(?:bin\/rom-weaver\.mjs|install\.(?:sh|ps1))$/.test(path) ||
      /^(?:scripts\/(?:build-identify-index|check-thread-guards|check-whitespace|ensure-identify-data|gen-third-party-licenses|prepare-npm-platform-package|sync-version|vendored-pathspecs|verify-cli-platform)\.mjs|scripts\/wasm\/)/.test(
        path,
      )
    ) {
      result.rust = true;
      result.webapp = true;
    }

    // The cross-built CLI targets read Cross.toml and install-jwasm.sh. Rust tests read
    // the rest: patches vcdiff and cli_smoke trim fixtures, and the CLI reference
    // paragraph cli_smoke compares with `extract --help`.
    if (RUST_ONLY_INPUTS.has(path) || path.startsWith("tests/fixtures/"))
      result.rust = true;
    if (path.startsWith("fuzz/")) {
      result.rust_lint = true;
      result.fuzz = true;
    }
    if (path === "scripts/ci/docker-matrix.mjs" || path === "scripts/ci/docker-smoke.mjs") {
      result.webapp = true;
      result.docker_cli = true;
      result.docker_webapp = true;
      result.docker_cli_arm64 = true;
      result.docker_webapp_arm64 = true;
    }

    if (
      path.startsWith("packages/rom-weaver-webapp/") ||
      PUBLISHED_DOCS.has(path) ||
      DOCS_WEBAPP_ASSET.test(path) ||
      // Icon-master notes; the masters `brand:check` renders are under the
      // webapp package, and the hygiene test in `webapp-static` guards this tree.
      path.startsWith("design/") ||
      path === "package.json" ||
      path === "package-lock.json" ||
      // CI helper tests run in repo-lint. Their implementation does not enter
      // the webapp bundle, and the classifier keeps selection plumbing above
      // fail-open. Leaf scripts run their tests in repo-lint too.
      (/^scripts\/(?!(?:ci|emulator-runtime)\/).*\.mjs$/.test(path) && !ROOT_LEAF_SCRIPT.test(path)) ||
      path.startsWith("scripts/wasm/") ||
      path === ".dockerignore" ||
      path === "docker-compose.yml" ||
      path === ".github/workflows/docker-publish.yml"
    )
      result.webapp = true;

    // Every path the WASM browser suite can observe. The source and
    // fixture entries are not a judgement call: `wasm-runtime-coverage.test.mjs`
    // walks the suite's own import and `new URL(..., import.meta.url)` graph and
    // fails if anything reachable from it is not selected here.
    if (
      /^(?:Cargo\.toml|Cargo\.lock|package\.json|package-lock\.json)$/.test(path) ||
      path.startsWith("scripts/wasm/") ||
      path.startsWith("tests/fixtures/") ||
      WASM_RUNTIME_SUPPORT.has(path) ||
      path.startsWith("crates/rom-weaver-patches/tests/fixtures/hdiffpatch/") ||
      /^packages\/rom-weaver-webapp\/(?:package(?:-lock)?\.json|vitest(?:\.config\.base|(?:\.wasm)?\.browser\.config)\.mjs)$/.test(
        path,
      ) ||
      /^packages\/rom-weaver-webapp\/src\/(?:lib\/(?:logging\.ts|runtime)|platform|storage|types|wasm|workers)(?:\/|$)/.test(
        path,
      ) ||
      /^packages\/rom-weaver-webapp\/tests\/(?:fixtures|wasm)(?:\/|$)/.test(path) ||
      // tests/wasm/cia.test.mjs converts the guide's practice package.
      path === "docs/samples/practice-discs/practice-package.cia"
    )
      result.wasm_runtime = true;

    if (
      /^(?:Cargo\.toml|Cargo\.lock)$/.test(path) ||
      /^crates\/[^/]+\/Cargo\.toml$/.test(path) ||
      path === "package.json" ||
      path === "package-lock.json" ||
      path === "packages/rom-weaver-webapp/package.json" ||
      path === "packages/rom-weaver-webapp/package-lock.json"
    )
      result.security = true;

    // The CLI image pins its own `rust:` builder tag, independent of the
    // toolchain `cli-platforms` compiles with, so a manifest or lock change can
    // break this image and nothing else. It is still only worth one
    // architecture on a pull request - see `docker_cli_arm64` above.
    if (
      path === "Dockerfile" ||
      path.startsWith(".cargo/") ||
      /^(?:Cargo\.toml|Cargo\.lock)$/.test(path)
    ) {
      result.docker_cli = true;
      if (path === "Dockerfile") result.docker_cli_arm64 = true;
    }
    if (
      path === "packages/rom-weaver-webapp/Dockerfile" ||
      path.startsWith("packages/rom-weaver-webapp/nginx/") ||
      path === "packages/rom-weaver-webapp/scripts/docker-entrypoint.sh" ||
      path === "docs/hosting/self-hosting.md" ||
      path === "packages/rom-weaver-webapp/scripts/compress-static-assets.mjs"
    ) {
      result.docker_webapp = true;
      // The webapp image pins an arm64 WASI SDK and binaryen by sha256 that no
      // amd64 build ever resolves, so its Dockerfile is exactly the file whose
      // arm64 leg has to run.
      if (path === "packages/rom-weaver-webapp/Dockerfile") result.docker_webapp_arm64 = true;
    }
    if (
      path === ".dockerignore" ||
      path === "docker-compose.yml" ||
      path === ".github/workflows/docker-publish.yml" ||
      // Both images are built and tagged through these, so an edit to either
      // has to be exercised on an image before it reaches a release.
      /^\.github\/actions\/docker-(?:build-arch|manifest)\//.test(path)
    ) {
      result.docker_cli = true;
      result.docker_webapp = true;
      // These decide the build context, the exporter, and the per-arch cache
      // ref, all of which are architecture-specific.
      result.docker_cli_arm64 = true;
      result.docker_webapp_arm64 = true;
    }

    // `repo-lint` lints every tracked file of these kinds rather than the diff,
    // so this selects the whole job, not individual files: whatever actionlint
    // reads (the workflows, the composite actions, `.github` YAML at any depth
    // - the shell `case` globs this replaced matched across `/`), any shell
    // script, any Node.js script, any Markdown file, any Dockerfile, and
    // hadolint's config.
    if (
      path.startsWith(".github/workflows/") ||
      path.startsWith(".github/actions/") ||
      /^\.github\/.*\.(?:yml|yaml)$/.test(path) ||
      path === "data/rom-hack-links.json" ||
      path === ".config/hadolint.yaml" ||
      path === ".oxlintrc.json" ||
      path === "package.json" ||
      path === "package-lock.json" ||
      /(?:Dockerfile(?:\.|$))/.test(path) ||
      /\.(?:cjs|js|md|mjs|sh)$/.test(path)
    )
      result.repo_lint = true;

    const observers = observingBrowserJobs(path, result);
    browserInput ||= observers.browser;
    webkitInput ||= isWebkitPullRequestInput(path);
    if (isLighthouseInput(path)) result.lighthouse = true;
    result.webapp ||= webappBefore;
    result.wasm_runtime ||= wasmRuntimeBefore;
  }

  result.emulator_runtime = paths.some(isEmulatorRuntimeInput);
  if (result.full) {
    result.rust = true;
    result.emulator_runtime = true;
    result.webapp = true;
    result.wasm_runtime = true;
    result.security = true;
    result.docker_cli = true;
    result.docker_webapp = true;
    // Fail open all the way down: a change to CI or the toolchain can break one
    // architecture and not the other, so this narrows nothing either.
    result.docker_cli_arm64 = true;
    result.docker_webapp_arm64 = true;
    result.repo_lint = true;
    result.fuzz = true;
  }
  // Every runtime test consumes the production module and webapp dependencies.
  if (result.wasm_runtime) result.webapp = true;
  if (result.rust) result.rust_lint = true;
  if (result.full || eventName !== "pull_request") result.lighthouse = true;
  result.webapp_browser =
    result.webapp &&
    (eventName !== "pull_request" || browserInput || result.wasm_runtime || result.full);
  // Main pushes never run it. They queue one at a time, so a WebKit leg waiting
  // for one of the 5 macOS runners would hold later pushes. The nightly runs it
  // for any webapp change since the last green nightly.
  result.webkit_e2e =
    eventName !== "push" &&
    result.webapp_browser &&
    (eventName !== "pull_request" || webkitInput || result.full);

  // Only a pull request narrows an image to one architecture. Every other event
  // - a push to main, whose legs feed the `nightly` manifest lists, and a
  // dispatch - builds every architecture of whatever it selected at all.
  if (eventName !== "pull_request") {
    result.docker_cli_arm64 = result.docker_cli;
    result.docker_webapp_arm64 = result.docker_webapp;
  }

  // The prebuilt smoke requires a webapp bundle and an image change on ordinary
  // pull requests; other events also select it for webapp changes to publish nightly.
  result.docker_prebuilt = result.webapp && (eventName !== "pull_request" || result.docker_webapp);
  return result;
}

// A pull request job stays selected unless BOTH the pull request diff and the
// change since the last green run leave it out: the first is the rule that
// always applied, the second is what an earlier green run already proved. The
// prebuilt Docker smoke is the one flag that is not a union of per-path flags
// (it needs the webapp and an image change at once), so a later push that
// touches only one of the two still has to run it.
export function narrowSelection(whole, since) {
  const narrowed = Object.fromEntries(
    Object.keys(whole).map((key) => [key, whole[key] && since[key]]),
  );
  narrowed.docker_prebuilt = whole.docker_prebuilt && (since.webapp || since.docker_webapp);
  return narrowed;
}

// Which run-wide coverage tiers this event gets.
// `fullMatrix` (macOS/arm64 Docker legs, prebuilt images) stays on for every
// event but an ordinary pull request, because main's legs feed the nightly
// manifest lists. `fullNative` - the eight non-Linux CLI targets, macOS and Windows
// Rust, and the arm64 CLI runtime - also leaves main pushes: the nightly schedule
// and the release pull request cover it before anything ships, which keeps
// four 15-19 minute Windows builds per merge out of the shared runner pool.
// `nightlyChecks` - the quality-fast and quality-reference jobs the gate requires -
// runs on the nightly schedule, manual runs, and the release pull request.
// `qualitySignals` - the advisory quality-analysis jobs - drops the release pull
// request: the gate never waits on them, the nightly already runs them, and their
// up to 90 minutes on two runners queue the jobs the release pull request does wait on.
// An absent event keeps every tier, the same fail-open default as the classifier.
export function coverageTiers(eventName, headRef = undefined) {
  const releasePullRequest = isReleasePullRequest(eventName, headRef);
  const qualitySignals =
    !eventName || eventName === "schedule" || eventName === "workflow_dispatch";
  return {
    fullMatrix: eventName !== "pull_request" || releasePullRequest,
    fullNative: (eventName !== "pull_request" && eventName !== "push") || releasePullRequest,
    nightlyChecks: qualitySignals || releasePullRequest,
    qualitySignals,
  };
}

// The nightly schedule exists to run what main pushes skip: the native targets
// and WebKit E2E. It keeps the Rust selection and the WebKit selection of
// whatever changed since the last green nightly and drops everything else:
// those stacks already ran on each push. WebKit E2E reads the webapp bundle the
// `wasm` job builds only when `webapp` is set, so a WebKit nightly also runs
// `webapp-static` and Chromium `webapp-e2e`, at night, on free runners.
//
// `fuzz` follows `rust` because the nightly saves the `rust-lint` cargo cache
// on a key miss, and that cache has to hold the fuzz workspace's target
// directory (see `cargo-cache-workspaces` in setup-build-env). Pushes and
// manual runs already select it through the fail-open `all` path.
export function scheduledSelection(result) {
  return {
    ...EMPTY,
    rust: result.rust,
    rust_lint: result.rust,
    fuzz: result.rust,
    // The nightly builds from source, so toolchain drift shows up before a
    // release pull request.
    emulator_runtime: result.rust || result.emulator_runtime,
    webapp: result.webkit_e2e,
    webkit_e2e: result.webkit_e2e,
  };
}

export function formatChanges(result) {
  return `${Object.entries(result)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n")}\n`;
}

export function main(argv = process.argv.slice(2), readStdin = () => readFileSync(0, "utf8")) {
  // --all MUST avoid reading stdin so it cannot block on an interactive terminal.
  const all = argv[0] === "--all";
  process.stdout.write(formatChanges(classifyChanges(all ? [] : readStdin().split(/\r?\n/), all)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
