#!/usr/bin/env node

// Run each browser-test file in its own Vitest process and origin. Sharing one
// origin leaks OPFS state between files and can hang Vitest at file boundaries.
// Files that cannot reach browser storage or workers share one process instead.
// Retry failures once alone to distinguish CPU-contention flakes from failures:
// the failed tests first, then the whole file when that does not pass.
//
// Usage:
//   node scripts/run-browser-tests.mjs [file ...] [summary-preserving vitest flags ...]
//   node scripts/run-browser-tests.mjs --shard=1/2        # run one half of the files
//   node scripts/run-browser-tests.mjs --shard=1/2 --list # print that half, run nothing
//   BROWSER_TEST_CONCURRENCY=3 node scripts/run-browser-tests.mjs
//   BROWSER_TEST_SHARD=2/2 node scripts/run-browser-tests.mjs
//   ROM_WEAVER_BROWSER=webkit node scripts/run-browser-tests.mjs

import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import durations from "./browser-test-durations.json" with { type: "json" };
import storageFreeFiles from "./browser-test-storage-free-files.json" with { type: "json" };
import { generateIconAssets } from "./generated-icon-assets.mjs";
import { mapConcurrently } from "./map-concurrently.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_DIR = path.join(ROOT_DIR, "tests", "browser");
const CONFIG_PATH = path.join(ROOT_DIR, "vitest.browser.config.mjs");
const VITEST_BIN = path.join(ROOT_DIR, "node_modules", ".bin", "vitest");
const TEST_FILE_SUFFIX = ".browser.test.js";
// Vite's dependency-optimizer cache, shared by every Vitest process. Concurrent
// cold starts race on renaming its `deps` dir, which corrupts the cache for
// every later process (even serial retries) until it is removed.
const VITEST_CACHE_DIR = path.join(ROOT_DIR, "node_modules", ".vite", "vitest");
const COVERAGE_ROOT = path.resolve(ROOT_DIR, "..", "..", "dist", "coverage", "react-browser");
// Vitest's summary line ("  Tests  1 failed | 9 passed (10)"), not the
// "⎯ Failed Tests 2 ⎯" section banner - hence the line-start + digit anchors.
const TESTS_LINE_REGEX = /^\s*Tests\s+(\d.*?)\s*$/gm;
const TEST_FILES_LINE_REGEX = /^\s*Test Files\s+(\d.*?)\s*$/gm;
// Vitest colourises the summary when it detects CI, wrapping the line in escape
// sequences that defeat the anchors above. Strip them before matching or every
// passing file reports "no test summary". Built with RegExp rather than a
// literal because no-control-regex rejects an escape character in the source.
const ANSI_ESCAPE_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const fileSize = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

// A shared process that runs this long is stuck; its files then run alone.
const SHARED_PROCESS_TIMEOUT_MS = 180_000;

// Eight file processes caused contention retries on a 16-core host.
const MAX_DEFAULT_CONCURRENCY = 6;

export const resolveConcurrency = (environment = process.env) => {
  const raw = environment.BROWSER_TEST_CONCURRENCY;
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const browsers = (environment.ROM_WEAVER_BROWSER || "chromium").toLowerCase().split(",");
  if (browsers.some((browser) => ["webkit", "all"].includes(browser.trim()))) return 1;
  const cores = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  return Math.max(2, Math.min(MAX_DEFAULT_CONCURRENCY, cores));
};

// Runner-owned flags, pulled out before the vitest passthrough split so they
// are never mistaken for a vitest flag (vitest has its own `--shard`, which
// splits differently and would silently double-shard if it ever saw ours).
const extractRunnerFlags = (argv) => {
  let shardSpec = process.env.BROWSER_TEST_SHARD || "";
  let shardSource = shardSpec ? "BROWSER_TEST_SHARD" : "";
  let listOnly = false;
  const rest = [];
  const queue = [...argv];
  while (queue.length) {
    const entry = queue.shift();
    if (entry === "--list") {
      listOnly = true;
    } else if (entry.startsWith("--shard=")) {
      shardSpec = entry.slice("--shard=".length);
      shardSource = "--shard";
    } else if (entry === "--shard") {
      shardSpec = queue.shift() ?? "";
      shardSource = "--shard";
    } else {
      rest.push(entry);
    }
  }
  return { listOnly, shard: parseShard(shardSpec, shardSource), rest };
};

// "<index>/<total>", 1-based. Anything else is a typo that would otherwise run
// the wrong subset - or the whole suite twice - so it has to be fatal.
export const parseShard = (spec, source) => {
  if (!spec) {
    if (source) throw new Error(`Missing ${source} value: expected <index>/<total> (e.g. 1/2)`);
    return null;
  }
  const match = /^(\d+)\/(\d+)$/.exec(spec.trim());
  const index = match ? Number(match[1]) : 0;
  const total = match ? Number(match[2]) : 0;
  if (!match || total < 1 || index < 1 || index > total) {
    throw new Error(`Invalid ${source} value "${spec}": expected <index>/<total> with 1 <= index <= total (e.g. 1/2)`);
  }
  return { index, total };
};

// A file's expected seconds: its recorded duration, else its size at the
// seconds-per-byte ratio of the recorded files (1 when nothing is recorded, so
// a split still weighs by bytes). A path that does not exist and has no recorded
// duration weighs 0; Vitest reports it instead of a stat stack trace.
const makeSecondsEstimator = (recorded, sizeOf) => {
  const knownNames = Object.keys(recorded);
  const knownBytes = knownNames.reduce((sum, name) => sum + sizeOf(path.join(TEST_DIR, name)), 0);
  const knownSeconds = knownNames.reduce((sum, name) => sum + recorded[name], 0);
  const secondsPerByte = knownBytes && knownSeconds ? knownSeconds / knownBytes : 1;
  return (file) => recorded[path.basename(file)] ?? sizeOf(file) * secondsPerByte;
};

// Greedy longest-processing-time: hand each file, slowest first, to whichever
// shard is currently lightest by expected seconds. Size alone left the shards
// with equal bytes but 644 s against 539 s of recorded work, because per-file
// time varies far more than per-file size. Every leg checks out the same commit
// and runs this same function on it, so the legs stay disjoint and exhaustive.
export const selectShard = (files, shard, recorded = durations, sizeOf = fileSize) => {
  if (!shard) return files;
  const estimate = makeSecondsEstimator(recorded, sizeOf);
  const weighed = files
    .map((file) => ({ file, weight: estimate(file) }))
    .sort((left, right) => right.weight - left.weight || left.file.localeCompare(right.file));
  const buckets = Array.from({ length: shard.total }, () => ({ files: [], weight: 0 }));
  for (const { file, weight } of weighed) {
    const target = buckets.reduce((lightest, bucket) => (bucket.weight < lightest.weight ? bucket : lightest));
    target.files.push(file);
    target.weight += weight;
  }
  return buckets[shard.index - 1].files.sort((left, right) => Number(left > right) - Number(left < right));
};

// Files that start last set the finish time, so the slowest go first.
// A recorded duration sets the order; a file without one is estimated from its size.
export const orderSlowestFirst = (files, recorded = durations, sizeOf = fileSize) => {
  const estimate = makeSecondsEstimator(recorded, sizeOf);
  return files
    .map((file) => ({ file, seconds: estimate(file) }))
    .sort((left, right) => right.seconds - left.seconds || left.file.localeCompare(right.file))
    .map(({ file }) => file);
};

// One file runs alone first while the pool waits, so it is the one with the shortest
// recorded duration. A small file can still be slow. With nothing recorded, the
// smallest file runs. The rest start slowest first.
export const planFileOrder = (files, recorded = durations, sizeOf = fileSize) => {
  const timed = files.filter((file) => recorded[path.basename(file)] !== undefined);
  const costOf = timed.length ? (file) => recorded[path.basename(file)] : sizeOf;
  const candidates = timed.length ? timed : files;
  const warmupFile = candidates.reduce((best, file) => (costOf(file) < costOf(best) ? file : best));
  const rest = files.filter((file) => file !== warmupFile);
  return { warmupFile, pooledFiles: orderSlowestFirst(rest, recorded, sizeOf) };
};

// Splits the pool into the files each Vitest process runs. Storage-free files
// share one process, which saves a Vitest and Chrome start per file. The shared
// process keeps its place in the slowest-first order by its total seconds.
export const planProcesses = (files, storageFree = storageFreeFiles, recorded = durations, sizeOf = fileSize) => {
  const estimate = makeSecondsEstimator(recorded, sizeOf);
  const names = new Set(storageFree);
  const shared = files.filter((file) => names.has(path.basename(file)));
  if (shared.length < 2) return files.map((file) => [file]);
  const processes = [shared, ...files.filter((file) => !names.has(path.basename(file))).map((file) => [file])];
  return processes
    .map((group) => ({ group, seconds: group.reduce((sum, file) => sum + estimate(file), 0) }))
    .sort((left, right) => right.seconds - left.seconds)
    .map(({ group }) => group);
};

// WebKit runs one file at a time on its own profile, and coverage writes one
// report directory per file, so neither shares a process.
export const canShareProcess = (environment = process.env) =>
  (environment.ROM_WEAVER_BROWSER || "chromium").trim().toLowerCase() === "chromium" &&
  environment.ROM_WEAVER_COVERAGE !== "1";

const partitionRunnerArgs = (argv) => {
  const files = [];
  const vitestArgs = [];
  for (const entry of argv) {
    const resolved = path.resolve(process.cwd(), entry);
    const relativeToTests = path.relative(TEST_DIR, resolved);
    const isBrowserTestPath =
      relativeToTests === "" || (!relativeToTests.startsWith(`..${path.sep}`) && relativeToTests !== "..");
    if (isBrowserTestPath && (entry.endsWith(TEST_FILE_SUFFIX) || fs.existsSync(resolved))) {
      files.push(resolved);
    } else {
      vitestArgs.push(entry);
    }
  }
  return { files, vitestArgs };
};

const assertSummaryPreservingArgs = (vitestArgs) => {
  const unsupported = vitestArgs.find(
    (entry) =>
      entry === "--help" ||
      entry === "-h" ||
      entry === "--version" ||
      entry === "-v" ||
      entry === "--reporter" ||
      entry.startsWith("--reporter="),
  );
  if (unsupported) {
    throw new Error(`Unsupported browser-test runner flag: ${unsupported} (the default Vitest summary is required)`);
  }
};

export const discoverTestFiles = (requestedFiles) => {
  if (requestedFiles.length) return requestedFiles;
  return fs
    .readdirSync(TEST_DIR)
    .filter((name) => name.endsWith(TEST_FILE_SUFFIX))
    .sort()
    .map((name) => path.join(TEST_DIR, name));
};

export const assertTestFilesSelected = (files, listOnly) => {
  if (listOnly || files.length) return;
  throw new Error("No browser test files selected. Check the requested files or shard range.");
};

const runVitest = (files, vitestArgs, { env: extraEnv = {}, timeout } = {}) =>
  new Promise((resolve) => {
    const env =
      process.env.ROM_WEAVER_COVERAGE === "1"
        ? {
            ...process.env,
            ROM_WEAVER_COVERAGE_DIR: path.join(COVERAGE_ROOT, path.basename(files[0], TEST_FILE_SUFFIX)),
            ROM_WEAVER_COVERAGE_SHARD: "1",
            ...extraEnv,
          }
        : { ...process.env, ...extraEnv };
    const child = childProcess.spawn(VITEST_BIN, ["--config", CONFIG_PATH, "run", ...files, ...vitestArgs], {
      cwd: ROOT_DIR,
      env,
      timeout,
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", (error) => {
      resolve({ code: 1, output: `${output}\n${String(error)}` });
    });
    child.on("close", (code) => {
      const exitCode = code ?? 1;
      const missingTestSummary = exitCode === 0 && summarizeOutput(output) === "no test summary";
      resolve({
        code: missingTestSummary ? 1 : exitCode,
        output: missingTestSummary
          ? `${output.trimEnd()}\nVitest exited successfully without reporting a test summary.`
          : output,
      });
    });
  });

// Vitest prints one "FAIL  <project>  <file> > <suite> > <test>" line per failed test.
const FAILED_TEST_LINE_REGEX = /^\s*FAIL\s+\S+\s+\S+\s+>\s+(.+?)\s*$/gm;
// Vitest adds this to the line when one test fails with the same error several times.
const REPEATED_ERROR_SUFFIX_REGEX = / \(\d+ times\)$/;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A retry that reruns only the tests that failed costs seconds; rerunning the
// whole file costs its full duration. Returns the extra Vitest args for that
// narrowed run, or null when it cannot be built (no named failure, such as a
// crashed browser, or the caller already passed a name filter).
export const narrowedRetryArgs = (output, vitestArgs = []) => {
  if (vitestArgs.some((entry) => entry === "-t" || entry.startsWith("--testNamePattern"))) return null;
  const names = new Set(
    [...output.replace(ANSI_ESCAPE_REGEX, "").matchAll(FAILED_TEST_LINE_REGEX)].map((match) =>
      // Vitest matches the pattern against the same " > " joined name it prints.
      escapeRegExp(match[1].replace(REPEATED_ERROR_SUFFIX_REGEX, "")),
    ),
  );
  return names.size ? ["-t", `(?:${[...names].join("|")})`] : null;
};

const lastSummaryLine = (output, regex) =>
  [...output.replace(ANSI_ESCAPE_REGEX, "").matchAll(regex)].at(-1)?.[1].replace(/\s+/g, " ").trim();

const summarizeOutput = (output) => lastSummaryLine(output, TESTS_LINE_REGEX) ?? "no test summary";

// A shared process passes only when every file it was given ran and passed.
export const didSharedProcessPass = (fileCount, { code, output }) =>
  code === 0 && lastSummaryLine(output, TEST_FILES_LINE_REGEX) === `${fileCount} passed (${fileCount})`;

const countTests = (output, outcome) =>
  Number(summarizeOutput(output).match(new RegExp(`(\\d+) ${outcome}\\b`))?.[1] ?? 0);

// A name filter that misses a failed test still exits 0 with that test skipped,
// so the retry must pass at least as many tests as failed.
export const didRetryPass = (initialOutput, { code, output }) =>
  code === 0 && countTests(output, "passed") >= Math.max(1, countTests(initialOutput, "failed"));

// Retry only the failed tests when they can be named, and the whole file otherwise.
const retryFile = async (file, initialOutput, vitestArgs, runFile) => {
  const narrowed = narrowedRetryArgs(initialOutput, vitestArgs);
  if (narrowed) {
    // A narrowed pass is real evidence; a narrowed failure falls through to
    // the whole file, so a test that needs its neighbours is never lost.
    const result = await runFile(file, [...vitestArgs, ...narrowed]);
    const passed = didRetryPass(initialOutput, result);
    process.stdout.write(`  ${passed ? "PASS" : "FAIL"} (failed tests only)  ${path.basename(file)}\n`);
    if (passed) return result;
  }
  return runFile(file, vitestArgs);
};

export const main = async () => {
  const { listOnly, shard, rest } = extractRunnerFlags(process.argv.slice(2));
  const { files: requestedFiles, vitestArgs } = partitionRunnerArgs(rest);
  assertSummaryPreservingArgs(vitestArgs);
  // Sharding applies to whatever set was selected, explicit list included, so
  // `--shard` composes with a hand-picked subset instead of overriding it.
  const files = selectShard(discoverTestFiles(requestedFiles), shard);
  assertTestFilesSelected(files, listOnly);
  if (listOnly) {
    for (const file of files) process.stdout.write(`${path.basename(file)}\n`);
    return;
  }
  generateIconAssets();
  if (process.env.ROM_WEAVER_COVERAGE === "1") {
    fs.rmSync(COVERAGE_ROOT, { force: true, recursive: true });
  }
  const concurrency = resolveConcurrency();
  const browser = process.env.ROM_WEAVER_BROWSER || "chromium";
  const startedAt = Date.now();
  const shardLabel = shard ? `, shard ${shard.index}/${shard.total}` : "";
  process.stdout.write(
    `Running ${files.length} browser test files (${browser}, concurrency ${concurrency}${shardLabel})\n\n`,
  );

  const results = new Map();
  const recordResult = (runFiles, result) => {
    for (const file of runFiles) results.set(file, result);
    const names = runFiles.map((file) => path.basename(file)).join(", ");
    const status = result.code === 0 ? "PASS" : "FAIL";
    process.stdout.write(`  ${status}  ${names}  -  ${summarizeOutput(result.output)}\n`);
  };

  // Run a quick file alone so the optimizer cache is warm before the pool
  // starts concurrent Vitest processes against it. The optimizer scans every
  // test file whichever one runs, so a quick file warms it just as well.
  const { warmupFile, pooledFiles } = planFileOrder(files);
  const warmup = await runVitest([warmupFile], vitestArgs);
  recordResult([warmupFile], warmup);
  // The first process also compiled the locale catalogs. Compiling them again in
  // every process costs a Node start each and rewrites files the others read.
  const env = warmup.code === 0 ? { ROM_WEAVER_LINGUI_CATALOGS_COMPILED: "1" } : {};
  const runFile = (file, args) => runVitest([file], args, { env });
  const runProcess = async (runFiles) => {
    if (runFiles.length > 1) {
      const result = await runVitest(runFiles, [...vitestArgs, "--no-file-parallelism"], {
        env,
        timeout: SHARED_PROCESS_TIMEOUT_MS,
      });
      if (didSharedProcessPass(runFiles.length, result)) {
        recordResult(runFiles, result);
        return;
      }
      process.stdout.write("\n──── shared process failed, so its files run alone ────\n");
      process.stdout.write(`${result.output.trimEnd()}\n\n`);
    }
    for (const file of runFiles) recordResult([file], await runFile(file, vitestArgs));
  };
  const processes = canShareProcess() ? planProcesses(pooledFiles) : pooledFiles.map((file) => [file]);
  await mapConcurrently(processes, concurrency, runProcess);

  // Retry failures once, serially with no neighbours, to absorb contention flakes.
  const initialFailures = files.filter((file) => results.get(file)?.code !== 0);
  if (initialFailures.length) {
    // A cache corrupted by the pool would fail every retry too; rebuild it.
    fs.rmSync(VITEST_CACHE_DIR, { force: true, recursive: true });
    process.stdout.write(`\nRetrying ${initialFailures.length} failed file(s) in isolation…\n`);
    for (const file of initialFailures) {
      process.stdout.write(`\n──── initial ${path.basename(file)} failure ────\n`);
      process.stdout.write(results.get(file).output.trimEnd());
      process.stdout.write("\n");
      const name = path.basename(file);
      const result = await retryFile(file, results.get(file).output, vitestArgs, runFile);
      results.set(file, result);
      const status = result.code === 0 ? "PASS (recovered)" : "FAIL";
      process.stdout.write(`  ${status}  ${name}  -  ${summarizeOutput(result.output)}\n`);
    }
  }

  const failures = files.filter((file) => results.get(file)?.code !== 0);
  const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  process.stdout.write(`\n${files.length - failures.length}/${files.length} files passed in ${elapsedSeconds}s\n`);

  if (failures.length) {
    process.stdout.write(`\n${failures.length} file(s) failed:\n`);
    for (const file of failures) {
      process.stdout.write(`\n──── ${path.basename(file)} ────\n`);
      process.stdout.write(results.get(file).output.trimEnd());
      process.stdout.write("\n");
    }
    process.exitCode = 1;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${String(error?.stack || error)}\n`);
    process.exitCode = 1;
  });
}
