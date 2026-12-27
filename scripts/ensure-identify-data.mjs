#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CATALOG_FORMAT,
  GOODTOOLS_ARCHIVE,
  GOODTOOLS_ARCHIVE_SHA256,
  GOODTOOLS_DAT_PATH,
  GOODTOOLS_LICENSE,
  GOODTOOLS_RELEASE,
  GOODTOOLS_REPOSITORY,
  HACK_LINKS_FORMAT,
  HACK_LINKS_SOURCE,
  INDEX_FORMAT,
  IDENTIFY_DATA_POLICY_VERSION,
  LIBRETRO_LICENSE_FILE,
  LIBRETRO_PLATFORM_PATHS,
  LIBRETRO_REPOSITORY,
  LIBRETRO_REVISION,
  main as buildIdentifyData,
  OPENGOOD_STANDALONE_PLATFORMS,
  OPENGOOD_REPOSITORY,
  OPENGOOD_HEADERED_REVISION,
  OPENGOOD_REVISION,
  packGroupFor,
  slugifyPlatform,
} from "./build-identify-index.mjs";
import {
  CHEAT_PLATFORMS,
  CHEAT_SHARD_FORMAT,
  CHEAT_SHARD_SCHEMA_VERSION,
  cheatShardFileName,
} from "./import-libretro-cheats.mjs";
import { CHECKSUM_ROUTER_FORMAT } from "../packages/rom-weaver-webapp/src/lib/identify/checksum-router.mjs";
import { TITLE_INDEX_FORMAT } from "../packages/rom-weaver-webapp/src/lib/identify/title-index.mjs";
import { SERIAL_INDEX_FORMAT } from "../packages/rom-weaver-webapp/src/lib/identify/serial-index.mjs";

const scriptDir = resolve(fileURLToPath(new URL(".", import.meta.url)));
const rootDir = resolve(scriptDir, "..");
export const IDENTIFY_DATA_DIR = join("crates", "rom-weaver-cli", "data", "identify", "v1");
const defaultDataDir = join(rootDir, IDENTIFY_DATA_DIR);
const expectedPackNames = [
  ...new Set(
    [...Object.keys(LIBRETRO_PLATFORM_PATHS), ...Object.keys(OPENGOOD_STANDALONE_PLATFORMS)].map(
      (platform) => `${slugifyPlatform(platform)}.pack`,
    ),
  ),
];
const sortedExpectedPackNames = [...expectedPackNames].sort();
const expectedCheatSlugs = Object.keys(CHEAT_PLATFORMS)
  .filter((platform) => LIBRETRO_PLATFORM_PATHS[platform])
  .map(slugifyPlatform)
  .sort();

const log = (level, message) => console.log(`[ensure-identify-data] ${level}: ${message}`);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// A data dir built before the catalog existed passes every pack check, so the
// catalog MUST be validated too - otherwise builds silently ship without it.
const hasCurrentCatalog = (dataDir) => {
  const catalogPath = join(dataDir, "catalog.json");
  if (!existsSync(catalogPath)) return false;
  let catalog;
  try {
    catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  } catch {
    return false;
  }
  if (catalog.format !== CATALOG_FORMAT) return false;
  if (
    catalog.generated?.policyVersion !== IDENTIFY_DATA_POLICY_VERSION ||
    catalog.generated?.libretroRevision !== LIBRETRO_REVISION ||
    catalog.generated?.opengoodRevision !== OPENGOOD_REVISION ||
    catalog.generated?.opengoodHeaderedRevision !== OPENGOOD_HEADERED_REVISION ||
    catalog.generated?.goodToolsRelease !== GOODTOOLS_RELEASE ||
    catalog.generated?.goodToolsArchiveSha256 !== GOODTOOLS_ARCHIVE_SHA256
  )
    return false;
  if (!Array.isArray(catalog.platforms)) return false;
  const slugs = new Set(catalog.platforms.map((platform) => platform.packSlug));
  return expectedPackNames.every((name) => slugs.has(name.slice(0, -".pack".length)));
};

/** Whether `entry` describes the file and Brotli copy that `dataDir` holds. */
const hasIndexedFile = (dataDir, entry, format) => {
  if (!entry || entry.format !== format || typeof entry.file !== "string") return false;
  if (!Number.isSafeInteger(entry.rawBytes) || typeof entry.sha256 !== "string") return false;
  const filePath = join(dataDir, entry.file);
  if (!existsSync(filePath)) return false;
  const bytes = readFileSync(filePath);
  if (bytes.length !== entry.rawBytes || sha256(bytes) !== entry.sha256) return false;
  if (!entry.brotliFile) return true;
  const brotliPath = join(dataDir, entry.brotliFile);
  return existsSync(brotliPath) && readFileSync(brotliPath).length === entry.brotliBytes;
};

// The browser routes a bare checksum through this file. Data without a router
// that matches index.json MUST be rebuilt.
const hasCurrentChecksumRouter = (dataDir, entry) => hasIndexedFile(dataDir, entry, CHECKSUM_ROUTER_FORMAT);

// The browser searches every platform's game names through this file, so data
// built before the title index existed - or with an index that no longer
// matches index.json - is stale and MUST be rebuilt.
const hasCurrentTitleIndex = (dataDir, entry) => hasIndexedFile(dataDir, entry, TITLE_INDEX_FORMAT);

// The browser searches game IDs through this file.
const hasCurrentSerialIndex = (dataDir, entry) => hasIndexedFile(dataDir, entry, SERIAL_INDEX_FORMAT);

const hasCurrentHackLinks = (dataDir, entry) =>
  hasIndexedFile(dataDir, entry, HACK_LINKS_FORMAT) && entry.sha256 === sha256(readFileSync(HACK_LINKS_SOURCE));

const hasCurrentLookupFiles = (dataDir, index) =>
  hasCurrentTitleIndex(dataDir, index.titleIndex) &&
  hasCurrentSerialIndex(dataDir, index.serialIndex) &&
  hasCurrentHackLinks(dataDir, index.hackLinks);

// Cheat shards are built from the same Libretro archive as the packs, so a data
// dir that predates them, or whose shard set or bytes drifted, MUST be rebuilt.
// The bytes every shard of the current format and revision starts with, the
// way the pack check reads the RWFP1 magic: a shard the index still matches
// but that an older builder wrote fails here.
const cheatShardHeader = (entry) =>
  Buffer.from(
    `{"schemaVersion":${CHEAT_SHARD_SCHEMA_VERSION},"system":${JSON.stringify(entry.cheatSystem)},` +
      `"sourceRevision":${JSON.stringify(LIBRETRO_REVISION)},"games":[`,
  );

const hasCurrentCheats = (dataDir, entries) => {
  if (!Array.isArray(entries)) return false;
  const slugs = entries.map((entry) => entry.slug).sort();
  if (slugs.length !== expectedCheatSlugs.length) return false;
  if (slugs.some((slug, position) => slug !== expectedCheatSlugs[position])) return false;
  return entries.every((entry) => {
    const spec = CHEAT_PLATFORMS[entry.platform];
    if (!spec || spec.cheatSystem !== entry.cheatSystem) return false;
    if (entry.format !== CHEAT_SHARD_FORMAT || entry.file !== cheatShardFileName(entry.slug)) return false;
    if (entry.group !== packGroupFor(entry.platform)) return false;
    const shardPath = join(dataDir, entry.file);
    if (!existsSync(shardPath)) return false;
    const bytes = readFileSync(shardPath);
    if (bytes.length !== entry.rawBytes || sha256(bytes) !== entry.sha256) return false;
    if (!bytes.subarray(0, cheatShardHeader(entry).length).equals(cheatShardHeader(entry))) return false;
    if (!entry.brotliFile || !Number.isSafeInteger(entry.brotliBytes)) return false;
    const brotliPath = join(dataDir, entry.brotliFile);
    return existsSync(brotliPath) && readFileSync(brotliPath).length === entry.brotliBytes;
  });
};

export const hasCurrentData = (dataDir = defaultDataDir) => {
  const indexPath = join(dataDir, "index.json");
  if (!existsSync(indexPath)) return false;
  let index;
  try {
    index = JSON.parse(readFileSync(indexPath, "utf8"));
  } catch {
    return false;
  }
  if (
    index.format !== INDEX_FORMAT ||
    index.catalog !== "catalog.json" ||
    index.sources?.libretro?.url !== LIBRETRO_REPOSITORY ||
    index.sources?.libretro?.revision !== LIBRETRO_REVISION ||
    index.sources?.libretro?.licenseFile !== LIBRETRO_LICENSE_FILE ||
    index.sources?.opengood?.url !== OPENGOOD_REPOSITORY ||
    index.sources?.opengood?.revision !== OPENGOOD_REVISION ||
    index.sources?.opengoodHeadered?.url !== OPENGOOD_REPOSITORY ||
    index.sources?.opengoodHeadered?.revision !== OPENGOOD_HEADERED_REVISION ||
    index.sources?.goodToolsHeadered?.url !== GOODTOOLS_REPOSITORY ||
    index.sources?.goodToolsHeadered?.license !== GOODTOOLS_LICENSE ||
    index.sources?.goodToolsHeadered?.release !== GOODTOOLS_RELEASE ||
    index.sources?.goodToolsHeadered?.archive !== GOODTOOLS_ARCHIVE ||
    index.sources?.goodToolsHeadered?.archiveSha256 !== GOODTOOLS_ARCHIVE_SHA256 ||
    index.sources?.goodToolsHeadered?.datPath !== GOODTOOLS_DAT_PATH
  ) {
    return false;
  }
  const licensePath = join(dataDir, LIBRETRO_LICENSE_FILE);
  if (!existsSync(licensePath) || readFileSync(licensePath).length === 0) return false;
  if (!hasCurrentCatalog(dataDir)) return false;
  if (!hasCurrentChecksumRouter(dataDir, index.checksumRoutes)) return false;
  if (!hasCurrentLookupFiles(dataDir, index)) return false;
  if (!hasCurrentCheats(dataDir, index.cheats)) return false;
  if (!Array.isArray(index.systems)) return false;
  if (
    index.systems.some((system) => {
      const expectedGroup = packGroupFor(system.platform);
      return system.group !== expectedGroup || system.defaultPack !== (expectedGroup === "default");
    })
  )
    return false;

  const packNames = index.systems.map((system) => system.file).sort();
  if (packNames.length !== sortedExpectedPackNames.length) return false;
  if (packNames.some((name, position) => name !== sortedExpectedPackNames[position])) return false;

  const systemsByFile = new Map(index.systems.map((system) => [system.file, system]));
  const actualPackNames = readdirSync(dataDir).filter((name) => name.endsWith(".pack"));
  for (const name of actualPackNames) {
    const system = systemsByFile.get(name);
    if (!system) return false;
    if (system.source !== "libretro" && system.source !== "opengood") return false;
  }

  const verifyPack = (system) => {
    if (system.packFormat !== "RWFP1") return false;
    const packPath = join(dataDir, system.file);
    if (!existsSync(packPath)) return false;
    const bytes = readFileSync(packPath);
    if (bytes.subarray(0, 8).toString("binary") !== "RWFP1\0\0\0") return false;
    if (bytes.length !== system.rawBytes || sha256(bytes) !== system.sha256) return false;
    if (!system.brotliFile || !Number.isSafeInteger(system.brotliBytes)) return false;
    const brotliPath = join(dataDir, system.brotliFile);
    return existsSync(brotliPath) && readFileSync(brotliPath).length === system.brotliBytes;
  };
  return index.systems.every(verifyPack);
};

const BUILD_LOCK_POLL_MS = 500;
// A lock with no process ID is mid-write or left by a crash.
const UNWRITTEN_LOCK_STALE_MS = 10_000;

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

// The holder's process ID (null if unwritten) and the lock's age; null without a lock.
const readBuildLock = (lockPath) => {
  try {
    const pid = Number.parseInt(readFileSync(lockPath, "utf8"), 10);
    return { pid: pid > 0 ? pid : null, ageMs: Date.now() - statSync(lockPath).mtimeMs };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

const isStaleBuildLock = ({ pid, ageMs }) => (pid === null ? ageMs > UNWRITTEN_LOCK_STALE_MS : !isProcessAlive(pid));

const buildLockWaitMessage = (lockPath, pid) =>
  pid === null
    ? `waiting for another process to finish writing ${lockPath}`
    : `waiting for process ${pid} to finish building identify data; if it is not a build, delete ${lockPath}`;

const acquireBuildLock = async (lockPath) => {
  let reportedPid;
  for (;;) {
    try {
      writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx" });
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const lock = readBuildLock(lockPath);
    if (lock === null) continue;
    if (isStaleBuildLock(lock)) {
      // Re-reading the process ID narrows, but cannot close, the stale-lock takeover race.
      if (readBuildLock(lockPath)?.pid === lock.pid) rmSync(lockPath, { force: true });
      continue;
    }
    if (lock.pid !== reportedPid) {
      log("info", buildLockWaitMessage(lockPath, lock.pid));
      reportedPid = lock.pid;
    }
    await sleep(BUILD_LOCK_POLL_MS);
  }
};

// The pre-commit hook's clippy and typegen checks run this script in parallel, and a
// rebuild deletes the data dir first, so callers MUST build one at a time.
export const withBuildLock = async (dataDir, build) => {
  const lockPath = join(dirname(dataDir), `.${basename(dataDir)}.lock`);
  mkdirSync(dirname(lockPath), { recursive: true });
  await acquireBuildLock(lockPath);
  try {
    return await build();
  } finally {
    if (readBuildLock(lockPath)?.pid === process.pid) rmSync(lockPath, { force: true });
  }
};

const logReady = () =>
  log(
    "info",
    `Libretro ${LIBRETRO_REVISION}, OpenGood ${OPENGOOD_REVISION}, and ` +
      `headered OpenGood ${OPENGOOD_HEADERED_REVISION} and GoodSNES ${GOODTOOLS_RELEASE} ` +
      `identify data is ready`,
  );

export const main = async (argv = process.argv.slice(2), dataDir = defaultDataDir) => {
  const force = argv.includes("--force");
  if (!force && hasCurrentData(dataDir)) return logReady();

  await withBuildLock(dataDir, async () => {
    // Another caller may have built it while this one waited for the lock.
    if (!force && hasCurrentData(dataDir)) return logReady();
    rmSync(dataDir, { recursive: true, force: true });
    log(
      "info",
      `building Libretro ${LIBRETRO_REVISION}, OpenGood ${OPENGOOD_REVISION}, and ` +
        `headered OpenGood ${OPENGOOD_HEADERED_REVISION} and GoodSNES ${GOODTOOLS_RELEASE} ` +
        `identify data`,
    );
    await buildIdentifyData(["--out", dataDir]);
  });
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    log("error", error.stack || error.message || error);
    process.exitCode = 1;
  });
}
