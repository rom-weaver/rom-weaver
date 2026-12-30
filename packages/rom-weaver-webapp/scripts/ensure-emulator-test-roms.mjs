#!/usr/bin/env node

// Fetches the homebrew ROM fixtures that tests/browser/emulator-additional-systems.browser.test.js
// boots. URLs and SHA-256 hashes come from ../../scripts/ci/emulator-fixtures.json; files land in
// the ignored vendor/test-roms/ directory. Present files matching their hash are left alone.
//
//   node scripts/ensure-emulator-test-roms.mjs
//
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { fetchVerified, isFileCurrent } from "./ensure-emulatorjs.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixturesPath = resolve(rootDir, "../../scripts/ci/emulator-fixtures.json");
const outputDir = join(rootDir, "vendor", "test-roms");

const BROWSER_FIXTURE_CORES = new Set([
  "stella",
  "beetle_pce_fast",
  "beetle_vb",
  "beetle_ngp",
  "beetle_wswan",
  "picodrive",
]);

const log = (message) => console.log(`[ensure-emulator-test-roms] ${message}`);

const readBrowserFixtures = () => {
  const all = JSON.parse(readFileSync(fixturesPath, "utf8"));
  const selected = all.filter((entry) => BROWSER_FIXTURE_CORES.has(entry.core));
  const missing = [...BROWSER_FIXTURE_CORES].filter((core) => !selected.some((entry) => entry.core === core));
  if (missing.length) {
    throw new Error(`Missing browser emulator fixtures in ${fixturesPath}: ${missing.join(", ")}`);
  }
  return selected;
};

const ensureFixture = async ({ filename, sha256, url }) => {
  const path = join(outputDir, filename);
  if (isFileCurrent(path, sha256)) {
    log(`up to date: ${path}`);
    return;
  }
  const bytes = await fetchVerified(url, sha256);
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, path);
  log(`downloaded ${bytes.length} bytes to ${path}`);
};

const ensureAll = async () => {
  for (const fixture of readBrowserFixtures()) {
    await ensureFixture(fixture);
  }
};

ensureAll().catch((error) => {
  console.error(`[ensure-emulator-test-roms] error: ${error.message}`);
  process.exit(1);
});
