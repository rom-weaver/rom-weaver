#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { runMain } from "./run-main.mjs";

const DEFAULT_SHARD_COUNT = 64;
const MAX_MATRIX_JOBS = 256;

function formatShard(index, count) {
  const isDefaultCount = count === DEFAULT_SHARD_COUNT;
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

export function planDeepMutation({ eventName = "", mutationShard = "" } = {}) {
  const raw = String(mutationShard ?? "");
  // Match GitHub Actions' case-insensitive, untrimmed `inputs.mutation_shard == 'all'` concurrency check.
  if (eventName === "schedule" || raw.toLowerCase() === "all") {
    return Array.from({ length: DEFAULT_SHARD_COUNT }, (_, index) =>
      formatShard(index, DEFAULT_SHARD_COUNT),
    );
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMain(() => {
    const shards = planDeepMutation({
      eventName: process.env.GITHUB_EVENT_NAME ?? "",
      mutationShard: process.env.MUTATION_SHARD ?? "",
    });
    const serialized = JSON.stringify(shards);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `shards=${serialized}\n`);
    process.stdout.write(`${serialized}\n`);
  });
}
