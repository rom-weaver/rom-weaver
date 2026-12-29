#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { runMain } from "./run-main.mjs";

// Small enough that the slowest shard ends within the 3 hours that a night has.
const DEFAULT_SHARD_COUNT = 98;
const MAX_MATRIX_JOBS = 256;
const DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// The rotating lanes are too large for one week on a 20-runner pool, so each
// week takes every ROTATION_WEEKS-th shard and the next week moves on. A wide shard holds about 50
// mutants of up to 3 minutes each, so a job that starts at 3 AM ends before 6 AM.
export const ROTATION_WEEKS = 11;
const ROTATING_SHARD_COUNTS = { wide: 480, webapp: 64 };
const WEEK_MS = DAYS * DAY_MS;

// A scheduled run takes every seventh shard and the next day moves on, so each day mixes
// cheap and slow crates and seven days run them all.
const today = (shards, now) => shards.filter((_, index) => index % DAYS === Math.floor(now / DAY_MS) % DAYS);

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

export function planDeepMutation({ eventName = "", mutationShard = "", now = Date.now() } = {}) {
  const raw = String(mutationShard ?? "");
  // Match GitHub Actions' case-insensitive, untrimmed `inputs.mutation_shard == 'all'` concurrency check.
  if (eventName === "schedule" || raw.toLowerCase() === "all") {
    const all = Array.from({ length: DEFAULT_SHARD_COUNT }, (_, index) =>
      formatShard(index, DEFAULT_SHARD_COUNT),
    );
    return eventName === "schedule" ? today(all, now) : all;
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
 * `daily` keeps only the part of that week that falls on the day of `now`.
 * `sample` keeps that many of them, spread out so a short run still reaches every crate.
 */
export function planRotation(lane, { selection = "current", sample = "", daily = false, now = Date.now() } = {}) {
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
  if (daily) return today(shards, now);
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
      const daily = eventName === "schedule";
      for (const lane of Object.keys(ROTATING_SHARD_COUNTS)) {
        const line = `${lane}_shards=${JSON.stringify(planRotation(lane, { selection, sample, daily }))}\n`;
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
        process.stdout.write(line);
      }
      return;
    }
    const shards = planDeepMutation({
      eventName,
      mutationShard: process.env.MUTATION_SHARD ?? "",
    });
    const serialized = JSON.stringify(shards);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `shards=${serialized}\n`);
    process.stdout.write(`${serialized}\n`);
  });
}
