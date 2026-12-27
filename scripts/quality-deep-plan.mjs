#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { runMain } from "./run-main.mjs";

const DEFAULT_SHARD_COUNT = 64;
const MAX_MATRIX_JOBS = 256;
// Each scheduled day runs every other shard, so both halves mix cheap and slow crates.
const SCHEDULED_HALVES = { "0 8 * * 3": 0, "0 8 * * 4": 1 };

// The rotating lanes are too large for one week on a 20-runner pool, so each
// weekly run takes every ROTATION_WEEKS-th shard and the next week moves on.
export const ROTATION_WEEKS = 11;
const ROTATING_SHARD_COUNTS = { wide: 240, webapp: 64 };
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function formatShard(index, count, defaultCount = DEFAULT_SHARD_COUNT) {
  const isDefaultCount = count === defaultCount;
  return {
    spec: `${index}/${count}`,
    label: isDefaultCount ? String(index) : `${index}/${count}`,
    artifact: isDefaultCount ? String(index) : `${index}-of-${count}`,
  };
}

function parseShardToken(token) {
  if (/^(?:0|[1-9]\d*)$/u.test(token)) {
    const index = Number(token);
    if (index >= DEFAULT_SHARD_COUNT)
      throw new Error(`Mutation shard index ${index} exceeds shard count ${DEFAULT_SHARD_COUNT}`);
    return formatShard(index, DEFAULT_SHARD_COUNT);
  }
  if (/^(?:0|[1-9]\d*)\/[1-9]\d*$/u.test(token)) {
    const [index, count] = token.split("/").map(Number);
    if (index >= count) throw new Error(`Mutation shard ${token} exceeds shard count ${count}`);
    return formatShard(index, count);
  }
  throw new Error(
    `Invalid mutation shard "${token}": use i/n, comma-separated shard indices, or all`,
  );
}

export function planDeepMutation({ eventName = "", mutationShard = "", schedule = "" } = {}) {
  const raw = String(mutationShard ?? "");
  // Match GitHub Actions' case-insensitive, untrimmed `inputs.mutation_shard == 'all'` concurrency check.
  if (eventName === "schedule" || raw.toLowerCase() === "all") {
    const all = Array.from({ length: DEFAULT_SHARD_COUNT }, (_, index) =>
      formatShard(index, DEFAULT_SHARD_COUNT),
    );
    const half = eventName === "schedule" ? SCHEDULED_HALVES[schedule] : undefined;
    return half === undefined ? all : all.filter((_, index) => index % 2 === half);
  }
  const tokens = (raw === "" ? `0/${DEFAULT_SHARD_COUNT}` : raw).split(",");
  const seen = new Set();
  const shards = [];
  for (const part of tokens) {
    const token = part.trim();
    if (!token) throw new Error(`Empty mutation shard entry in "${raw}"`);
    const shard = parseShardToken(token);
    if (seen.has(shard.spec)) throw new Error(`Duplicate mutation shard "${shard.spec}"`);
    seen.add(shard.spec);
    shards.push(shard);
  }
  if (shards.length > MAX_MATRIX_JOBS) {
    throw new Error(`Mutation shard list exceeds GitHub Actions ${MAX_MATRIX_JOBS}-job limit`);
  }
  return shards;
}

/**
 * Shards of a rotating lane for `selection`: a week number from 0, or `current`.
 * `sample` keeps that many of them, spread out so a short run still reaches every crate.
 */
export function planRotation(lane, { selection = "current", sample = "", now = Date.now() } = {}) {
  const count = ROTATING_SHARD_COUNTS[lane];
  if (!count) throw new Error(`Unknown rotating mutation lane "${lane}"`);
  let week;
  if (selection === "current") {
    week = Math.floor(now / WEEK_MS) % ROTATION_WEEKS;
  } else if (/^\d+$/u.test(selection) && Number(selection) < ROTATION_WEEKS) {
    week = Number(selection);
  } else {
    throw new Error(
      `Invalid rotation "${selection}": use current, or a week from 0 to ${ROTATION_WEEKS - 1}`,
    );
  }
  const shards = [];
  for (let index = week; index < count; index += ROTATION_WEEKS)
    shards.push(formatShard(index, count, count));
  if (sample === "") return shards;
  if (!/^[1-9]\d*$/u.test(sample))
    throw new Error(`Invalid sample "${sample}": use a whole number from 1, or leave it empty`);
  const size = Math.min(Number(sample), shards.length);
  return Array.from({ length: size }, (_, index) => shards[Math.floor((index * shards.length) / size)]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMain(() => {
    const eventName = process.env.GITHUB_EVENT_NAME ?? "";
    // `rotation` plans the rotating lanes; the default stays the broad sweep's shard list.
    if (process.argv[2] === "rotation") {
      const selection = process.env.MUTATION_ROTATION || "current";
      const sample = process.env.MUTATION_SAMPLE ?? "";
      for (const lane of Object.keys(ROTATING_SHARD_COUNTS)) {
        const line = `${lane}_shards=${JSON.stringify(planRotation(lane, { selection, sample }))}\n`;
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
        process.stdout.write(line);
      }
      return;
    }
    const shards = planDeepMutation({
      eventName,
      mutationShard: process.env.MUTATION_SHARD ?? "",
      schedule: process.env.MUTATION_SCHEDULE ?? "",
    });
    const serialized = JSON.stringify(shards);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `shards=${serialized}\n`);
    process.stdout.write(`${serialized}\n`);
  });
}
