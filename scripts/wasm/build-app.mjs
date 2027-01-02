#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, chmodSync, constants, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { cargoTargetDir } from "../cargo-target-dir.mjs";
import { brotliCompressFile } from "./brotli-compress.mjs";
import { buildZstd } from "./build-zstd.mjs";
import { restoreWasmArtifacts, storeWasmArtifacts, wasmArtifactCacheKey, wasmArtifactCacheRoot } from "./wasm-artifact-cache.mjs";
import { createCargoConfigSnapshot, createWasmSourceFingerprint, readWasmSourceFile, recordedSourceFingerprint, shouldBuildWasm, wasmSourceFiles, wasmSourcesModifiedSince } from "./wasm-source-fingerprint.mjs";
import { splitSavePart } from "./split-save-part.mjs";
import { WASM_APP_MODULE, WASM_MODULES, WASM_SAVE_PART, WASM_ZSTD_MODULE, wasmModuleFiles } from "./wasm-modules.mjs";
import { createWasmProdFingerprint } from "./wasm-prod-fingerprint.mjs";

export const parseMode = (value = "dev") => {
  if (value !== "dev" && value !== "fast" && value !== "prod") throw new Error("usage: node scripts/wasm/build-app.mjs [dev|fast|prod]");
  return value;
};

const run = (command, args, options = {}) => execFileSync(command, args, { stdio: "inherit", ...options });
// Both streams, as the shell's `$(tool --version 2>&1)` captured. Today's
// wasm-opt and llvm-strip print to stdout, but a version string that moved to
// stderr would drop out of the fingerprint silently - and a fingerprint that
// ignores a toolchain upgrade serves a stale artifact from the cache.
function toolVersion(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.error) throw new Error(`missing command: ${command} (${result.error.message})`);
  return `${result.stdout || ""}${result.stderr || ""}`.trim();
}
// `-x`, not `-e`: a WASI_CLANG that exists without the executable bit fails
// later inside cargo, as a compiler error with no mention of the toolchain.
const existsExecutable = (file) => {
  if (!file) return false;
  if (file.includes("/")) {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return spawnSync(file, ["--version"], { stdio: "ignore" }).status === 0;
};

// `--zero-filled-memory` asserts the imported memory arrives zeroed, so
// wasm-opt MAY drop data segments that only write zeros. The module imports
// its memory, so the guarantee comes from the host, not the wasm spec: the
// browser runtime creates a fresh WebAssembly.Memory per run
// (createSharedThreadMemory in browser-opfs-runner.ts). Reusing a memory
// across runs would break this flag's assumption.
export const WASM_OPT_ARGS = [
  "-O3",
  // The split below picks functions by name, so the names stay until it strips them.
  "--debuginfo",
  "--strip-dwarf",
  "--zero-filled-memory",
  "--enable-bulk-memory",
  "--enable-bulk-memory-opt",
  "--enable-mutable-globals",
  "--enable-nontrapping-float-to-int",
  "--enable-sign-ext",
  "--enable-reference-types",
  "--enable-simd",
  "--enable-threads",
];

const fileDigest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const SPLIT_SCRIPT = fileURLToPath(new URL("./split-save-part.mjs", import.meta.url));

// A development build needs no Binaryen, so it stays in one piece. Its save part is a module with nothing in it.
const EMPTY_WASM = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

const WASM_FEATURE_ARGS = WASM_OPT_ARGS.filter((arg) => arg.startsWith("--enable-"));

export function productionFingerprint({ builtArtifact, buildScript, quality, wasmOptVersion, wasmOptArgs, stripVersion, brotliVersion }) {
  return createWasmProdFingerprint({
    artifactPath: builtArtifact,
    buildScriptPath: buildScript,
    brotliQuality: quality,
    wasmOptVersion,
    wasmOptArgs,
    stripVersion,
    brotliVersion,
  });
}

export function shouldReuseProductionArtifact({ artifact, brotliArtifactOk, fingerprintFile, wantedFingerprint, wantBrotli, force }) {
  return !force && existsSync(artifact) && brotliArtifactOk === wantBrotli && existsSync(fingerprintFile) && readFileSync(fingerprintFile, "utf8").trim() === wantedFingerprint;
}

// Rust embeds absolute dependency and toolchain source paths (panic locations)
// in the module. Fixed prefixes make the bytes independent of the Cargo home and
// toolchain location. Workspace crates already embed relative paths, and a
// checkout-specific flag would change every rustc command line and stop sccache
// from replaying dependencies across worktrees, so the checkout is not remapped.
// Cargo appends --config rustflags to the list in .cargo/config.toml, so
// extraFlags follow the remapping and override earlier flags.
export function targetRustflagsArgs({ cargoHome, sysroot, target, extraFlags = [] }) {
  const flags = [
    [cargoHome, "/cargo"],
    [sysroot, "/rustc-sysroot"],
  ].map(([from, to]) => `--remap-path-prefix=${from}=${to}`);
  return ["--config", `target.${target}.rustflags=${JSON.stringify([...flags, ...extraFlags])}`];
}

const isPinnedWorkspaceFile = (path) => path === "Cargo.toml" || path === "Cargo.lock" || path.startsWith("crates/");

// Deletes stale files, then the directories they empty. A file may then take a removed directory's name.
const removeStaleEntries = (workspaceDir, wanted) => {
  const entries = readdirSync(workspaceDir, { recursive: true, withFileTypes: true });
  const pathOf = (entry) => relative(workspaceDir, join(entry.parentPath, entry.name)).split(sep).join("/");
  for (const entry of entries) if (entry.isFile() && !wanted.has(pathOf(entry))) rmSync(join(workspaceDir, pathOf(entry)));
  // Longest paths first, so each directory is checked after its subdirectories.
  const directories = entries.filter((entry) => entry.isDirectory()).map(pathOf).sort((a, b) => b.length - a.length);
  for (const directory of directories) if (readdirSync(join(workspaceDir, directory)).length === 0) rmdirSync(join(workspaceDir, directory));
};

/**
 * Copies the WASM sources into `workspaceDir` with pinned crate versions (wasm-version-pin.mjs).
 * Deletes copies of files the checkout lacks, and skips unchanged files so Cargo keeps their output.
 */
function syncPinnedWorkspace({ root, workspaceDir }) {
  const files = wasmSourceFiles(root).filter(isPinnedWorkspaceFile);
  // Delete first. Writing first keeps the old name on a case-insensitive filesystem, and the
  // deletion removes it.
  if (existsSync(workspaceDir)) removeStaleEntries(workspaceDir, new Set(files));
  for (const path of files) {
    const target = join(workspaceDir, path);
    const contents = readWasmSourceFile(root, path);
    if (existsSync(target) && readFileSync(target).equals(contents)) continue;
    mkdirSync(dirname(target), { recursive: true });
    // The copy keeps the source's mode, so a read-only source leaves a copy that cannot be overwritten.
    rmSync(target, { force: true });
    writeFileSync(target, contents);
    chmodSync(target, statSync(join(root, path)).mode);
  }
}

// Environment that reaches rustc or the C compilers as flags. Compiler paths
// stay out of the cache key: they differ per checkout, and the wrapper scripts
// they name are part of the source fingerprint.
const BUILD_FLAG_ENV = /^(?:RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_|CARGO_TARGET_WASM32_|(?:(?:HOST|TARGET)_)?C(?:XX)?FLAGS|CC_SHELL_ESCAPED_FLAGS|CRATE_CC_NO_DEFAULTS)/;
export const buildFlagEnv = (env) =>
  JSON.stringify(
    Object.keys(env)
      .filter((name) => BUILD_FLAG_ENV.test(name))
      .sort()
      .map((name) => [name, env[name]]),
  );

// .cargo/config.toml turns on linker-plugin-lto, which runs link-time optimization (LTO) over every crate.
// A later flag overrides it, and RUSTFLAGS would drop the remapping above.
const FAST_RUSTFLAGS = ["-C", "linker-plugin-lto=no"];

// Fast mode writes a quick sidecar, so the webapp build skips its quality-11 compression.
function brotliSettings(mode, env) {
  if (mode === "fast") return { wantBrotli: true, quality: env.BROTLI_QUALITY || "1" };
  return { wantBrotli: mode === "prod" && env.ROM_WEAVER_WASM_NO_BROTLI !== "1", quality: env.BROTLI_QUALITY || "11" };
}

// WASM MUST use the default window: the larger asset window increases this module's transfer size.
function writeBrotliSidecar({ artifact, quality }) {
  const { cached, compressedSize, sourceSize } = brotliCompressFile({
    inputPath: artifact,
    outputPath: `${artifact}.br`,
    quality,
    parameterProfile: "default",
  });
  process.stdout.write(`brotli q${quality}${cached ? " (cached)" : ""}: ${sourceSize} -> ${compressedSize} bytes\n`);
}

const modulePaths = (outDir) => WASM_MODULES.map((name) => join(outDir, name));

const writeBrotliSidecars = ({ artifacts, quality }) => {
  for (const artifact of artifacts) writeBrotliSidecar({ artifact, quality });
};

const removeBrotliSidecars = (outDir) => {
  for (const artifact of modulePaths(outDir)) rmSync(`${artifact}.br`, { force: true });
};

// Any mode may have built the files in outDir. Ones built from the current inputs are as good as a fast build.
const builtFromCurrentInputs = ({ artifact, artifacts, sourceFingerprint }) =>
  !shouldBuildWasm({ artifactExists: artifacts.every((file) => existsSync(file)), recordedFingerprint: recordedSourceFingerprint(artifact), sourceFingerprint });

function keepModulesWithSidecars({ artifacts, fingerprintFile, quality }) {
  for (const artifact of artifacts) {
    process.stdout.write(`kept ${artifact}: already built from the current inputs\n`);
    // A dev module has no sidecar. Without one, the webapp build compresses the module at quality 11.
    if (!existsSync(`${artifact}.br`) && !existsSync(fingerprintFile)) writeBrotliSidecar({ artifact, quality });
  }
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const mode = parseMode(argv[0]);
  const root = env.MISE_PROJECT_ROOT;
  if (!root) throw new Error("MISE_PROJECT_ROOT is required");
  const target = "wasm32-wasip1-threads";
  const outDir = resolve(env.ROM_WEAVER_WASM_OUT_DIR || join(root, "packages/rom-weaver-webapp/src/wasm"));
  const packageDir = join(root, "packages/rom-weaver-webapp/src/wasm");
  const artifacts = modulePaths(outDir);
  const artifact = join(outDir, WASM_APP_MODULE);
  const builtArtifact = join(cargoTargetDir(root, env), target, "wasm-release", "examples", WASM_APP_MODULE);
  const fingerprintFile = `${artifact}.prod.sha256`;
  const sourceFingerprintFile = `${artifact}.source.sha256`;
  const sourcesReadAt = Date.now();
  const sourceFingerprint = createWasmSourceFingerprint(root);
  if (!existsExecutable("cargo")) throw new Error("missing command: cargo");
  if (!existsExecutable(env.WASI_CLANG)) throw new Error(`missing WASI toolchain: ${env.WASI_CLANG} (install WASI SDK)`);
  if (!existsSync(env.WASI_SYSROOT || "")) throw new Error(`missing WASI sysroot: ${env.WASI_SYSROOT}`);
  if (mode === "prod" && !existsExecutable("wasm-opt")) throw new Error("missing command: wasm-opt (install via mise or brew install binaryen)");
  mkdirSync(outDir, { recursive: true });

  const { wantBrotli, quality } = brotliSettings(mode, env);
  const brotliVersion = `node-zlib libbrotli ${process.versions.brotli}`;
  const stripVersion = toolVersion(env.WASI_STRIP, ["--version"]);
  const wasmOptVersion = mode === "prod" ? toolVersion("wasm-opt", ["--version"]) : "";
  const force = env.ROM_WEAVER_WASM_FORCE === "1";
  if (!wantBrotli) removeBrotliSidecars(outDir);
  const cacheFiles = wantBrotli ? [...WASM_MODULES, ...wasmModuleFiles(".br")] : WASM_MODULES;
  const configurationOptions = { root, cwd: process.cwd(), cargoHome: env.CARGO_HOME || join(homedir(), ".cargo"), sinceMs: sourcesReadAt };
  let configuration;
  if (env.ROM_WEAVER_WASM_CACHE !== "0") {
    try {
      configuration = createCargoConfigSnapshot(configurationOptions);
    } catch {
      configuration = undefined;
    }
    if (!configuration?.usable) process.stderr.write("warning: shared WASM cache disabled: could not snapshot Cargo configuration\n");
  }
  // scripts/wasm is part of the source fingerprint, so this script's flags,
  // remapping, and wasm-opt arguments are keyed through it.
  const cache =
    !configuration?.usable
      ? undefined
      : {
          root: wasmArtifactCacheRoot(env),
          key: wasmArtifactCacheKey({
            mode,
            source: sourceFingerprint,
            configuration: configuration.fingerprint,
            rustc: toolVersion("rustc", ["-vV"]),
            clang: toolVersion(env.WASI_CLANG, ["--version"]),
            strip: stripVersion,
            env: buildFlagEnv(env),
            wasmOpt: wasmOptVersion,
            brotli: wantBrotli ? `q${quality} ${brotliVersion}` : "none",
          }),
        };

  const keep = mode === "fast" && !force && builtFromCurrentInputs({ artifact, artifacts, sourceFingerprint });
  // A restore or build stopped halfway leaves a module its recorded inputs do not describe.
  if (!keep) rmSync(sourceFingerprintFile, { force: true });
  if (keep) {
    keepModulesWithSidecars({ artifacts, fingerprintFile, quality });
  } else if (cache && !force && restoreWasmArtifacts({ ...cache, files: cacheFiles, outDir })) {
    // The production fingerprint describes this checkout's Cargo output, which the cached module did not come from.
    rmSync(fingerprintFile, { force: true });
    process.stdout.write(`reused ${mode} WASM for unchanged inputs from ${join(cache.root, cache.key)}\n`);
    writeFileSync(sourceFingerprintFile, `${sourceFingerprint}\n`);
  } else {
    buildArtifact({ mode, root, target, artifact, artifacts, builtArtifact, fingerprintFile, wantBrotli, quality, brotliVersion, stripVersion, wasmOptVersion, force, env });
    settleBuiltModule({ cache, configuration, configurationOptions, root, sourcesReadAt, sourceFingerprint, sourceFingerprintFile, cacheFiles, outDir, force });
  }

  run("node", [join(root, "scripts/gen-third-party-licenses.mjs"), outDir, "--target", "webapp"]);
  if (outDir !== packageDir) run("node", [join(root, "packages/rom-weaver-webapp/scripts/sync-dist.mjs"), outDir]);
  process.stdout.write(`artifacts written to ${outDir} (${cacheFiles.join(", ")})\n`);
}

// An edit during the build reaches Cargo's output, even if reverted before the build ends.
// The fingerprint predates it, so a later build could reuse the module with that edit.
function settleBuiltModule({ cache, configuration, configurationOptions, root, sourcesReadAt, sourceFingerprint, sourceFingerprintFile, cacheFiles, outDir, force }) {
  const sourcesChanged = wasmSourcesModifiedSince(root, sourcesReadAt) || createWasmSourceFingerprint(root) !== sourceFingerprint;
  if (sourcesChanged) rmSync(sourceFingerprintFile, { force: true });
  else writeFileSync(sourceFingerprintFile, `${sourceFingerprint}\n`);
  if (!cache) return;
  let configurationAfter;
  try {
    configurationAfter = createCargoConfigSnapshot(configurationOptions);
  } catch {
    configurationAfter = undefined;
  }
  if (sourcesChanged || !configurationAfter?.usable || configurationAfter.fingerprint !== configuration.fingerprint || configurationAfter.state !== configuration.state || configurationAfter.modified) {
    process.stderr.write("warning: WASM build inputs changed during the build; not caching it\n");
    return;
  }
  try {
    storeWasmArtifacts({ ...cache, files: cacheFiles, sourceDir: outDir, replace: force });
  } catch (error) {
    process.stderr.write(`warning: could not store WASM in ${cache.root} (${error.message})\n`);
  }
}

function writeProductionModules({ artifact, artifacts, savePart, builtArtifact, fingerprintFile, wantBrotli, quality, brotliVersion, stripVersion, wasmOptVersion, force, env }) {
  const fingerprint = productionFingerprint({
    builtArtifact,
    buildScript: fileURLToPath(import.meta.url),
    quality,
    wasmOptVersion,
    // The reuse below also skips the zstd module's sidecar, so a new zstd module counts as a change.
    wasmOptArgs: [...WASM_OPT_ARGS, readFileSync(SPLIT_SCRIPT, "utf8"), fileDigest(join(dirname(artifact), WASM_ZSTD_MODULE))],
    stripVersion,
    brotliVersion,
  });
  const brotliArtifactOk = wantBrotli ? artifacts.every((file) => existsSync(`${file}.br`)) : false;
  if (existsSync(savePart) && shouldReuseProductionArtifact({ artifact, brotliArtifactOk, fingerprintFile, wantedFingerprint: fingerprint, wantBrotli, force })) {
    process.stdout.write("production WASM inputs unchanged; skipping wasm-opt, wasm-split, and brotli\n");
    return;
  }
  rmSync(fingerprintFile, { force: true });
  const optimized = `${artifact}.opt`;
  try {
    run("wasm-opt", [...WASM_OPT_ARGS, "-o", optimized, builtArtifact]);
    splitSavePart({ module: optimized, appModule: artifact, savePart, featureArgs: WASM_FEATURE_ARGS });
  } finally {
    rmSync(optimized, { force: true });
  }
  for (const file of artifacts) run(env.WASI_STRIP, [file]);
  if (wantBrotli) writeBrotliSidecars({ artifacts, quality });
  else
    process.stdout.write(
      "ROM_WEAVER_WASM_NO_BROTLI=1; skipping .br sibling (host compresses on the fly)\n",
    );
  writeFileSync(fingerprintFile, `${fingerprint}\n`);
}

function buildArtifact({ mode, root, target, artifact, artifacts, builtArtifact, fingerprintFile, wantBrotli, quality, brotliVersion, stripVersion, wasmOptVersion, force, env }) {
  process.stdout.write(`building ${target} -> ${artifact}\n`);
  const targetDir = cargoTargetDir(root, env);
  const workspaceDir = join(targetDir, "wasm-workspace");
  syncPinnedWorkspace({ root, workspaceDir });
  const rustflagsArgs = targetRustflagsArgs({
    cargoHome: env.CARGO_HOME || join(homedir(), ".cargo"),
    sysroot: toolVersion("rustc", ["--print", "sysroot"]),
    target,
    extraFlags: mode === "fast" ? FAST_RUSTFLAGS : [],
  });
  // Cargo reads .cargo/config.toml from the working directory, so the build stays in the checkout.
  run("cargo", ["build", "--manifest-path", join(workspaceDir, "Cargo.toml"), "--target-dir", targetDir, "-p", "rom-weaver-cli", "--no-default-features", "--features", "wasm-app", "--example", "rom-weaver-app", "--profile", "wasm-release", "--target", target, ...rustflagsArgs], { cwd: root });

  buildZstd({ root, output: join(dirname(artifact), WASM_ZSTD_MODULE), env });
  const savePart = join(dirname(artifact), WASM_SAVE_PART);
  if (mode === "prod") {
    writeProductionModules({ artifact, artifacts, savePart, builtArtifact, fingerprintFile, wantBrotli, quality, brotliVersion, stripVersion, wasmOptVersion, force, env });
    return;
  }
  rmSync(fingerprintFile, { force: true });
  cpSync(builtArtifact, artifact);
  run(env.WASI_STRIP, [artifact]);
  writeFileSync(savePart, EMPTY_WASM);
  if (wantBrotli) writeBrotliSidecars({ artifacts, quality });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
