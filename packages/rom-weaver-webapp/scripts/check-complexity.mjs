#!/usr/bin/env node
// Cognitive-complexity ratchet for `src/`.
//
// Biome's `noExcessiveCognitiveComplexity` is a warning, and `lint:code:biome`
// hides warnings. Functions already over the limit are recorded in
// `complexity-baseline.json`, one list of scores per file. The check fails when a
// file has more functions over the limit than recorded. It also fails on a higher score.
//
// Biome reports a position, not a function name, so scores compare per file,
// highest first. One function can get worse unnoticed. That needs a higher-scoring
// one in its file to improve at least as much.
//
// Record the current scores with `npm run lint:complexity -- --update`.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "complexity-baseline.json");
const RULE = "complexity/noExcessiveCognitiveComplexity";

/** Turn Biome's JSON report into `{ file: [score, ...] }`, highest score first. */
export const collectScores = (report) => {
  const { changed, unchanged, diagnosticsNotPrinted } = report.summary;
  if (changed + unchanged === 0) throw new Error("Biome checked no files");
  if (diagnosticsNotPrinted > 0) throw new Error(`Biome left out ${diagnosticsNotPrinted} diagnostic(s)`);

  const scores = {};
  for (const { category, message, location } of report.diagnostics) {
    const score = /complexity of (\d+)/u.exec(message)?.[1];
    if (category !== `lint/${RULE}` || !score || !location?.path) {
      throw new Error(`Unexpected Biome diagnostic (${category}): ${message}`);
    }
    const file = location.path.replaceAll("\\", "/");
    scores[file] ??= [];
    scores[file].push(Number(score));
  }
  for (const list of Object.values(scores)) list.sort((a, b) => b - a);
  return scores;
};

/** `failures` are new or worse scores; `improved` are files whose baseline can be tightened. */
export const compareScores = (current, baseline) => {
  const failures = [];
  const improved = [];
  for (const file of [...new Set([...Object.keys(current), ...Object.keys(baseline)])].sort()) {
    const now = current[file] ?? [];
    const before = baseline[file] ?? [];
    if (now.length > before.length || now.some((score, index) => score > before[index])) {
      failures.push(`${file}: scores ${now.join(", ")}; baseline ${before.join(", ") || "none"}`);
    } else if (now.length < before.length || now.some((score, index) => score < before[index])) {
      improved.push(file);
    }
  }
  return { failures, improved };
};

/** One line per file, so a baseline change reads as a change to that file. */
export const formatBaseline = (scores) => {
  const lines = Object.keys(scores)
    .sort()
    .map((file) => `  ${JSON.stringify(file)}: [${scores[file].join(", ")}]`);
  return `{\n${lines.join(",\n")}\n}\n`;
};

const runBiome = () => {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  const args = [biome, "lint", "src", `--only=${RULE}`, "--reporter=json", "--max-diagnostics=none"];
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Biome exited with ${result.status}:\n${result.stderr}`);
  return JSON.parse(result.stdout);
};

export const main = (argv = process.argv.slice(2)) => {
  const current = collectScores(runBiome());
  if (argv.includes("--update")) {
    writeFileSync(BASELINE, formatBaseline(current));
    console.log(`Complexity baseline written for ${Object.keys(current).length} file(s).`);
    return;
  }

  const { failures, improved } = compareScores(current, JSON.parse(readFileSync(BASELINE, "utf8")));
  if (failures.length) {
    console.error("Complexity check failed (new or more complex functions):");
    for (const failure of failures) console.error(`- ${failure}`);
    console.error("Split the function. For moved code, run `npm run lint:complexity -- --update` and review the diff.");
    process.exit(1);
  }

  const tighten = improved.length ? ` ${improved.length} file(s) improved; run with --update to keep the gain.` : "";
  console.log(`Complexity check passed.${tighten}`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
