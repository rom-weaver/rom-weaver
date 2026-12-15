#!/usr/bin/env node

// Fetches the GameCube homebrew DOL that tests/browser/emulator-dolphin.browser.test.js boots.
// The DOL (gxtest, GPL-2.0-or-later) is not committed. It comes from a pinned commit of
// https://github.com/alishobeiri/gamecube-webgpu and lands in the ignored vendor/test-roms/.
// The download is checked against a pinned SHA-256; a present, matching file is left alone.
//
//   node scripts/ensure-gamecube-test-dol.mjs
//
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const GAMECUBE_DOL = {
  path: join(rootDir, "vendor", "test-roms", "gxtest.dol"),
  sha256: "034496e23ea717d523452823f9ef24b63f78acccdb5e61bfbd81399481f8b673",
  url: "https://raw.githubusercontent.com/alishobeiri/gamecube-webgpu/833644c0581bdfa31dde738074c3b977d511468f/testrom/gxtest.dol",
};

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const log = (message) => console.log(`[ensure-gamecube-test-dol] ${message}`);

const ensureGamecubeDol = async ({ path, sha256: expected, url }) => {
  if (existsSync(path) && sha256(readFileSync(path)) === expected) {
    log(`up to date: ${path}`);
    return false;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) throw new Error(`${url} has SHA-256 ${actual}, expected ${expected}`);
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, path);
  log(`downloaded ${bytes.length} bytes to ${path}`);
  return true;
};

ensureGamecubeDol(GAMECUBE_DOL).catch((error) => {
  console.error(`[ensure-gamecube-test-dol] error: ${error.message}`);
  process.exit(1);
});
