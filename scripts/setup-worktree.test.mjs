import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { IDENTIFY_DATA_DIR } from "./ensure-identify-data.mjs";
import { createWasmSourceFingerprint } from "./wasm/wasm-source-fingerprint.mjs";
import { copyIdentifyData, copyWasmArtifacts, generateHookInputs, HOOK_CARGO_PRIMES, HOOK_INPUT_SCRIPTS, primeHookTargets, shouldPrime } from "./setup-worktree.mjs";

const hook = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../.config/lefthook.yml"), "utf8");

// A warm-up built with different flags than the hook uses is a different Cargo
// fingerprint, so it warms nothing and the drift is invisible - the hook just
// quietly goes back to building from scratch. Pin both halves to the hook file.
for (const prime of HOOK_CARGO_PRIMES) {
  const line = hook.split("\n").find((candidate) => candidate.includes(`mise run ${prime.task}`));
  test(`${prime.task} is primed into the target dir and mise environment the hook uses`, () => {
    assert.ok(line, `no lefthook command runs \`mise run ${prime.task}\``);
    assert.match(line, new RegExp(`CARGO_TARGET_DIR=${prime.targetDir}\\b`));
    assert.match(line, /env -u __MISE_DIFF/);
    assert.match(line, /\bMISE_ENV=hook\b/);
  });
  test(`${prime.task} is primed with the rustflags the hook uses`, () => {
    const hookFlags = /RUSTFLAGS="\$\{RUSTFLAGS:-\} ([^"]*)"/.exec(line ?? "")?.[1] ?? "";
    assert.equal(prime.rustflags, hookFlags);
  });
}

// An unprimed hook check makes a new worktree's first Rust commit a cold build.
test("every Cargo check in the pre-commit hook is primed", () => {
  const hookChecks = [...hook.matchAll(/CARGO_TARGET_DIR=(\S+)[^\n]*mise run (\S+)/g)].map(([, targetDir, task]) => ({ task, targetDir }));
  assert.ok(hookChecks.length > 0, "no hook command sets CARGO_TARGET_DIR before `mise run`");
  for (const check of hookChecks)
    assert.ok(
      HOOK_CARGO_PRIMES.some((prime) => prime.task === check.task && prime.targetDir === check.targetDir),
      `${check.task} in ${check.targetDir} is not primed`,
    );
});

test("worktree primes do not restore an activated mise environment", () => {
  const source = primeHookTargets.toString();
  assert.match(source, /delete env\.__MISE_DIFF/);
});

// A prime without incremental state makes the first Rust commit rebuild every crate.
test("worktree primes build incrementally like every primed hook command", async (t) => {
  const inherited = { MISE_ENV: process.env.MISE_ENV, __MISE_DIFF: process.env.__MISE_DIFF };
  t.after(() => {
    for (const [name, value] of Object.entries(inherited)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.MISE_ENV = "ci";
  process.env.__MISE_DIFF = "activated";
  const envs = [];
  await primeHookTargets("/repo", HOOK_CARGO_PRIMES, (_command, _args, options, callback) => {
    envs.push(options.env);
    callback(null);
    return {};
  });
  assert.equal(envs.length, HOOK_CARGO_PRIMES.length);
  for (const env of envs) {
    assert.equal(env.MISE_ENV, "hook");
    assert.equal("__MISE_DIFF" in env, false);
  }
});

// A RUSTFLAGS override replaces the configured [target.*] rustflags rather than
// extending them, so a hook that sets it drops the threaded-WASM target features
// and checks a configuration nobody ships. Lint flags belong in .cargo/config.toml.
test("no hook cargo command overrides RUSTFLAGS", () => {
  const offenders = hook.split("\n").filter((line) => line.includes("RUSTFLAGS") && !line.trimStart().startsWith("#"));
  assert.deepEqual(offenders, []);
});

test("a prime that cannot run is advisory, not fatal", async () => {
  await primeHookTargets(process.cwd(), [{ task: "no-such-task-9f3d", targetDir: "target/none", rustflags: "" }]);
});

test("branch checkouts prime and detached review checkouts skip unless forced", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "setup-worktree-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { env, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  assert.equal(shouldPrime(repo, []), true, "an unborn branch is still a branch");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "base");
  assert.equal(shouldPrime(repo, []), true);
  assert.equal(shouldPrime(repo, ["--no-prime"]), false);
  git("checkout", "-q", "--detach");
  assert.equal(shouldPrime(repo, []), false);
  assert.equal(shouldPrime(repo, ["--prime"]), true);
});

// The react-types and react-knip hooks fail in a fresh worktree unless the ignored
// Lingui catalogs and generated channel icons exist, so setup must produce them.
test("setup generates the webapp hook inputs from scripts the webapp defines", () => {
  const webapp = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../packages/rom-weaver-webapp/package.json"), "utf8"));
  for (const script of HOOK_INPUT_SCRIPTS) assert.ok(webapp.scripts[script], `webapp has no ${script} script`);
  const calls = [];
  generateHookInputs("/repo", (command, args) => calls.push([command, ...args]));
  assert.deepEqual(calls, [
    ["npm", "run", "i18n:compile", "--prefix", join("/repo", "packages/rom-weaver-webapp")],
    ["npm", "run", "icons:channels", "--prefix", join("/repo", "packages/rom-weaver-webapp")],
  ]);
});

test("setup copies the main checkout's identify data that the webapp Vite config reads", (t) => {
  const mainRoot = mkdtempSync(join(tmpdir(), "setup-worktree-main-"));
  const root = mkdtempSync(join(tmpdir(), "setup-worktree-root-"));
  t.after(() => {
    rmSync(mainRoot, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const write = (checkout, name, text) => {
    mkdirSync(join(checkout, IDENTIFY_DATA_DIR), { recursive: true });
    writeFileSync(join(checkout, IDENTIFY_DATA_DIR, name), text);
  };
  const read = (name) => readFileSync(join(root, IDENTIFY_DATA_DIR, name), "utf8");
  // Stands in for hasCurrentData so the test needs no real packs.
  const isCurrent = (dir) => existsSync(join(dir, "index.json")) && readFileSync(join(dir, "index.json"), "utf8") === "current";

  assert.doesNotThrow(() => copyIdentifyData(mainRoot, root, isCurrent), "missing identify data is advisory");
  assert.equal(existsSync(join(root, IDENTIFY_DATA_DIR)), false);

  write(mainRoot, "index.json", "{}");
  copyIdentifyData(mainRoot, root);
  assert.equal(existsSync(join(root, IDENTIFY_DATA_DIR)), false, "data that fails the real pin check is not copied");

  write(mainRoot, "index.json", "current");
  write(mainRoot, "nes.pack.br", "pack");
  write(root, "index.json", "stale");
  write(root, "old.pack.br", "old");
  copyIdentifyData(mainRoot, root, isCurrent);
  assert.equal(read("index.json"), "current");
  assert.equal(read("nes.pack.br"), "pack");
  assert.equal(existsSync(join(root, IDENTIFY_DATA_DIR, "old.pack.br")), false, "stale worktree data is replaced, not merged");

  write(mainRoot, "nes.pack.br", "older");
  copyIdentifyData(mainRoot, root, isCurrent);
  assert.equal(read("nes.pack.br"), "pack", "current worktree data is never overwritten");
});

test("setup never labels a copied WASM module with a fingerprint its build did not record", (t) => {
  const mainRoot = mkdtempSync(join(tmpdir(), "setup-worktree-main-"));
  const root = mkdtempSync(join(tmpdir(), "setup-worktree-root-"));
  t.after(() => {
    rmSync(mainRoot, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const wasmDir = "packages/rom-weaver-webapp/src/wasm";
  const fingerprintFile = "rom-weaver-app.wasm.source.sha256";
  for (const checkout of [mainRoot, root]) {
    mkdirSync(join(checkout, wasmDir), { recursive: true });
    mkdirSync(join(checkout, ".cargo"));
    mkdirSync(join(checkout, ".config"));
    for (const file of ["Cargo.lock", "Cargo.toml", ".cargo/config.toml", ".config/mise.toml"]) writeFileSync(join(checkout, file), "");
  }
  const read = (name) => readFileSync(join(root, wasmDir, name), "utf8");
  const leftovers = [fingerprintFile, "rom-weaver-app.wasm.prod.sha256", "rom-weaver-app.wasm.br"];
  const setupOutput = () => {
    const stdout = t.mock.method(process.stdout, "write", () => true);
    try {
      copyWasmArtifacts(mainRoot, root);
      return stdout.mock.calls.map((call) => call.arguments[0]).join("");
    } finally {
      stdout.mock.restore();
    }
  };

  writeFileSync(join(root, wasmDir, "rom-weaver-app.wasm"), "own");
  for (const file of leftovers) writeFileSync(join(root, wasmDir, file), "own");
  setupOutput();
  assert.equal(read(fingerprintFile), "own", "nothing to copy leaves the worktree's module and its fingerprint");

  writeFileSync(join(mainRoot, wasmDir, "rom-weaver-app.wasm"), "main");
  writeFileSync(join(mainRoot, wasmDir, "rom-weaver-save.wasm"), "main");
  writeFileSync(join(mainRoot, wasmDir, "rom-weaver-zstd.wasm"), "main");
  assert.match(setupOutput(), /mise run build-wasm-fast/);
  assert.equal(read("rom-weaver-app.wasm"), "main");
  assert.equal(read("rom-weaver-save.wasm"), "main");
  for (const file of leftovers) assert.equal(existsSync(join(root, wasmDir, file)), false, `${file} describes the replaced module`);

  const current = createWasmSourceFingerprint(root);
  writeFileSync(join(mainRoot, wasmDir, fingerprintFile), current);
  assert.doesNotMatch(setupOutput(), /mise run build-wasm-fast/);
  assert.equal(read(fingerprintFile), current);
});

// Icon generation launches Chromium; a missing browser must not strand the checkout.
test("a failing hook input script does not stop setup", () => {
  const calls = [];
  assert.doesNotThrow(() =>
    generateHookInputs("/repo", (_command, args) => {
      calls.push(args[1]);
      throw new Error("Executable doesn't exist");
    }),
  );
  assert.deepEqual(calls, ["i18n:compile", "icons:channels"]);
});
