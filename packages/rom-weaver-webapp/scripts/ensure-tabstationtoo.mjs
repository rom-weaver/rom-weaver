#!/usr/bin/env node
// Materializes vendor/tabstationtoo from vendor/tabstationtoo.lock.json: the fork's player page at a pinned
// commit, its emulator release, the OpenPS2BIOS build and their licenses. Missing or stale files are fetched,
// unlisted ones removed, and a failed fetch or digest mismatch fails the build.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { fetchVerified, isFileCurrent, removeUnlistedFiles } from "./ensure-emulatorjs.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendorDir = join(rootDir, "vendor", "tabstationtoo");
const lock = JSON.parse(readFileSync(join(rootDir, "vendor", "tabstationtoo.lock.json"), "utf8"));
const log = (level, message) => console.log(`[ensure-tabstationtoo] ${level}: ${message}`);

const main = async () => {
  for (const removed of removeUnlistedFiles(vendorDir, new Set(Object.keys(lock.files))))
    log("trace", `removed unlisted file ${removed}`);
  const stale = Object.entries(lock.files).filter(
    ([relativePath, { sha256 }]) => !isFileCurrent(join(vendorDir, relativePath), sha256),
  );
  for (const [relativePath, { sha256, url }] of stale) {
    const targetPath = join(vendorDir, ...relativePath.split("/"));
    const body = await fetchVerified(url, sha256);
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, body);
  }
  const pinned = `${lock.repository}@${lock.commit.slice(0, 9)}`;
  log("info", stale.length ? `fetched ${stale.length} files for ${pinned}` : `${pinned} already vendored`);
};

main().catch((error) => {
  log("error", error.message);
  process.exitCode = 1;
});
