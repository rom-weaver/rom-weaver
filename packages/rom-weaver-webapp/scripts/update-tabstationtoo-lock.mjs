#!/usr/bin/env node
// Points vendor/tabstationtoo.lock.json at a rom-weaver/TabStationToo commit and emulator release, then
// re-hashes every listed file from its URL. URLs outside that repository (OpenPS2BIOS) keep their address.
//
//   node scripts/update-tabstationtoo-lock.mjs --commit <sha> [--release <tag>]
//
// --release defaults to rom-weaver-embed-<first 7 hex digits of the commit>, the tag the fork's CI publishes.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const lockPath = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "vendor", "tabstationtoo.lock.json");
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const RELEASE_PATTERN = /^[\w.-]+$/;

const { values } = parseArgs({ options: { commit: { type: "string" }, release: { type: "string" } } });
const commit = values.commit ?? "";
const release = values.release ?? `rom-weaver-embed-${commit.slice(0, 7)}`;
if (!(COMMIT_PATTERN.test(commit) && RELEASE_PATTERN.test(release)))
  throw new Error("usage: node scripts/update-tabstationtoo-lock.mjs --commit <40-hex sha> [--release <tag>]");

const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const rawPrefix = `https://raw.githubusercontent.com/${lock.repository}/`;
const releasePrefix = `https://github.com/${lock.repository}/releases/download/`;

/** `url` with its commit or release tag replaced when it points into the fork, else unchanged. */
const retarget = (url) => {
  const [prefix, ref] = url.startsWith(rawPrefix) ? [rawPrefix, commit] : [releasePrefix, release];
  if (!url.startsWith(prefix)) return url;
  const pathAfterRef = url.slice(prefix.length).split("/").slice(1).join("/");
  return `${prefix}${ref}/${pathAfterRef}`;
};

const sha256Of = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return createHash("sha256")
    .update(Buffer.from(await response.arrayBuffer()))
    .digest("hex");
};

// Every file is fetched before the lock is written, so a failed download leaves it as it was.
const entries = await Promise.all(
  Object.keys(lock.files)
    .sort()
    .map(async (relativePath) => {
      const url = retarget(lock.files[relativePath].url);
      return [relativePath, { sha256: await sha256Of(url), url }];
    }),
);
const changed = entries.filter(([relativePath, { sha256 }]) => sha256 !== lock.files[relativePath].sha256);
writeFileSync(lockPath, `${JSON.stringify({ ...lock, commit, files: Object.fromEntries(entries) }, null, 2)}\n`);
console.log(
  `[update-tabstationtoo-lock] ${lock.repository}@${commit.slice(0, 9)}, release ${release}: ` +
    `${changed.length} of ${entries.length} files changed${changed.length ? ` (${changed.map(([path]) => path).join(", ")})` : ""}`,
);
