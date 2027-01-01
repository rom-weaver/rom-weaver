#!/usr/bin/env node

// Times WASM commands in the browser for two checkouts, and fails on a slowdown.
//
//   node scripts/bench-browser-compare.mjs --base DIR --candidate DIR --out DIR
//     [--rounds 5] [--threshold 1.15] [--slow-candidate MS]
//
// Each checkout needs packages/rom-weaver-webapp/node_modules and its own
// src/wasm/rom-weaver-app.wasm. The timing test is this checkout's for both, so both do the same
// work with their own worker code and module. Rounds alternate which checkout goes first, so load
// that drifts slows both alike, and the first round only warms up. A case regresses when both its
// median and its fastest run are slower than the threshold: interference only adds time, so one
// slow run must neither hide a regression nor invent one.
//
// --slow-candidate adds milliseconds to each candidate time, which proves that the gate trips.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const WEBAPP = "packages/rom-weaver-webapp";
const TIMING_FILES = ["vitest.speed.config.mjs", "tests/wasm/browser-speed.timing.mjs"];
const TIMINGS_FILE = "node_modules/.cache/browser-speed.json";
const SIDES = ["base", "candidate"];

const median = (values) => {
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** One row per case from `{ base: [timings per round], candidate: [...] }`, each `{ case: [ms, ...] }`. */
export function compareTimings({ base, candidate }, threshold) {
  const samplesOf = (rounds, name) => rounds.flatMap((round) => round[name] ?? []);
  const names = new Set([...base, ...candidate].flatMap((round) => Object.keys(round)));
  if (names.size === 0) throw new Error("no case was timed");
  return [...names].map((name) => {
    const [before, after] = [samplesOf(base, name), samplesOf(candidate, name)];
    if (before.length === 0 || after.length === 0) throw new Error(`${name} was timed for one checkout only`);
    const medianRatio = median(after) / median(before);
    const minRatio = Math.min(...after) / Math.min(...before);
    return {
      name,
      baseMedian: median(before),
      candidateMedian: median(after),
      medianRatio,
      minRatio,
      regressed: medianRatio > threshold && minRatio > threshold,
    };
  });
}

export function formatTable(rows, threshold) {
  const lines = rows.map((row) => {
    const result = row.regressed ? `**REGRESSION** (> ${threshold.toFixed(2)})` : "ok";
    const times = [row.baseMedian, row.candidateMedian].map((ms) => ms.toFixed(0));
    const ratios = [row.medianRatio, row.minRatio].map((ratio) => ratio.toFixed(2));
    return `| ${[row.name, ...times, ...ratios, result].join(" | ")} |`;
  });
  return [
    "| Case | Base median (ms) | Candidate median (ms) | Median ratio | Min ratio | Result |",
    "| --- | --- | --- | --- | --- | --- |",
    ...lines,
  ].join("\n");
}

function timeCheckout(checkout) {
  const cwd = join(checkout, WEBAPP);
  const timings = join(cwd, TIMINGS_FILE);
  mkdirSync(dirname(timings), { recursive: true });
  rmSync(timings, { force: true });
  const { status, error } = spawnSync("npx", ["--no-install", "vitest", "run", "--config", TIMING_FILES[0]], {
    cwd,
    // The table alone goes to stdout. The variable turns on the persistent profile, which has room for the files.
    stdio: ["ignore", process.stderr, process.stderr],
    env: { ...process.env, ROM_WEAVER_WASM_BENCH: "1" },
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`the timing test failed in ${checkout} (exit ${status})`);
  return JSON.parse(readFileSync(timings, "utf8"));
}

function main() {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      candidate: { type: "string" },
      out: { type: "string" },
      rounds: { type: "string", default: "5" },
      threshold: { type: "string", default: "1.15" },
      "slow-candidate": { type: "string", default: "0" },
    },
  });
  for (const name of [...SIDES, "out"]) if (!values[name]) throw new Error(`--${name} is required`);
  const [rounds, threshold, delay] = [values.rounds, values.threshold, values["slow-candidate"]].map(Number);
  if (!(Number.isInteger(rounds) && rounds > 0 && threshold > 1 && delay >= 0)) {
    throw new Error("--rounds must be at least 1, --threshold above 1, and --slow-candidate at least 0");
  }
  const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const checkouts = { base: resolve(values.base), candidate: resolve(values.candidate) };
  for (const checkout of Object.values(checkouts)) {
    if (checkout === here) continue;
    for (const file of TIMING_FILES) copyFileSync(join(here, WEBAPP, file), join(checkout, WEBAPP, file));
  }

  const samples = { base: [], candidate: [] };
  for (let round = 0; round <= rounds; round += 1) {
    for (const side of round % 2 === 0 ? SIDES : SIDES.toReversed()) {
      console.error(`[bench-browser-compare] round ${round} of ${rounds}: ${side}`);
      const timings = timeCheckout(checkouts[side]);
      if (side === "candidate") {
        for (const name of Object.keys(timings)) timings[name] = timings[name].map((ms) => ms + delay);
      }
      if (round > 0) samples[side].push(timings);
    }
  }
  const rows = compareTimings(samples, threshold);
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, "browser-speed.json"), JSON.stringify({ rows, samples }, null, 2));
  console.log(formatTable(rows, threshold));
  return rows.some((row) => row.regressed) ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
