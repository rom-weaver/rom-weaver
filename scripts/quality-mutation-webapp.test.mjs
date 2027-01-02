import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROTATION_WEEKS } from "./quality-deep-plan.mjs";
import {
  isMutatedSource,
  runWebappMutation,
  selectPart,
  selectShard,
  sourceFiles,
  webappMutationSummary,
} from "./quality-mutation-webapp.mjs";

const PACKAGE = "packages/rom-weaver-webapp";
const mutant = (status) => ({
  status,
  mutatorName: "ConditionalExpression",
  replacement: "true",
  location: { start: { line: 7, column: 3 } },
});
const report = (...statuses) => ({
  framework: { name: "StrykerJS", version: "10.2.0" },
  files: { "src/lib/a.ts": { mutants: statuses.map(mutant) } },
});

/** A repository root with two source files. A runner writes `statuses` as its report. */
function fixture(context, statuses, result = { status: 0 }) {
  const scratch = path.resolve(".agent/quality-mutation-webapp-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const root = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const layer of ["lib", "platform", "storage", "wasm", "workers"])
    fs.mkdirSync(path.join(root, PACKAGE, "src", layer), { recursive: true });
  fs.writeFileSync(path.join(root, PACKAGE, "src/lib/a.ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, PACKAGE, "src/lib/a.d.ts"), "export {};\n");
  fs.writeFileSync(path.join(root, PACKAGE, "src/workers/b.ts"), "export const b = 1;\n");
  const calls = [];
  const run = (command, args, options) => {
    calls.push({ args, command, options });
    if (statuses)
      fs.writeFileSync(
        path.join(root, ".agent/quality-mutation/stryker.json"),
        JSON.stringify(report(...statuses)),
      );
    return result;
  };
  return { calls, root, run };
}

test("every shipped source file is mutated once in each rotation", () => {
  const files = sourceFiles(PACKAGE);
  assert.ok(files.length > 200);
  const count = 64;
  const selected = Array.from({ length: count }, (_, index) =>
    selectShard(files, `${index}/${count}`),
  ).flat();
  assert.deepEqual(selected.sort(), files.map(({ file }) => file).sort());
});

test("growing a file never moves it to another week", () => {
  const files = sourceFiles(PACKAGE);
  const week = (list, file) => {
    for (let index = 0; index < 64; index++)
      if (selectShard(list, `${index}/64`).includes(file)) return index % ROTATION_WEEKS;
    return -1;
  };
  for (const { file } of files.slice(0, 5)) {
    const grown = files.map((entry) => (entry.file === file ? { file, size: 9_999_999 } : entry));
    assert.equal(week(grown, file), week(files, file), file);
  }
});

test("invalid shards fail", () => {
  for (const shard of ["64/64", "1", "-1/4", "a/b", "1/0"])
    assert.throws(() => selectShard([], shard), /shard/, shard);
});

test("generated code, declarations and components are not mutated", () => {
  assert.ok(isMutatedSource("src/lib/a.ts"));
  assert.ok(!isMutatedSource("src/lib/a.d.ts"));
  assert.ok(!isMutatedSource("src/lib/a.tsx"));
  assert.ok(!isMutatedSource("src/wasm/generated/a.ts"));
});

test("mutants that no test reaches count as surviving, and skipped ones are reported", () => {
  const summary = webappMutationSummary(
    report("Killed", "Survived", "NoCoverage", "Timeout", "RuntimeError", "Ignored"),
  );
  assert.equal(summary.caught, 1);
  assert.equal(summary.surviving, 2);
  assert.equal(summary.noCoverage, 1);
  assert.equal(summary.timeouts, 1);
  assert.equal(summary.unviable, 1);
  assert.match(summary.exclusions, /^1 ignored mutants not run/);
  assert.deepEqual(
    summary.survivors.map(({ outcome }) => outcome),
    ["Survived", "NoCoverage", "Timeout"],
  );
  assert.equal(
    summary.survivors[0].mutant.name,
    `${PACKAGE}/src/lib/a.ts:7:3: ConditionalExpression to true`,
  );
});

test("unknown or absent outcomes cannot silently count as caught", () => {
  assert.throws(() => webappMutationSummary({}), /Missing/);
  assert.throws(() => webappMutationSummary(report("Pending")), /Unknown/);
});

test("a run mutates only its files and passes only when every mutant is caught", (context) => {
  const caught = fixture(context, ["Killed"]);
  assert.equal(runWebappMutation(["0/1"], caught), 0);
  const [{ args, options }] = caught.calls;
  assert.equal(args[args.indexOf("--mutate") + 1], "src/lib/a.ts,src/workers/b.ts");
  assert.equal(options.cwd, path.join(caught.root, PACKAGE));
  assert.equal(runWebappMutation(["0/1"], fixture(context, ["Killed", "Survived"])), 1);
  assert.equal(runWebappMutation(["0/1"], fixture(context, ["Ignored"])), 1);
  assert.equal(runWebappMutation(["0/1"], fixture(context, ["Killed"], { status: 3 })), 3);
});

test("a sweep that reports gaps passes with them, and still fails without a caught mutant", (context) => {
  const env = { QUALITY_MUTATION_GAPS: "report" };
  const run = (statuses, result) => {
    const options = fixture(context, statuses, result);
    return runWebappMutation(["0/1"], { ...options, env });
  };
  assert.equal(run(["Killed", "Survived", "Timeout", "NoCoverage"]), 0);
  assert.equal(run(["Survived"]), 1);
  assert.equal(run(["Killed", "Survived"], { status: 3 }), 3);
});

test("a run without a fresh report is an error", (context) => {
  const stale = fixture(context, null);
  const output = path.join(stale.root, ".agent/quality-mutation");
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, "stryker.json"), JSON.stringify(report("Killed")));
  assert.throws(() => runWebappMutation(["0/1"], stale), /no outcomes/);
  const killed = fixture(context, ["Killed"], { status: null, signal: "SIGTERM" });
  assert.throws(() => runWebappMutation(["0/1"], killed), /subprocess failed: SIGTERM/);
});

test("the two parts of a shard cover its files once each", () => {
  const files = [
    { file: "src/lib/a.ts", size: 900 },
    { file: "src/lib/b.ts", size: 500 },
    { file: "src/lib/c.ts", size: 450 },
  ];
  assert.deepEqual(selectPart(files, "0/2"), ["src/lib/a.ts"]);
  assert.deepEqual(selectPart(files, "1/2"), ["src/lib/b.ts", "src/lib/c.ts"]);
  assert.deepEqual(selectPart(files.slice(0, 1), "1/2"), []);
});
