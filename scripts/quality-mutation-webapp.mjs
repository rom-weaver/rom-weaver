#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ROTATION_WEEKS } from "./quality-deep-plan.mjs";
import { runMain } from "./run-main.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE = "packages/rom-weaver-webapp";
// The layers that read, change, and store files. Components are covered by the browser suites.
const LAYERS = ["lib", "platform", "storage", "wasm", "workers"];
// Leave 30 minutes before the 360-minute CI shard timeout for setup and upload.
const SUBPROCESS_TIMEOUT_MS = 330 * 60 * 1000;

export function isMutatedSource(file) {
  return (
    file.endsWith(".ts") && !file.endsWith(".d.ts") && !file.startsWith("src/wasm/generated/")
  );
}

const pathHash = (file) => createHash("sha256").update(file).digest().readUInt32BE(0);

/**
 * Files of shard `i/n`. A file's path alone picks its week of the rotation, so an edit
 * never moves it to a week that has passed. That week's shards then share its files by size.
 */
export function selectShard(files, shard) {
  if (!/^(?:0|[1-9]\d*)\/[1-9]\d*$/u.test(shard)) throw new Error("Mutation shard must be i/n");
  const [index, count] = shard.split("/").map(Number);
  if (index >= count) throw new Error("Mutation shard index exceeds shard count");
  const weeks = Math.min(ROTATION_WEEKS, count);
  const week = index % weeks;
  const groups = Array.from({ length: Math.ceil((count - week) / weeks) }, () => ({
    files: [],
    size: 0,
  }));
  const ordered = files
    .filter(({ file }) => pathHash(file) % weeks === week)
    .sort((a, b) => b.size - a.size || (a.file < b.file ? -1 : 1));
  for (const { file, size } of ordered) {
    const smallest = groups.reduce((best, group) => (group.size < best.size ? group : best));
    smallest.files.push(file);
    smallest.size += size;
  }
  return groups[Math.floor(index / weeks)].files.sort();
}

export function webappMutationSummary(report) {
  if (!report.files) throw new Error("Missing mutation outcomes");
  const counts = { caught: 0, surviving: 0, timeouts: 0, unviable: 0, baselineFailures: 0 };
  // No unit test reaches a NoCoverage mutant, so it survives like any other.
  const categories = {
    Killed: "caught",
    RuntimeError: "unviable",
    CompileError: "unviable",
    Survived: "surviving",
    NoCoverage: "surviving",
    Timeout: "timeouts",
  };
  const survivors = [];
  let notRun = 0;
  let noCoverage = 0;
  for (const [file, { mutants }] of Object.entries(report.files)) {
    for (const mutant of mutants) {
      if (mutant.status === "Ignored") {
        notRun++;
        continue;
      }
      const category = categories[mutant.status];
      if (!category) throw new Error(`Unknown mutation outcome: ${mutant.status}`);
      counts[category]++;
      if (mutant.status === "NoCoverage") noCoverage++;
      if (category === "surviving" || category === "timeouts") {
        const { line, column } = mutant.location.start;
        survivors.push({
          outcome: mutant.status,
          mutant: {
            name: `${PACKAGE}/${file}:${line}:${column}: ${mutant.mutatorName} to ${mutant.replacement}`,
            file: `${PACKAGE}/${file}`,
            line,
          },
        });
      }
    }
  }
  return {
    tool: `stryker ${report.framework?.version ?? "unknown"}`,
    ...counts,
    noCoverage,
    equivalent: 0,
    exclusions: `${notRun} mutants in module-level code not run; components, generated code and declarations out of scope`,
    survivors,
  };
}

export function sourceFiles(packageDir) {
  return LAYERS.flatMap((layer) =>
    fs
      .readdirSync(path.join(packageDir, "src", layer), { recursive: true })
      .map((name) => `src/${layer}/${String(name).split(path.sep).join("/")}`),
  )
    .filter(isMutatedSource)
    .map((file) => ({ file, size: fs.statSync(path.join(packageDir, file)).size }));
}

export function runWebappMutation(argv, { run = spawnSync, root = ROOT, env = process.env } = {}) {
  const packageDir = path.join(root, PACKAGE);
  const files = selectShard(sourceFiles(packageDir), argv[0] ?? "0/1");
  if (!files.length) throw new Error("Mutation shard selected no files");
  const output = path.join(root, ".agent/quality-mutation");
  const report = path.join(output, "stryker.json");
  fs.mkdirSync(output, { recursive: true });
  // Stale results MUST never provide evidence for a failed new invocation.
  fs.rmSync(report, { force: true });
  fs.rmSync(path.join(output, "summary.json"), { force: true });
  const result = run(
    process.execPath,
    [
      "mutation/node_modules/@stryker-mutator/core/bin/stryker.js",
      "run",
      "mutation/stryker.config.mjs",
      "--concurrency",
      env.QUALITY_MUTATION_JOBS ?? "2",
      "--mutate",
      files.join(","),
    ],
    { cwd: packageDir, stdio: "inherit", env, timeout: SUBPROCESS_TIMEOUT_MS },
  );
  if (result.error || result.signal || result.status === null) {
    throw new Error(
      `Mutation subprocess failed: ${result.error?.message ?? result.signal ?? "no exit status"}`,
    );
  }
  if (!fs.existsSync(report))
    throw new Error(
      "Mutation run produced no outcomes; setup/build failure is not a caught mutation",
    );
  const summary = webappMutationSummary(JSON.parse(fs.readFileSync(report, "utf8")));
  fs.writeFileSync(path.join(output, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  const { survivors, ...totals } = summary;
  console.log(JSON.stringify(totals, null, 2));
  for (const { outcome, mutant } of survivors) console.log(`${outcome}: ${mutant.name}`);
  if (summary.timeouts || summary.surviving) return 1;
  if (result.status !== 0) return result.status;
  if (summary.caught === 0) {
    console.log("No caught mutants; this run provides no mutation evidence.");
    return 1;
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  runMain(() => runWebappMutation(process.argv.slice(2)));
