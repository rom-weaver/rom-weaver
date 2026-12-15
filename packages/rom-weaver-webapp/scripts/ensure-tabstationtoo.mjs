#!/usr/bin/env node
// Fills vendor/tabstationtoo from vendor/tabstationtoo.lock.json. It holds the fork's page at a pinned commit,
// the fork's emulator build from that commit's release, and OpenPS2BIOS. Missing or stale files are fetched.
// A failed fetch or digest check only warns. The PlayStation 2 player is optional, so `npm run dev` still
// starts without it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchVerified, isFileCurrent } from "./ensure-emulatorjs.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendorDir = join(rootDir, "vendor", "tabstationtoo");
const lock = JSON.parse(readFileSync(join(rootDir, "vendor", "tabstationtoo.lock.json"), "utf8"));
const log = (level, message) => console.log(`[ensure-tabstationtoo] ${level}: ${message}`);

const main = async () => {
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
  log("warn", `${error.message}. PS2 discs on Test will not play until a later run fetches the files.`);
});
