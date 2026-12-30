import assert from "node:assert/strict";
import test from "node:test";

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import {
  classifyChanges,
  coverageTiers,
  narrowSelection,
  REPO_LINT_CI_HELPERS,
  ROOT_LEAF_SCRIPTS,
  scheduledSelection,
} from "./classify-changes.mjs";
import { RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";

// Both helpers stringify, so a `deepEqual` against the whole result and a spot
// check of one key read the same way.
const classifyFor = (eventName, ...paths) =>
  Object.fromEntries(
    Object.entries(classifyChanges(paths, false, eventName)).map(([key, value]) => [
      key,
      String(value),
    ]),
  );
const classify = (...paths) => classifyFor(undefined, ...paths);
const REPO_LINT_ONLY = {
  rust: "false",
  rust_lint: "false",
  fuzz: "false",
  emulator_runtime: "false",
  webapp: "false",
  webapp_browser: "false",
  webkit_e2e: "false",
  lighthouse: "true",
  wasm_runtime: "false",
  security: "false",
  docker_cli: "false",
  docker_webapp: "false",
  docker_cli_arm64: "false",
  docker_webapp_arm64: "false",
  docker_prebuilt: "false",
  repo_lint: "true",
  full: "false",
};

test("Rust save schemas rebuild both delivery targets", () => {
  const result = classifyFor(
    "pull_request",
    "crates/rom-weaver-core/src/save/schema/catalog/new_game.rs",
  );
  assert.equal(result.rust, "true");
  assert.equal(result.webapp, "true");
  assert.equal(result.wasm_runtime, "true");
});

test("documentation changes skip compiled stacks", () =>
  assert.deepEqual(classify("README.md", "docs/development/ci.md"), {
    rust: "false",
    rust_lint: "false",
    fuzz: "false",
    emulator_runtime: "false",
    webapp: "false",
    webapp_browser: "false",
    webkit_e2e: "false",
    lighthouse: "true",
    wasm_runtime: "false",
    security: "false",
    docker_cli: "false",
    docker_webapp: "false",
    docker_cli_arm64: "false",
    docker_webapp_arm64: "false",
    docker_prebuilt: "false",
    repo_lint: "true",
    full: "false",
  }));
test("usage guide changes build the webapp", () =>
  assert.equal(classify("docs/how-to/apply-rom-patches.md").webapp, "true"));
test("every published guide builds the webapp, whatever folder it sits in", () => {
  for (const path of [
    "docs/reference/cli.md",
    "docs/legal/privacy.md",
    "docs/development/ARCHITECTURE.md",
    "docs/development/performance.md",
  ]) {
    assert.equal(classify(path).webapp, "true", `${path} is a published route`);
  }
});
test("unpublished maintainer docs do not build the webapp", () =>
  assert.equal(classify("docs/development/ci.md").webapp, "false"));
test("webapp changes reuse wasm and skip Rust", () => {
  const result = classify("packages/rom-weaver-webapp/src/index.tsx");
  assert.equal(result.webapp, "true");
  assert.equal(result.wasm_runtime, "false");
});
test("root Node scripts keep webapp coverage", () =>
  assert.equal(classify("scripts/warn-only.mjs").webapp, "true"));
test("emulator runtime changes select Rust without the webapp", () => {
  for (const path of [
    "scripts/emulator-runtime/build.sh",
    "scripts/ci/check-emulator-runtime.mjs",
    "scripts/emulator-runtime/verify-runtime.mjs",
    "scripts/emulator-runtime/sources.json",
  ]) {
    const result = classify(path);
    assert.equal(result.rust, "true", path);
    assert.equal(result.webapp, "false", path);
  }
});
test("runtime inputs and the CLI code that drives the runtime select the emulator check", () => {
  for (const path of [
    "scripts/emulator-runtime/build.sh",
    "scripts/emulator-runtime/sources.json",
    "scripts/ci/check-emulator-runtime.mjs",
    "scripts/ci/emulator-fixtures.json",
    ".github/workflows/emulator-runtime.yml",
    "crates/rom-weaver-cli/src/emulator_runtime.rs",
    "crates/rom-weaver-cli/src/emulator_runtime/tests.rs",
    "crates/rom-weaver-cli/src/rom_test.rs",
    "crates/rom-weaver-cli/src/rom_test/input.rs",
    "crates/rom-weaver-cli/src/source_resolution.rs",
    "packages/rom-weaver-webapp/scripts/first-sample-assets.mjs",
    "packages/rom-weaver-webapp/vendor/emulatorjs.lock.json",
    "tests/fixtures/trim/nds-downloadplay.input.nds",
  ]) {
    assert.equal(classify(path).emulator_runtime, "true", path);
  }
});
test("other Rust changes leave the emulator check out", () => {
  for (const path of [
    "crates/rom-weaver-core/src/lib.rs",
    "crates/rom-weaver-cli/src/cli.rs",
    "crates/rom-weaver-cli/src/rom_tester.rs",
    "crates/rom-weaver-cli/tests/cli_smoke/apply.rs",
    "crates/rom-weaver-cli/tests/cli_smoke/emulator.rs",
  ]) {
    const result = classify(path);
    assert.equal(result.rust, "true", path);
    assert.equal(result.emulator_runtime, "false", path);
  }
});
test("browser runtime changes select the direct WASM browser suite", () => {
  for (const path of [
    "packages/rom-weaver-webapp/src/wasm/browser-opfs-runner.ts",
    "packages/rom-weaver-webapp/src/workers/rom-weaver/rom-weaver-runner.ts",
    "packages/rom-weaver-webapp/src/storage/browser/browser-large-file-vfs.ts",
    "packages/rom-weaver-webapp/src/lib/runtime/wasm-command-runtime.ts",
    "packages/rom-weaver-webapp/src/platform/browser/workflow-runtime.ts",
    "packages/rom-weaver-webapp/src/types/workflow-runtime-adapter.ts",
    "packages/rom-weaver-webapp/tests/wasm/browser-worker-client.test.mjs",
    "packages/rom-weaver-webapp/vitest.config.base.mjs",
    "packages/rom-weaver-webapp/vitest.wasm.browser.config.mjs",
  ]) {
    const result = classify(path);
    assert.equal(result.wasm_runtime, "true", path);
    assert.equal(result.webapp, "true", path);
  }
});
test("fixtures consumed by WASM browser tests select the runtime suite", () => {
  for (const path of [
    "tests/fixtures/vcdiff/secondary-source.bin",
    "crates/rom-weaver-patches/tests/fixtures/hdiffpatch/source.bin",
    "packages/rom-weaver-webapp/tests/fixtures/archives/multi-rom.zip",
  ]) {
    const result = classify(path);
    assert.equal(result.wasm_runtime, "true", path);
    assert.equal(result.webapp, "true", path);
  }
});
test("Docker changes select only the affected images", () => {
  assert.equal(classify("Dockerfile").docker_cli, "true");
  assert.equal(classify("packages/rom-weaver-webapp/Dockerfile").docker_webapp, "true");
  assert.equal(classify("packages/rom-weaver-webapp/scripts/docker-entrypoint.sh").docker_webapp, "true");
  assert.equal(classify("packages/rom-weaver-webapp/scripts/docker-entrypoint.sh").docker_cli, "false");
  assert.equal(classify(".dockerignore").docker_cli, "true");
  assert.equal(classify("packages/rom-weaver-webapp/Dockerfile").docker_cli, "false");
});

// The shared build/tag path. An edit here that breaks an image would otherwise
// only surface at the release that publishes it.
test("the shared Docker actions select both images", () => {
  for (const path of [
    ".github/actions/docker-build-arch/action.yml",
    ".github/actions/docker-manifest/action.yml",
  ]) {
    const result = classify(path);
    assert.equal(result.docker_cli, "true", path);
    assert.equal(result.docker_webapp, "true", path);
  }
  // A composite action that builds no image selects no image. (`wasm-cache` and
  // `setup-build-env` are no counter-example - they select `full`, so they
  // select everything.)
  assert.equal(classify(".github/actions/deploy-webapp-pages/action.yml").docker_cli, "false");
});
// The wasm cache key excludes these same trees, so selecting the webapp stack
// for them can only ever buy a cache hit plus browser jobs that cannot
// observe the edit. `.github/actions/wasm-cache` owns the authoritative list.
test("Rust test-only changes select nothing but Rust", () => {
  for (const path of [
    "crates/rom-weaver-cli/tests/cli_smoke/apply.rs",
    "crates/rom-weaver-core/src/test_support.rs",
    "crates/rom-weaver-patches/benches/xdelta.rs",
    "crates/rom-weaver-containers/examples/probe.rs",
  ]) {
    assert.deepEqual(
      classify(path),
      {
        rust: "true",
        rust_lint: "true",
        fuzz: "false",
        emulator_runtime: "false",
        webapp: "false",
        webapp_browser: "false",
        webkit_e2e: "false",
        lighthouse: "true",
        wasm_runtime: "false",
        security: "false",
        docker_cli: "false",
        docker_webapp: "false",
        docker_cli_arm64: "false",
        docker_webapp_arm64: "false",
        docker_prebuilt: "false",
        repo_lint: "false",
        full: "false",
      },
      path,
    );
  }
});

test("Rust test-only changes select Rust alone", () => {
  assert.equal(classify("crates/rom-weaver-cli/tests/cli_smoke/apply.rs").webapp, "false");
  assert.equal(classify("crates/rom-weaver-containers/src/chd/tests.rs").webapp, "false");
  // Nested test modules too: the shell globs this replaced matched across `/`.
  assert.equal(
    classify("crates/rom-weaver-containers/src/chd/decode/test_frames.rs").webapp,
    "false",
  );
  assert.equal(
    classify("crates/rom-weaver-containers/src/chd/decode/frames.rs").webapp,
    "true",
    "non-test sources still drive the release stacks",
  );
});

test("shared Rust/TypeScript case tables select both suites", () => {
  for (const path of [
    "crates/rom-weaver-cli/tests/fixtures/cheat-code-splits.json",
    "crates/rom-weaver-containers/tests/fixtures/chd-hard-disk-headers.json",
  ]) {
    const result = classify(path);
    assert.equal(result.rust, "true", path);
    assert.equal(result.webapp, "true", path);
    // No WASM browser test reads them, and they are not compiler inputs.
    assert.equal(result.wasm_runtime, "false", path);
    assert.equal(classifyFor("pull_request", path).lighthouse, "false", path);
    // Only the unit suite reads them, so browser and WebKit E2E jobs stay off.
    assert.equal(classifyFor("pull_request", path).webapp_browser, "false", path);
  }
  assert.equal(
    classifyFor(
      "pull_request",
      "crates/rom-weaver-cli/tests/fixtures/cheat-code-splits.json",
      "packages/rom-weaver-webapp/src/index.tsx",
    ).webapp_browser,
    "true",
    "another webapp input still selects the browser jobs",
  );
  // Fixture trees below the top level stay Rust-only.
  assert.equal(
    classify("crates/rom-weaver-containers/tests/fixtures/archives/manifest.json").webapp,
    "false",
  );
});

test("embedded compiler assets select release stacks", () => {
  const result = classify("crates/rom-weaver-checksum/src/platform-names.json");
  assert.equal(result.rust, "true");
  assert.equal(result.webapp, "true");
  assert.equal(result.wasm_runtime, "true");
});

test("production Rust skips source Docker on pull requests and restores it on main", () => {
  const path = "crates/rom-weaver-containers/src/chd/decode/frames.rs";
  const pullRequest = classifyFor("pull_request", path);
  assert.equal(pullRequest.wasm_runtime, "true");
  assert.equal(pullRequest.docker_cli, "false");
  assert.equal(classifyFor("push", path).docker_cli, "true");
});

// `pull_request` is the only event that narrows anything, so an absent or
// unrecognized one has to cost time rather than coverage - a caller that forgets
// to pass EVENT_NAME must not silently drop the CLI image build.
// scripts/ci/cli-platform-matrix.mjs pins the same default for the same reason.
test("an absent or unknown event keeps the full selection", () => {
  const path = "crates/rom-weaver-containers/src/chd/decode/frames.rs";
  for (const eventName of [undefined, "", "push", "workflow_dispatch", "merge_group"]) {
    assert.equal(classifyFor(eventName, path).docker_cli, "true", String(eventName));
  }
});

// Ordinary pull requests limit arm64 builds to image-definition changes;
// full runs also check architecture-specific source and dependency failures.
test("a pull request builds arm64 only for image definition changes", () => {
  for (const [path, cliArm64, webappArm64] of [
    ["Dockerfile", "true", "false"],
    ["packages/rom-weaver-webapp/Dockerfile", "false", "true"],
    [".github/actions/docker-build-arch/action.yml", "true", "true"],
    [".dockerignore", "true", "true"],
    // A CI or toolchain change fails open all the way down - it can break one
    // architecture and not the other.
    [".github/workflows/ci.yml", "true", "true"],
    // Other compile inputs use amd64 coverage on ordinary pull requests.
    ["Cargo.lock", "false", "false"],
    ["Cargo.toml", "false", "false"],
    ["packages/rom-weaver-webapp/nginx/rom-weaver.conf.template", "false", "false"],
    ["packages/rom-weaver-webapp/scripts/compress-static-assets.mjs", "false", "false"],
    ["packages/rom-weaver-webapp/scripts/docker-entrypoint.sh", "false", "false"],
  ]) {
    const result = classifyFor("pull_request", path);
    assert.equal(result.docker_cli_arm64, cliArm64, path);
    assert.equal(result.docker_webapp_arm64, webappArm64, path);
  }
});

// Only a pull request narrows: main's legs feed the `nightly` manifest lists, so
// an image it selected at all owes both architectures.
test("every other event builds both architectures of whatever it selected", () => {
  for (const eventName of [undefined, "", "push", "workflow_dispatch", "merge_group"]) {
    const result = classifyFor(eventName, "Cargo.lock");
    assert.equal(result.docker_cli_arm64, "true", String(eventName));
    // Still not selected at all, so still no arm64 leg.
    assert.equal(result.docker_webapp, "false", String(eventName));
    assert.equal(result.docker_webapp_arm64, "false", String(eventName));
  }
});

test("the prebuilt smoke needs an image reason on a pull request, a bundle on main", () => {
  const webappOnly = "packages/rom-weaver-webapp/src/index.tsx";
  const rustOnly = "crates/rom-weaver-containers/src/chd/decode/frames.rs";
  for (const path of [webappOnly, rustOnly]) {
    assert.equal(classifyFor("pull_request", path).webapp, "true", path);
    assert.equal(classifyFor("pull_request", path).docker_prebuilt, "false", path);
    // Every bundle main builds owes the webapp `nightly` channel an image.
    assert.equal(classifyFor("push", path).docker_prebuilt, "true", path);
  }
  // An image-side change selects it on a pull request too.
  assert.equal(
    classifyFor("pull_request", "packages/rom-weaver-webapp/Dockerfile").docker_prebuilt,
    "true",
  );
  // No bundle, no smoke - it wraps the `webapp-dist` artifact from the `wasm` job.
  assert.equal(classifyFor("push", "Dockerfile").webapp, "false");
  assert.equal(classifyFor("push", "Dockerfile").docker_prebuilt, "false");
});

test("composite actions the WASM job runs select full CI", () => {
  for (const path of [
    ".github/actions/setup-build-env/action.yml",
    ".github/actions/cargo-profile-hash/action.yml",
    ".github/actions/wasm-build/action.yml",
    ".github/actions/wasm-cache/action.yml",
    ".github/actions/webapp-build-cache/action.yml",
  ]) {
    assert.equal(classifyFor("pull_request", path).full, "true", path);
  }
});

test("plumbing lint runs only for the file kinds it lints", () => {
  for (const path of [
    ".github/workflows/codeql.yml",
    // Nested `.github` YAML: the shell `case` glob this replaced matched
    // across `/`, so keep matching at any depth.
    ".github/ISSUE_TEMPLATE/config.yml",
    ".github/actions/wasm-cache/action.yml",
    "scripts/setup-worktree.sh",
    "scripts/example.cjs",
    "scripts/example.js",
    "scripts/warn-only.mjs",
    "packages/rom-weaver-webapp/Dockerfile",
    ".config/hadolint.yaml",
    ".config/lefthook.yml",
    ".oxlintrc.json",
    "package.json",
    "package-lock.json",
  ]) {
    assert.equal(classify(path).repo_lint, "true", path);
  }
  for (const path of [
    "crates/rom-weaver-core/src/lib.rs",
    "packages/rom-weaver-webapp/src/index.tsx",
    "install.ps1",
    ".github/cli-platforms.json",
  ]) {
    assert.equal(classify(path).repo_lint, "false", path);
  }
  for (const path of ["README.md", "docs/development/ci.md", ".github/ISSUE_TEMPLATE/bug.md"]) {
    assert.equal(classify(path).repo_lint, "true", path);
  }
});
test("native package changes build every CLI platform", () => {
  // The shared build action is a composite action, so it also selects the
  // plumbing lint; the target list beside it is data nothing lints.
  for (const [path, repoLint] of [
    ["packages/rom-weaver-cli-platforms/linux-arm64-musl/package.json", "false"],
    ["scripts/verify-cli-platform.mjs", "true"],
    [".github/cli-platforms.json", "false"],
    [".github/actions/build-cli-platform/action.yml", "true"],
  ]) {
    assert.deepEqual(
      classify(path),
      {
        rust: "true",
        rust_lint: "true",
        fuzz: "false",
        emulator_runtime: "false",
        webapp: "true",
        webapp_browser: "true",
        webkit_e2e: "true",
        lighthouse: "true",
        wasm_runtime: "false",
        security: "false",
        docker_cli: "false",
        docker_webapp: "false",
        docker_cli_arm64: "false",
        docker_webapp_arm64: "false",
        docker_prebuilt: "true",
        repo_lint: repoLint,
        full: "false",
      },
      path,
    );
  }
});

test("the hack link seed selects the script tests that compare it with the built data", () => {
  // The webapp static job runs the root script tests.
  assert.equal(classify("data/rom-hack-links-seed.json").webapp, "true");
});

test("identify data build scripts select the stacks that run them", () => {
  // These are cache-key inputs for the identify-data action, so editing
  // one forces a cache miss and makes every job using that action rebuild
  // the packs from source.
  for (const path of [
    "data/rom-hack-links.json",
    "scripts/build-identify-index.mjs",
    "scripts/ensure-identify-data.mjs",
  ]) {
    assert.deepEqual(
      classify(path),
      {
        rust: "true",
        rust_lint: "true",
        fuzz: "false",
        emulator_runtime: "false",
        webapp: "true",
        webapp_browser: "true",
        webkit_e2e: "true",
        lighthouse: "true",
        wasm_runtime: "false",
        security: "false",
        docker_cli: "false",
        docker_webapp: "false",
        docker_cli_arm64: "false",
        docker_webapp_arm64: "false",
        docker_prebuilt: "true",
        repo_lint: "true",
        full: "false",
      },
      path,
    );
  }
});

test("dependency and CI changes select their broader checks", () => {
  assert.deepEqual(classify("Cargo.lock"), {
    rust: "true",
    rust_lint: "true",
    fuzz: "false",
    emulator_runtime: "false",
    webapp: "true",
    webapp_browser: "true",
    webkit_e2e: "true",
    lighthouse: "true",
    wasm_runtime: "true",
    security: "true",
    docker_cli: "true",
    docker_webapp: "false",
    docker_cli_arm64: "true",
    docker_webapp_arm64: "false",
    docker_prebuilt: "true",
    repo_lint: "false",
    full: "false",
  });
  for (const path of [".github/workflows/ci.yml", "scripts/ci/mise-disable-tools.mjs"]) {
    assert.deepEqual(
      classify(path),
      {
        rust: "true",
        rust_lint: "true",
        fuzz: "true",
        emulator_runtime: "true",
        webapp: "true",
        webapp_browser: "true",
        webkit_e2e: "true",
        lighthouse: "true",
        wasm_runtime: "true",
        security: "true",
        docker_cli: "true",
        docker_webapp: "true",
        docker_cli_arm64: "true",
        docker_webapp_arm64: "true",
        docker_prebuilt: "true",
        repo_lint: "true",
        full: "true",
      },
      path,
    );
  }
});

test("CI helper tests select repo lint without compiled stacks", () => {
  for (const path of [
    "scripts/ci/deploy-pages.test.mjs",
    "scripts/ci/deployment-status.test.mjs",
    "scripts/ci/docker-matrix.test.mjs",
  ]) {
    assert.deepEqual(classify(path), REPO_LINT_ONLY, path);
  }
});

test("deployment and cleanup helpers select repo lint without compiled stacks", () => {
  for (const path of [
    "scripts/ci/cache-cleanup.mjs",
    "scripts/ci/cleanup-preview-deployments.sh",
    "scripts/ci/deploy-pages.mjs",
    "scripts/ci/deployment-status.mjs",
    "scripts/ci/ensure-cloudflare-assets-cache-rule.mjs",
    "scripts/ci/ensure-cloudflare-pages-project.mjs",
    "scripts/ci/github-api.mjs",
  ]) {
    assert.deepEqual(
      classifyFor("pull_request", path),
      { ...REPO_LINT_ONLY, lighthouse: "false" },
      path,
    );
  }
});

test("CI matrix helpers select their consumers", () => {
  assert.deepEqual(classifyFor("pull_request", "scripts/ci/cli-platform-matrix.mjs"), {
    rust: "true",
    rust_lint: "true",
    fuzz: "false",
    emulator_runtime: "false",
    webapp: "false",
    webapp_browser: "false",
    webkit_e2e: "false",
    lighthouse: "false",
    wasm_runtime: "false",
    security: "false",
    docker_cli: "false",
    docker_webapp: "false",
    docker_cli_arm64: "false",
    docker_webapp_arm64: "false",
    docker_prebuilt: "false",
    repo_lint: "true",
    full: "false",
  });
  assert.deepEqual(classifyFor("pull_request", "scripts/ci/docker-matrix.mjs"), {
    rust: "false",
    rust_lint: "false",
    fuzz: "false",
    emulator_runtime: "false",
    webapp: "true",
    webapp_browser: "true",
    webkit_e2e: "false",
    lighthouse: "false",
    wasm_runtime: "false",
    security: "false",
    docker_cli: "true",
    docker_webapp: "true",
    docker_cli_arm64: "true",
    docker_webapp_arm64: "true",
    docker_prebuilt: "true",
    repo_lint: "true",
    full: "false",
  });
});

test("unknown CI helpers stay fail-open", () => {
  const result = classifyFor("pull_request", "scripts/ci/new-helper.mjs");
  for (const [key, value] of Object.entries(result)) assert.equal(value, "true", key);
});

test("selection plumbing stays fail-open", () => {
  for (const path of [
    "scripts/ci/classify-changes.mjs",
    "scripts/ci/classify-workflow.mjs",
    "scripts/ci/install-system-dependencies.mjs",
    "scripts/ci/release-pr.mjs",
    "scripts/ci/select-mise-tools.mjs",
  ]) {
    for (const [key, value] of Object.entries(classify(path))) {
      assert.equal(value, "true", `${path}: ${key}`);
    }
  }
});

test("the dependency policy moved under .config/", () =>
  assert.equal(classify(".config/deny.toml").rust, "true"));

test("alias man page changes run the Rust manifest check", () =>
  assert.equal(classifyFor("pull_request", "packages/rom-weaver-alias/package.json").rust, "true"));

// The release pull request's diff is version strings and a changelog, which
// classifies as documentation - and merging it is what ships. Classifying it
// like any other pull request gave the shipping commit less coverage than the
// commit it was cut from.
const classifyForRef = (headRef, ...paths) =>
  classifyChanges(paths, false, "pull_request", headRef);

test("the release pull request selects every stack", () => {
  const result = classifyForRef(
    `${RELEASE_PR_BRANCH_PREFIX}cli`,
    "CHANGELOG.md",
    "Cargo.toml",
    "package.json",
  );
  for (const [key, value] of Object.entries(result)) {
    assert.equal(value, true, key);
  }
});

// Whatever the component is named, and whatever it happens to touch.
test("the release pull request selects every stack whatever it changed", () => {
  for (const component of ["cli", "webapp", "rom-weaver"]) {
    const result = classifyForRef(`${RELEASE_PR_BRANCH_PREFIX}${component}`, "README.md");
    assert.equal(result.rust, true, component);
    assert.equal(result.docker_webapp_arm64, true, component);
    assert.equal(result.full, true, component);
  }
});

test("an ordinary pull request branch classifies exactly as before", () => {
  for (const headRef of [
    undefined,
    "",
    "feature/release-please",
    // Near misses: a branch that merely mentions the prefix is not the release
    // pull request. Only a prefix match is.
    `wip-${RELEASE_PR_BRANCH_PREFIX}cli`,
    "release-please--branches--next--components--cli",
  ]) {
    for (const path of [
      "README.md",
      "packages/rom-weaver-webapp/src/index.tsx",
      "crates/rom-weaver-containers/src/chd/decode/frames.rs",
    ]) {
      assert.deepEqual(
        classifyChanges([path], false, "pull_request", headRef),
        classifyChanges([path], false, "pull_request"),
        `${String(headRef)} / ${path}`,
      );
    }
  }
});

// The head ref is only ever a pull request's, but nothing stops a caller from
// passing a stale one on another event, and that must not narrow anything.
test("a head ref on a non-pull-request event changes nothing", () => {
  for (const eventName of [undefined, "push", "workflow_dispatch"]) {
    assert.deepEqual(
      classifyChanges(["README.md"], false, eventName, `${RELEASE_PR_BRANCH_PREFIX}cli`),
      classifyChanges(["README.md"], false, eventName),
      String(eventName),
    );
  }
});

test("main pushes keep the full matrix but leave full native coverage and nightly checks to the nightly", () => {
  const release = `${RELEASE_PR_BRANCH_PREFIX}cli`;
  for (const [eventName, headRef, fullMatrix, fullNative, nightlyChecks, qualitySignals] of [
    ["pull_request", "feature/x", false, false, false, false],
    ["pull_request", release, true, true, true, false],
    ["push", undefined, true, false, false, false],
    ["schedule", undefined, true, true, true, true],
    ["workflow_dispatch", undefined, true, true, true, true],
    [undefined, undefined, true, true, true, true],
  ]) {
    assert.deepEqual(
      coverageTiers(eventName, headRef),
      { fullMatrix, fullNative, nightlyChecks, qualitySignals },
      `${eventName} ${headRef}`,
    );
  }
});

test("the nightly keeps only the Rust, emulator runtime, and WebKit selection", () => {
  const everything = classifyChanges([], true, "schedule");
  const nightly = scheduledSelection(everything);
  const kept = new Set(["rust", "rust_lint", "fuzz", "emulator_runtime", "webapp", "webkit_e2e"]);
  for (const key of kept) assert.equal(nightly[key], true, key);
  for (const [key, value] of Object.entries(nightly))
    if (!kept.has(key)) assert.equal(value, false, key);
  const docsOnly = scheduledSelection(
    classifyChanges(["docs/development/ci.md"], false, "schedule"),
  );
  assert.equal(docsOnly.rust, false);
  assert.equal(docsOnly.fuzz, false);
  assert.equal(docsOnly.webapp, false);
  assert.equal(docsOnly.webkit_e2e, false);
  // Main pushes skip WebKit E2E. The nightly runs it for any webapp change. The
  // `webapp` flag makes the `wasm` job build the bundle it reads.
  const webappOnly = scheduledSelection(
    classifyChanges(["packages/rom-weaver-webapp/src/webapp/docs-routing.mjs"], false, "schedule"),
  );
  assert.equal(webappOnly.webkit_e2e, true);
  assert.equal(webappOnly.webapp, true);
  assert.equal(webappOnly.webapp_browser, false);
  assert.equal(webappOnly.lighthouse, false);
  assert.equal(webappOnly.rust, false);
  // A change that selects Rust also selects the fuzz build, because the nightly
  // can be the run that saves the rust-lint cargo cache.
  const rustOnly = scheduledSelection(
    classifyChanges(["crates/rom-weaver-core/src/lib.rs"], false, "schedule"),
  );
  assert.equal(rustOnly.rust_lint, true);
  assert.equal(rustOnly.fuzz, true);
  assert.equal(rustOnly.emulator_runtime, true);
});

test("real lifecycle host helper changes select WASM without selecting unrelated UI", () => {
  for (const file of [
    "lib/input/input-assets.ts",
    "lib/compression/codec-parser.ts",
    "lib/path-utils.ts",
    "webapp/pwa/offline-warmup-client.ts",
    "presentation/localization/catalog.ts",
  ]) {
    assert.equal(
      classifyChanges([`packages/rom-weaver-webapp/src/${file}`], false, "pull_request")
        .wasm_runtime,
      true,
      file,
    );
  }
  assert.equal(
    classifyChanges(
      ["packages/rom-weaver-webapp/src/webapp/components/ThemePicker.tsx"],
      false,
      "pull_request",
    ).wasm_runtime,
    false,
  );
});

test("self-hosting guide changes exercise the documented Docker proxy", () => {
  const result = classifyFor("pull_request", "docs/hosting/self-hosting.md");
  assert.equal(result.webapp, "true");
  assert.equal(result.docker_webapp, "true");
  assert.equal(result.docker_prebuilt, "true");
  assert.equal(result.docker_cli, "false");
});

test("Docker runtime smoke changes select both image builds and the prebuilt bundle", () => {
  const result = classifyFor("pull_request", "scripts/ci/docker-smoke.mjs");
  assert.equal(result.full, "false");
  for (const key of [
    "webapp",
    "docker_cli",
    "docker_webapp",
    "docker_cli_arm64",
    "docker_webapp_arm64",
    "docker_prebuilt",
    "repo_lint",
  ]) {
    assert.equal(result[key], "true", key);
  }
});

const selected = (result) =>
  Object.entries(result)
    .filter(([, value]) => value === true || value === "true")
    .map(([key]) => key)
    .sort();

test("a published-guide-only pull request skips the browser suites, not static or E2E", () => {
  const docs = classifyFor("pull_request", "docs/how-to/apply-rom-patches.md", "README.md");
  assert.equal(docs.webapp, "true");
  assert.equal(docs.webapp_browser, "false");
  // Main and every other event keep the whole stack for the same change.
  for (const eventName of ["push", "workflow_dispatch", undefined])
    assert.equal(
      classifyFor(eventName, "docs/how-to/apply-rom-patches.md").webapp_browser,
      "true",
      String(eventName),
    );
  for (const extra of [
    "docs/screenshots/apply-page-desktop-dark.webp",
    "docs/samples/compressed-disc/01-first.bps",
    "packages/rom-weaver-webapp/src/webapp/docs-routing.mjs",
    "crates/rom-weaver-core/src/lib.rs",
  ]) {
    const result = classifyFor("pull_request", "docs/how-to/apply-rom-patches.md", extra);
    assert.equal(result.webapp_browser, "true", extra);
  }
});

test("a pull request runs WebKit E2E only for WebKit-specific webapp changes", () => {
  const otherInputs = [
    "packages/rom-weaver-webapp/tests/browser/identify-workflow.browser.test.js",
    "packages/rom-weaver-webapp/tests/unit/docs-a11y-fixture.test.ts",
    "packages/rom-weaver-webapp/vitest.browser.config.mjs",
    "packages/rom-weaver-webapp/src/webapp/docs-routing.mjs",
    "packages/rom-weaver-webapp/scripts/run-webapp-e2e.test.mjs",
    "packages/rom-weaver-webapp/tests/wasm/stored-zip-fixture.mjs",
    "tests/fixtures/vcdiff/secondary-source.bin",
    "crates/rom-weaver-core/src/lib.rs",
  ];
  for (const path of otherInputs) {
    const result = classifyFor("pull_request", path);
    assert.equal(result.webapp_browser, "true", path);
    assert.equal(result.webkit_e2e, "false", path);
    // The nightly, manual runs, and an absent event keep WebKit for the same change.
    for (const eventName of ["schedule", "workflow_dispatch", undefined])
      assert.equal(classifyFor(eventName, path).webkit_e2e, "true", `${eventName} ${path}`);
    // A push to main leaves it to the nightly.
    assert.equal(classifyFor("push", path).webkit_e2e, "false", `push ${path}`);
  }
  // These inputs bring WebKit back on a pull request: the OPFS runtime, browser
  // storage, the WebKit shim, the E2E runner, and the Playwright pin.
  for (const extra of [
    "packages/rom-weaver-webapp/src/wasm/browser-opfs-mount.ts",
    "packages/rom-weaver-webapp/src/wasm/opfs-directory-cache.ts",
    "packages/rom-weaver-webapp/src/wasm/rom-weaver-browser-opfs-api.ts",
    "packages/rom-weaver-webapp/src/wasm/kept-rom-file-worker.ts",
    "packages/rom-weaver-webapp/src/wasm/workers/browser-opfs-proxy-worker.ts",
    "packages/rom-weaver-webapp/src/workers/storage/browser-opfs-staging.worker.ts",
    "packages/rom-weaver-webapp/src/workers/protocol/browser-opfs-worker-client.ts",
    "packages/rom-weaver-webapp/src/workers/protocol/opfs-path.ts",
    "packages/rom-weaver-webapp/src/storage/browser/kept-roms.ts",
    "packages/rom-weaver-webapp/src/platform/shared/webkit-runtime.ts",
    "packages/rom-weaver-webapp/scripts/run-webapp-e2e.mjs",
    "packages/rom-weaver-webapp/package.json",
    "packages/rom-weaver-webapp/package-lock.json",
  ]) {
    assert.equal(classifyFor("pull_request", extra).webkit_e2e, "true", extra);
    assert.equal(classifyFor("pull_request", ...otherInputs, extra).webkit_e2e, "true", extra);
  }
});

test("webapp assets stored under docs/ build the webapp", () => {
  for (const path of [
    "docs/screenshots/apply-page-desktop-dark.avif",
    "docs/samples/compressed-disc/practice-disc.chd",
    "docs/rom-weaver-weave-v2.schema.json",
  ]) {
    const result = classifyFor("pull_request", path);
    assert.equal(result.webapp, "true", path);
    assert.equal(result.webapp_browser, "true", path);
  }
});

test("files Rust tests read outside crates/ select Rust", () => {
  for (const path of [
    "tests/fixtures/vcdiff/secondary-source.bin",
    // cli_smoke compares its `extract --split-bin` paragraph with --help.
    "docs/reference/cli.md",
  ]) {
    assert.equal(classifyFor("pull_request", path).rust, "true", path);
  }
});

test("fuzz targets select only the Rust lint job and its fuzz build", () => {
  for (const path of ["fuzz/fuzz_targets/ips_apply.rs", "fuzz/Cargo.toml", "fuzz/Cargo.lock"]) {
    assert.deepEqual(selected(classifyFor("pull_request", path)), ["fuzz", "rust_lint"], path);
  }
  assert.equal(classifyFor("pull_request", "crates/rom-weaver-core/src/lib.rs").fuzz, "false");
});

test("design notes select the webapp checks that run brand:check", () =>
  assert.equal(classifyFor("pull_request", "design/icon-masters/README.md").webapp, "true"));

test("crate prose selects Rust without the WASM module or webapp", () => {
  for (const path of [
    "crates/rom-weaver-cli/README.md",
    "crates/rom-weaver-core/src/save/schema/catalog/README.md",
  ]) {
    assert.deepEqual(
      selected(classifyFor("pull_request", path)),
      ["repo_lint", "rust", "rust_lint"],
      path,
    );
  }
  // Attribution text and vendored trees keep the module selection.
  for (const path of [
    "crates/rom-weaver-containers/src/nod/LICENSE-MIT",
    "crates/rom-weaver-containers/libarchive/vendor/libarchive/README.md",
  ]) {
    assert.equal(classifyFor("pull_request", path).wasm_runtime, "true", path);
  }
});

test("leaf root scripts select repo lint alone, build scripts keep the webapp", () => {
  for (const name of ROOT_LEAF_SCRIPTS) {
    for (const path of [`scripts/${name}.mjs`, `scripts/${name}.test.mjs`]) {
      assert.deepEqual(selected(classifyFor("pull_request", path)), ["repo_lint"], path);
    }
  }
  for (const path of [
    // These need the webapp's oxc-parser, which repo-lint does not install.
    "scripts/quality-architecture.mjs",
    "scripts/quality-guardrails.mjs",
    // Imported by builds.
    "scripts/dedupe-tree.mjs",
    "scripts/identify-pack-groups.mjs",
    "scripts/run-main.mjs",
    "scripts/warn-only.mjs",
    "scripts/cargo-target-dir.mjs",
    "scripts/lefthook-install.mjs",
  ]) {
    assert.equal(classifyFor("pull_request", path).webapp, "true", path);
  }
});

test("an emulator runtime workflow edit selects a job that runs its script test", () => {
  assert.equal(classifyFor("pull_request", ".github/workflows/emulator-runtime.yml").repo_lint, "true");
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const command = workflow.match(/- name: CI script tests\n(?: {8}(?!run:).*\n)*? {8}run: (.*)\n/u)[1];
  assert.ok(command.split(" ").includes("scripts/emulator-runtime.test.mjs"));
});

test("repo-lint runs the test of every leaf root script", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const step = workflow.match(/- name: Leaf script tests\n {8}run: >-\n((?: {10}\S.*\n)+)/u)[1];
  const files = step.trim().split(/\s+/u).slice(2);
  const expected = ROOT_LEAF_SCRIPTS.map((name) => `scripts/${name}.test.mjs`).filter((path) =>
    existsSync(new URL(`../../${path}`, import.meta.url)),
  );
  assert.deepEqual(files, expected);
});

test("release-time CI helpers select repo lint without compiled stacks", () => {
  for (const path of [
    "scripts/ci/cla-gate.mjs",
    "scripts/ci/docker-tag-policy.mjs",
    "scripts/ci/npm-publish-package.mjs",
    "scripts/ci/publication-freshness.mjs",
    "scripts/ci/publish-apply-video.mjs",
    "scripts/ci/purge-cloudflare-pages-cache.mjs",
    // No ordinary pull request job runs them: the schedule, release pull requests (which select
    // every stack), a manual dispatch, or default-branch code on workflow_run.
    "scripts/ci/nightly-alert.mjs",
    "scripts/ci/parity-cli-key.mjs",
    "scripts/ci/rerun-infra-failures.mjs",
    // Release workflow only.
    "scripts/ci/semver-plan.mjs",
  ]) {
    assert.deepEqual(selected(classifyFor("pull_request", path)), ["repo_lint"], path);
  }
  // No tests of their own, so they stay fail-open.
  for (const path of ["scripts/ci/resolve-wasm-run.mjs", "scripts/ci/run-install-method.mjs"])
    assert.equal(classifyFor("pull_request", path).full, "true", path);
  // These decide what a pull request runs or how its gate judges it, so they stay fail-open too.
  for (const path of [
    "scripts/ci/prior-green-run.mjs",
    "scripts/ci/assert-jobs.mjs",
    "scripts/ci/assert-job-groups.mjs",
    "scripts/ci/assert-webkit-jobs.mjs",
  ])
    assert.equal(classifyFor("pull_request", path).full, "true", path);
});

// Lint-only selection trusts the helper's own tests, which repo-lint runs.
// Entries that were already lint-only before this check, without a sibling test:
const UNTESTED_LINT_ONLY = new Set([
  // Exercised against a local HTTP server by the cla-gate and deployment-status tests. Its
  // importer prior-green-run.mjs stays fail-open, but the `changes` job runs that on every pull
  // request whatever the selection, so the full matrix would not test it further.
  "scripts/ci/github-api.mjs",
  // Run by the deploy-webapp-pages action in the non-gating `deploy` job.
  "scripts/ci/ensure-cloudflare-pages-project.mjs",
  // Run by the non-gating preview cleanup job.
  "scripts/ci/cleanup-preview-deployments.sh",
]);
test("every lint-only CI helper exists and has its own tests", () => {
  for (const path of REPO_LINT_CI_HELPERS) {
    assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), `${path} does not exist`);
    if (UNTESTED_LINT_ONLY.has(path)) continue;
    assert.match(path, /\.mjs$/u, `${path} needs a test convention before it can be lint-only`);
    const tests = path.replace(/\.mjs$/u, ".test.mjs");
    assert.ok(existsSync(new URL(`../../${tests}`, import.meta.url)), `${path} has no ${tests}`);
  }
});

test("pull requests run Lighthouse only when the audited bundle can change", () => {
  for (const path of [
    "packages/rom-weaver-webapp/src/webapp/app.tsx",
    "packages/rom-weaver-webapp/src/presentation/localization/locales/de.ts",
    "packages/rom-weaver-webapp/scripts/vite-config/static-assets.mjs",
    "packages/rom-weaver-webapp/performance-budgets.json",
    "packages/rom-weaver-webapp/package-lock.json",
    "crates/rom-weaver-core/src/lib.rs",
    "scripts/wasm/build-app.mjs",
    "scripts/dedupe-tree.mjs",
    "design/icon-masters/README.md",
    "Cargo.lock",
    "package-lock.json",
    // Fail open on CI and classifier changes.
    ".github/workflows/ci.yml",
    "scripts/ci/classify-changes.mjs",
  ]) {
    assert.equal(classifyFor("pull_request", path).lighthouse, "true", path);
  }
  for (const path of [
    "docs/how-to/apply-rom-patches.md",
    "README.md",
    "packages/rom-weaver-webapp/tests/browser/accessibility.browser.test.js",
    "packages/rom-weaver-webapp/tests/fixtures/archives/multi-rom.zip",
    "packages/rom-weaver-webapp/scripts/run-e2e.test.mjs",
    "crates/rom-weaver-cli/tests/cli_smoke/apply.rs",
    "crates/rom-weaver-cli/README.md",
    "scripts/wasm/build-app.test.mjs",
    "scripts/quality-mutation.mjs",
    "tests/fixtures/vcdiff/secondary-source.bin",
  ]) {
    assert.equal(classifyFor("pull_request", path).lighthouse, "false", path);
  }
  for (const eventName of ["push", "workflow_dispatch", undefined])
    assert.equal(classifyFor(eventName, "README.md").lighthouse, "true", String(eventName));
  assert.equal(
    classifyChanges(["README.md"], false, "pull_request", `${RELEASE_PR_BRANCH_PREFIX}cli`)
      .lighthouse,
    true,
  );
});

// Narrowing by "both diffs select the job" is only sound when a flag selected
// by the union of two path sets is selected by one of them. `docker_prebuilt`
// is the known exception and has its own rule in `narrowSelection`.
test("every flag but docker_prebuilt is a union over paths", () => {
  const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 64 << 20 })
    .split("\n")
    .filter(Boolean);
  let seed = 20260101;
  const next = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
  const pick = () => Array.from({ length: 1 + next(4) }, () => tracked[next(tracked.length)]);
  for (let trial = 0; trial < 3000; trial += 1) {
    const left = pick();
    const right = pick();
    const both = classifyChanges([...left, ...right], false, "pull_request");
    const a = classifyChanges(left, false, "pull_request");
    const b = classifyChanges(right, false, "pull_request");
    for (const key of Object.keys(both)) {
      if (key === "docker_prebuilt") continue;
      assert.equal(both[key], a[key] || b[key], `${key}: ${[...left, ...right].join(", ")}`);
    }
  }
});

test("a later push touching only half of the prebuilt Docker rule still runs it", () => {
  const whole = classifyChanges(
    ["packages/rom-weaver-webapp/src/a.ts", ".github/actions/docker-build-arch/action.yml"],
    false,
    "pull_request",
  );
  assert.equal(whole.docker_prebuilt, true);
  const since = classifyChanges(
    [".github/actions/docker-build-arch/action.yml"],
    false,
    "pull_request",
  );
  assert.equal(since.docker_prebuilt, false);
  assert.equal(narrowSelection(whole, since).docker_prebuilt, true);
});

test("narrowing never selects a job the pull request diff did not", () => {
  const whole = classifyChanges(["CHANGELOG.md"], false, "pull_request");
  const since = classifyChanges(["crates/rom-weaver-core/src/lib.rs"], false, "pull_request");
  for (const [key, value] of Object.entries(narrowSelection(whole, since))) {
    if (!whole[key]) assert.equal(value, false, key);
  }
});

test("a job runs when both diffs select it", () => {
  const rust = classifyChanges(["crates/rom-weaver-core/src/lib.rs"], false, "pull_request");
  assert.equal(narrowSelection(rust, rust).rust, true);
});

test("the emulator runtime workflow selects its own job and repo lint, not every stack", () => {
  const result = classify(".github/workflows/emulator-runtime.yml");
  assert.equal(result.emulator_runtime, "true");
  assert.equal(result.repo_lint, "true");
  for (const key of ["full", "rust", "webapp", "docker_cli", "docker_webapp", "security"]) {
    assert.equal(result[key], "false", key);
  }
});

test("files only the CLI platform builds read select those builds", () => {
  for (const path of ["Cross.toml", "scripts/install-jwasm.sh"]) {
    assert.equal(classifyFor("pull_request", path).rust, "true", path);
  }
});
