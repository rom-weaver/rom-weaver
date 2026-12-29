import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import durations from "./browser-test-durations.json" with { type: "json" };
import storageFreeFiles from "./browser-test-storage-free-files.json" with { type: "json" };
import {
  assertTestFilesSelected,
  canShareProcess,
  didRetryPass,
  didSharedProcessPass,
  discoverTestFiles,
  narrowedRetryArgs,
  orderSlowestFirst,
  planFileOrder,
  planProcesses,
  parseShard,
  resolveConcurrency,
  selectShard,
} from "./run-browser-tests.mjs";

test("WebKit file processes run sequentially by default, including mixed browser selections", () => {
  for (const browser of ["webkit", " WebKit ", "all", "chromium, webkit"]) {
    assert.equal(resolveConcurrency({ ROM_WEAVER_BROWSER: browser }), 1, browser);
  }
});

test("Chromium retains the default parallel file pool", () => {
  for (const environment of [{}, { ROM_WEAVER_BROWSER: "chromium" }]) {
    const concurrency = resolveConcurrency(environment);
    assert.ok(concurrency >= 2 && concurrency <= 6);
  }
});

test("explicit browser file concurrency overrides the engine default", () => {
  assert.equal(resolveConcurrency({ BROWSER_TEST_CONCURRENCY: "3", ROM_WEAVER_BROWSER: "webkit" }), 3);
  assert.equal(resolveConcurrency({ BROWSER_TEST_CONCURRENCY: "0", ROM_WEAVER_BROWSER: "webkit" }), 1);
});

// These fixtures are real temp files padded to a controlled byte size, which
// selectShard weighs by size because their names are not in the durations table.
const makeFixtureFiles = (root, sizes) =>
  sizes.map((size, index) => {
    const file = path.join(root, `fixture-${index}.browser.test.js`);
    fs.writeFileSync(file, "x".repeat(size));
    return file;
  });

test("selectShard: every file lands in exactly one shard across the full range", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-shard-"));
  context.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const files = makeFixtureFiles(root, [500, 10, 300, 1, 200, 900, 50, 700, 20, 400]);

  const total = 3;
  const perShard = Array.from({ length: total }, (_, index) => selectShard(files, { index: index + 1, total }));
  const combined = perShard.flat();

  assert.deepEqual(
    combined.slice().sort((left, right) => Number(left > right) - Number(left < right)),
    files.slice().sort((left, right) => Number(left > right) - Number(left < right)),
    "every file appears, no duplicates",
  );
  assert.equal(new Set(combined).size, files.length, "no file appears in more than one shard");
});

test("selectShard: no shard is empty for a reasonable file count and shard total", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-shard-"));
  context.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const files = makeFixtureFiles(root, [100, 200, 300, 400, 500, 600]);

  const total = 3;
  for (let index = 1; index <= total; index += 1) {
    const shardFiles = selectShard(files, { index, total });
    assert.ok(shardFiles.length > 0, `shard ${index}/${total} must not be empty`);
  }
});

test("selectShard: weights balance roughly across shards with similar-sized files", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-shard-"));
  context.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const files = makeFixtureFiles(root, [100, 110, 90, 105, 95, 100, 100, 90, 110, 95]);

  const total = 2;
  const weightOf = (shardFiles) => shardFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0);
  const weights = Array.from({ length: total }, (_, index) =>
    weightOf(selectShard(files, { index: index + 1, total })),
  );

  const [min, max] = [Math.min(...weights), Math.max(...weights)];
  assert.ok(max - min <= max * 0.25, `shard weights should be close: got ${weights.join(", ")}`);
});

test("selectShard: heavier files spread out rather than piling into one shard", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-shard-"));
  context.after(() => fs.rmSync(root, { force: true, recursive: true }));
  // One huge file plus several small ones: the greedy algorithm should still
  // give every other shard some of the small files rather than leaving them
  // empty because the first shard "used its turn" on the big file.
  const files = makeFixtureFiles(root, [1000, 10, 10, 10, 10, 10]);

  const total = 2;
  const shardOne = selectShard(files, { index: 1, total });
  const shardTwo = selectShard(files, { index: 2, total });

  assert.ok(shardOne.length > 0 && shardTwo.length > 0, "both shards get files");
  assert.equal(shardOne.length + shardTwo.length, files.length);
});

const sortNames = (names) => names.slice().sort((left, right) => Number(left > right) - Number(left < right));
const secondsOf = (recorded, shardFiles) =>
  shardFiles.reduce((sum, file) => sum + (recorded[path.basename(file)] ?? 0), 0);

// Sizes run opposite to the recorded seconds: the slowest file is the smallest.
const durationTable = () => {
  const sizes = {};
  const recorded = {};
  const add = (name, bytes, seconds) => {
    sizes[`/t/${name}`] = bytes;
    recorded[name] = seconds;
  };
  add("slow-tiny.js", 10, 100);
  for (let index = 0; index < 10; index += 1) add(`fast-large-${index}.js`, 5000, 10);
  return { files: Object.keys(sizes), recorded, sizeOf: (file) => sizes[file] ?? 0 };
};

test("selectShard: recorded seconds balance the shards when one file's time dominates", () => {
  const { files, recorded, sizeOf } = durationTable();
  const shards = [1, 2].map((index) => selectShard(files, { index, total: 2 }, recorded, sizeOf));

  assert.deepEqual(
    shards.map((shardFiles) => secondsOf(recorded, shardFiles)),
    [100, 100],
    "the 100 s file alone balances the ten 10 s files",
  );
  assert.deepEqual(shards[0], ["/t/slow-tiny.js"]);
});

test("selectShard: the shards are disjoint and their union is every file", () => {
  const { files, recorded, sizeOf } = durationTable();
  for (const total of [2, 3, 4]) {
    const perShard = Array.from({ length: total }, (_, index) =>
      selectShard(files, { index: index + 1, total }, recorded, sizeOf),
    );
    const combined = perShard.flat();
    assert.equal(new Set(combined).size, combined.length, `${total} shards share no file`);
    assert.deepEqual(sortNames(combined), sortNames(files), `${total} shards cover every file`);
  }
});

test("selectShard: a file missing from the durations table is weighed by size at the recorded ratio", () => {
  // x and y total 150 s over 120 bytes, so 1.25 s per byte; the unrecorded z is then 100 s.
  // A pure size split or a 1 s per byte fallback would each place the files differently.
  const sizes = { "x.js": 100, "y.js": 20, "z.js": 80 };
  const recorded = { "x.js": 50, "y.js": 100 };
  const sizeOf = (file) => sizes[path.basename(file)];
  const files = ["/t/x.js", "/t/y.js", "/t/z.js"];

  assert.deepEqual(selectShard(files, { index: 1, total: 2 }, recorded, sizeOf), ["/t/x.js", "/t/y.js"]);
  assert.deepEqual(selectShard(files, { index: 2, total: 2 }, recorded, sizeOf), ["/t/z.js"]);
});

test("selectShard: an empty durations table falls back to a pure size split", () => {
  const sizes = { "/t/a.js": 90, "/t/b.js": 50, "/t/c.js": 40 };
  const sizeOf = (file) => sizes[file];
  const files = Object.keys(sizes);

  assert.deepEqual(selectShard(files, { index: 1, total: 2 }, {}, sizeOf), ["/t/a.js"]);
  assert.deepEqual(selectShard(files, { index: 2, total: 2 }, {}, sizeOf), ["/t/b.js", "/t/c.js"]);
});

test("selectShard: the split does not depend on input order and repeats exactly", () => {
  const { files, recorded, sizeOf } = durationTable();
  const reversed = files.slice().reverse();
  for (const index of [1, 2, 3]) {
    const shard = { index, total: 3 };
    const first = selectShard(files, shard, recorded, sizeOf);
    assert.deepEqual(selectShard(files, shard, recorded, sizeOf), first, "a repeat call agrees");
    assert.deepEqual(selectShard(reversed, shard, recorded, sizeOf), first, "input order does not matter");
  }
});

test("selectShard: returns all files unchanged when shard is null", () => {
  const files = ["/a/b.js", "/a/c.js"];
  assert.deepEqual(selectShard(files, null), files);
});

test("assertTestFilesSelected: rejects an empty non-list selection", () => {
  assert.throws(
    () => assertTestFilesSelected([], false),
    /No browser test files selected\. Check the requested files or shard range\./u,
  );
});

test("assertTestFilesSelected: permits an empty --list selection", () => {
  assert.doesNotThrow(() => assertTestFilesSelected([], true));
});

test("assertTestFilesSelected: rejects a valid shard larger than the file count", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-shard-"));
  context.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const files = makeFixtureFiles(root, [100, 200]);
  const emptyShard = selectShard(files, { index: 3, total: 3 });

  assert.deepEqual(emptyShard, []);
  assert.throws(() => assertTestFilesSelected(emptyShard, false), /No browser test files selected/u);
  assert.doesNotThrow(() => assertTestFilesSelected(emptyShard, true));
});

test("parseShard: parses valid <index>/<total> specs", () => {
  assert.deepEqual(parseShard("1/2", "--shard"), { index: 1, total: 2 });
  assert.deepEqual(parseShard("2/2", "--shard"), { index: 2, total: 2 });
});

test("parseShard: returns null for an empty spec with no source", () => {
  assert.equal(parseShard("", ""), null);
});

test("parseShard: throws when a source is set but the spec is empty", () => {
  assert.throws(() => parseShard("", "BROWSER_TEST_SHARD"), /Missing BROWSER_TEST_SHARD value/u);
});

test("parseShard: rejects malformed or out-of-range specs", () => {
  assert.throws(() => parseShard("abc", "--shard"), /Invalid --shard value/u);
  assert.throws(() => parseShard("0/2", "--shard"), /Invalid --shard value/u);
  assert.throws(() => parseShard("3/2", "--shard"), /Invalid --shard value/u);
  assert.throws(() => parseShard("2/0", "--shard"), /Invalid --shard value/u);
});

test("discoverTestFiles: returns the requested files unchanged when given any", () => {
  const requested = ["/a/one.browser.test.js"];
  assert.deepEqual(discoverTestFiles(requested), requested);
});

test("discoverTestFiles: real discovery matches what --list would print", () => {
  // Sanity check against the real tests/browser directory: --list prints
  // path.basename(file) for each discovered file, sorted.
  const discovered = discoverTestFiles([]);
  const names = discovered.map((file) => path.basename(file));
  assert.ok(names.includes("webapp.browser.test.js"), "discovery finds the suite");
  assert.deepEqual(names, names.slice().sort(), "discovery is sorted");
  for (const name of names) {
    assert.ok(name.endsWith(".browser.test.js"), `${name} should match the browser test suffix`);
  }
});

test("--list output matches selectShard applied to real discovery", () => {
  const files = discoverTestFiles([]);
  assert.ok(files.length >= 2, "discovery finds enough files to shard");
  const shard = { index: 1, total: 2 };
  const shardOne = selectShard(files, shard);
  const shardTwo = selectShard(files, { index: 2, total: 2 });
  const combinedNames = [...shardOne, ...shardTwo].map((file) => path.basename(file)).sort();
  const allNames = files.map((file) => path.basename(file)).sort();
  assert.deepEqual(combinedNames, allNames);
});

test("orderSlowestFirst: recorded durations beat file size", () => {
  const sizes = { "/t/big-fast.js": 9000, "/t/small-slow.js": 10, "/t/mid.js": 500 };
  const recorded = { "big-fast.js": 2, "small-slow.js": 90, "mid.js": 30 };
  const ordered = orderSlowestFirst(Object.keys(sizes), recorded, (file) => sizes[file] ?? 0);
  assert.deepEqual(ordered, ["/t/small-slow.js", "/t/mid.js", "/t/big-fast.js"]);
});

test("orderSlowestFirst: an unrecorded file is ranked by size at the recorded seconds-per-byte ratio", () => {
  // The recorded files total 100 s over 1000 bytes, so 0.1 s per byte.
  const sizes = { "/a/known-a.js": 400, "/a/known-b.js": 600, "/a/new-big.js": 700, "/a/new-small.js": 50 };
  const recorded = { "known-a.js": 40, "known-b.js": 60 };
  const sizeOf = (file) => sizes[file] ?? 500;
  const ordered = orderSlowestFirst(Object.keys(sizes), recorded, sizeOf);
  assert.deepEqual(ordered, ["/a/new-big.js", "/a/known-b.js", "/a/known-a.js", "/a/new-small.js"]);
});

test("orderSlowestFirst: ties and an empty table fall back to a stable name order", () => {
  const files = ["/t/b.js", "/t/a.js", "/t/c.js"];
  assert.deepEqual(
    orderSlowestFirst(files, { "a.js": 5, "b.js": 5, "c.js": 5 }, () => 1),
    ["/t/a.js", "/t/b.js", "/t/c.js"],
  );
  assert.deepEqual(
    orderSlowestFirst(files, {}, () => 0),
    ["/t/a.js", "/t/b.js", "/t/c.js"],
  );
});

test("orderSlowestFirst: real discovery keeps every file exactly once", () => {
  const files = discoverTestFiles([]);
  assert.ok(files.length > 0, "discovery finds files to order");
  const ordered = orderSlowestFirst(files);
  assert.deepEqual(ordered.slice().sort(), files.slice().sort());
});

test("the recorded browser-test durations are positive seconds", () => {
  for (const [name, seconds] of Object.entries(durations)) {
    assert.ok(name.endsWith(".browser.test.js") && Number.isFinite(seconds) && seconds > 0, name);
  }
});

test("planFileOrder: the quickest recorded file warms up alone and every other file is pooled", () => {
  const files = discoverTestFiles([]);
  const { warmupFile, pooledFiles } = planFileOrder(files);
  const quickest = Math.min(...files.flatMap((file) => durations[path.basename(file)] ?? []));
  assert.equal(durations[path.basename(warmupFile)], quickest);
  assert.equal(pooledFiles.length, files.length - 1);
  assert.deepEqual(
    [warmupFile, ...pooledFiles].sort((left, right) => left.localeCompare(right)),
    files.slice().sort((left, right) => left.localeCompare(right)),
  );
});

test("planFileOrder: a small file that is slow or unrecorded does not warm up", () => {
  const sizes = { "slow-tiny.js": 10, "new-tiny.js": 5, "quick-large.js": 5000, "mid.js": 100 };
  const recorded = { "slow-tiny.js": 40, "quick-large.js": 2, "mid.js": 9 };
  const sizeOf = (file) => sizes[path.basename(file)];
  const files = Object.keys(sizes).map((name) => `/t/${name}`);
  assert.equal(planFileOrder(files, recorded, sizeOf).warmupFile, "/t/quick-large.js");
});

test("planFileOrder: with nothing recorded, the smallest file warms up", () => {
  const sizes = { "/t/large.js": 300, "/t/small.js": 10, "/t/mid.js": 100 };
  const { warmupFile, pooledFiles } = planFileOrder(Object.keys(sizes), {}, (file) => sizes[file]);
  assert.equal(warmupFile, "/t/small.js");
  assert.deepEqual(pooledFiles, ["/t/large.js", "/t/mid.js"]);
});

test("narrowedRetryArgs: reruns only the failed tests, matching the full name Vitest prints", () => {
  const output = [
    " \u001b[31mFAIL\u001b[39m  chromium  tests/browser/a.browser.test.js > Home (cancels) routing [x]",
    " FAIL   chromium  tests/browser/a.browser.test.js > suite > nested test",
    " FAIL   chromium  tests/browser/a.browser.test.js > nested test",
  ].join("\n");
  assert.deepEqual(narrowedRetryArgs(output), [
    "-t",
    "(?:Home \\(cancels\\) routing \\[x\\]|suite > nested test|nested test)",
  ]);
});

test("didRetryPass: every test that failed has to pass, not be skipped", () => {
  const initial = "      Tests  2 failed | 19 passed (21)";
  const retry = (code, tests) => didRetryPass(initial, { code, output: `      Tests  ${tests}` });
  assert.equal(retry(0, "21 skipped (21)"), false);
  assert.equal(retry(0, "1 passed | 20 skipped (21)"), false);
  assert.equal(retry(0, "2 passed | 19 skipped (21)"), true);
  assert.equal(retry(1, "1 failed | 2 passed (21)"), false);
});

test("narrowedRetryArgs: drops the count Vitest adds for repeated errors", () => {
  const output = " FAIL   chromium  tests/browser/a.browser.test.js > suite > slider (2 times)";
  assert.deepEqual(narrowedRetryArgs(output), ["-t", "(?:suite > slider)"]);
});

test("narrowedRetryArgs: falls back to the whole file without a named failure or with a name filter", () => {
  assert.equal(narrowedRetryArgs("Error: [vitest] Browser connection was closed"), null);
  const output = " FAIL   chromium  tests/browser/a.browser.test.js > a test";
  assert.equal(narrowedRetryArgs(output, ["-t", "other"]), null);
  assert.equal(narrowedRetryArgs(output, ["--testNamePattern=other"]), null);
});

test("planProcesses: storage-free files share one process and every file runs once", () => {
  const sizeOf = () => 1;
  const recorded = { "a.js": 9, "b.js": 4, "c.js": 3, "d.js": 6 };
  assert.deepEqual(planProcesses(["a.js", "d.js", "b.js", "c.js"], ["b.js", "c.js"], recorded, sizeOf), [
    ["a.js"],
    ["b.js", "c.js"],
    ["d.js"],
  ]);
});

test("planProcesses: a lone storage-free file keeps its own process", () => {
  assert.deepEqual(
    planProcesses(["a.js", "b.js"], ["b.js"], { "a.js": 2, "b.js": 1 }, () => 1),
    [["a.js"], ["b.js"]],
  );
});

test("canShareProcess: only a plain Chromium run shares a process", () => {
  assert.equal(canShareProcess({}), true);
  assert.equal(canShareProcess({ ROM_WEAVER_BROWSER: "chromium" }), true);
  assert.equal(canShareProcess({ ROM_WEAVER_BROWSER: "webkit" }), false);
  assert.equal(canShareProcess({ ROM_WEAVER_BROWSER: "all" }), false);
  assert.equal(canShareProcess({ ROM_WEAVER_COVERAGE: "1" }), false);
});

test("didSharedProcessPass: needs a clean exit and every file in the summary", () => {
  const output = " Test Files  3 passed (3)\n      Tests  12 passed (12)\n";
  assert.equal(didSharedProcessPass(3, { code: 0, output }), true);
  assert.equal(didSharedProcessPass(4, { code: 0, output }), false);
  assert.equal(didSharedProcessPass(3, { code: 1, output }), false);
  assert.equal(didSharedProcessPass(3, { code: 0, output: "" }), false);
});

// A file in the shared process MUST NOT reach storage or workers through any
// relative import. Otherwise its state could change the next file's result.
const STATEFUL_API =
  /getDirectory\(|navigator\.(?:storage|locks|serviceWorker)|localStorage|sessionStorage|indexedDB|document\.cookie|new (?:Shared)?Worker\(|BroadcastChannel|\bcaches\./;
const RELATIVE_SPECIFIER = /(?:from\s*|import\s*\(\s*|import\s+|new URL\(\s*)["'](\.[^"'?]+)/g;
const TYPE_IMPORT = /import\s+type\s[^;]*;/g;

const listReachableSources = (entry) => {
  const reachable = new Set([entry]);
  for (const file of reachable) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = fs.readFileSync(file, "utf8").replace(TYPE_IMPORT, "");
    for (const [, specifier] of source.matchAll(RELATIVE_SPECIFIER)) {
      const base = path.resolve(path.dirname(file), specifier);
      const resolved = ["", ".ts", ".tsx", ".mjs", ".js"]
        .map((extension) => base + extension)
        .find((candidate) => fs.statSync(candidate, { throwIfNoEntry: false })?.isFile());
      if (resolved) reachable.add(resolved);
    }
  }
  return [...reachable];
};

test("every file in the shared process is free of browser storage and workers", () => {
  const files = new Map(discoverTestFiles([]).map((file) => [path.basename(file), file]));
  for (const name of storageFreeFiles) {
    assert.ok(files.has(name), `${name} is listed but does not exist`);
    const stateful = listReachableSources(files.get(name)).filter((file) =>
      STATEFUL_API.test(fs.readFileSync(file, "utf8")),
    );
    assert.deepEqual(stateful, [], `${name} reaches storage or workers; remove it from the list`);
  }
});

test("the storage-free check finds storage behind imports", () => {
  const appTest = discoverTestFiles([]).find((file) => path.basename(file) === "webapp.browser.test.js");
  assert.ok(listReachableSources(appTest).some((file) => STATEFUL_API.test(fs.readFileSync(file, "utf8"))));
});
