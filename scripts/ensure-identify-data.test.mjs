import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  INDEX_FORMAT,
  IDENTIFY_DATA_POLICY_VERSION,
  LIBRETRO_LICENSE_FILE,
  GOODTOOLS_ARCHIVE,
  GOODTOOLS_ARCHIVE_SHA256,
  GOODTOOLS_DAT_PATH,
  GOODTOOLS_LICENSE,
  GOODTOOLS_RELEASE,
  GOODTOOLS_REPOSITORY,
  HACK_LINKS_FORMAT,
  HACK_LINKS_SOURCE,
  LIBRETRO_PLATFORM_PATHS,
  LIBRETRO_REPOSITORY,
  LIBRETRO_REVISION,
  OPENGOOD_HEADERED_REVISION,
  OPENGOOD_STANDALONE_PLATFORMS,
  OPENGOOD_REPOSITORY,
  OPENGOOD_REVISION,
  packGroupFor,
  slugifyPlatform,
} from "./build-identify-index.mjs";
import { hasCurrentData, main, withBuildLock } from "./ensure-identify-data.mjs";
import {
  CHEAT_PLATFORMS,
  CHEAT_SHARD_FORMAT,
  CHEAT_SHARD_SCHEMA_VERSION,
  cheatShardFileName,
} from "./import-libretro-cheats.mjs";
import {
  buildPackFilter,
  CHECKSUM_ROUTER_FORMAT,
  encodeChecksumRouter,
} from "../packages/rom-weaver-webapp/src/lib/identify/checksum-router.mjs";
import {
  encodeTitleIndex,
  TITLE_INDEX_FORMAT,
} from "../packages/rom-weaver-webapp/src/lib/identify/title-index.mjs";
import {
  encodeSerialIndex,
  SERIAL_INDEX_FORMAT,
} from "../packages/rom-weaver-webapp/src/lib/identify/serial-index.mjs";

function buildCurrentDataDir() {
  const work = mkdtempSync(join(os.tmpdir(), "rw-ensure-identify-"));
  const dataDir = join(work, "data");
  mkdirSync(dataDir, { recursive: true });
  const platforms = [
    ...Object.keys(LIBRETRO_PLATFORM_PATHS).map((platform) => [platform, "libretro"]),
    ...Object.keys(OPENGOOD_STANDALONE_PLATFORMS).map((platform) => [platform, "opengood"]),
  ];
  const systems = platforms.map(([platform, source]) => {
    const slug = slugifyPlatform(platform);
    const bytes = Buffer.from(`RWFP1\0\0\0pack:${slug}`, "binary");
    writeFileSync(join(dataDir, `${slug}.pack`), bytes);
    writeFileSync(join(dataDir, `${slug}.pack.br`), bytes);
    const group = packGroupFor(platform);
    return {
      platform,
      file: `${slug}.pack`,
      brotliFile: `${slug}.pack.br`,
      brotliBytes: bytes.length,
      rawBytes: bytes.length,
      packFormat: "RWFP1",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      source,
      group,
      defaultPack: group === "default",
    };
  });
  const catalog = {
    format: "rom-weaver-identify-catalog-v1",
    generated: {
      policyVersion: IDENTIFY_DATA_POLICY_VERSION,
      libretroRevision: LIBRETRO_REVISION,
      opengoodRevision: OPENGOOD_REVISION,
      opengoodHeaderedRevision: OPENGOOD_HEADERED_REVISION,
      goodToolsRelease: GOODTOOLS_RELEASE,
      goodToolsArchiveSha256: GOODTOOLS_ARCHIVE_SHA256,
    },
    platforms: platforms.map(([platform, source]) => ({
      canonicalPlatform: platform,
      packSlug: slugifyPlatform(platform),
      source,
    })),
  };
  writeFileSync(join(dataDir, "catalog.json"), JSON.stringify(catalog));
  writeFileSync(join(dataDir, LIBRETRO_LICENSE_FILE), "fixture license\n");
  const cheats = Object.entries(CHEAT_PLATFORMS).map(([platform, spec]) => {
    const slug = slugifyPlatform(platform);
    const file = cheatShardFileName(slug);
    const bytes = Buffer.from(
      `${JSON.stringify({ schemaVersion: CHEAT_SHARD_SCHEMA_VERSION, system: spec.cheatSystem, sourceRevision: LIBRETRO_REVISION, games: [] })}\n`,
    );
    writeFileSync(join(dataDir, file), bytes);
    writeFileSync(join(dataDir, `${file}.br`), bytes);
    return {
      platform,
      slug,
      cheatSystem: spec.cheatSystem,
      format: CHEAT_SHARD_FORMAT,
      file,
      brotliFile: `${file}.br`,
      brotliBytes: bytes.length,
      rawBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      games: 0,
      cheats: 0,
      group: packGroupFor(platform),
    };
  });
  const routerBytes = Buffer.from(
    encodeChecksumRouter(systems.map((system) => buildPackFilter(system.file.slice(0, -".pack".length), []))),
  );
  writeFileSync(join(dataDir, "checksum-routes.bin"), routerBytes);
  writeFileSync(join(dataDir, "checksum-routes.bin.br"), routerBytes);
  const checksumRoutes = {
    brotliBytes: routerBytes.length,
    brotliFile: "checksum-routes.bin.br",
    file: "checksum-routes.bin",
    format: CHECKSUM_ROUTER_FORMAT,
    packs: systems.length,
    rawBytes: routerBytes.length,
    sha256: createHash("sha256").update(routerBytes).digest("hex"),
  };
  const titleBytes = Buffer.from(
    `${encodeTitleIndex(
      systems.map((system) => ({
        name: system.platform,
        slugs: [system.file.slice(0, -".pack".length)],
      })),
    )}\n`,
    "utf8",
  );
  writeFileSync(join(dataDir, "title-index.json"), titleBytes);
  writeFileSync(join(dataDir, "title-index.json.br"), titleBytes);
  const titleIndex = {
    brotliBytes: titleBytes.length,
    brotliFile: "title-index.json.br",
    file: "title-index.json",
    format: TITLE_INDEX_FORMAT,
    packs: systems.length,
    rawBytes: titleBytes.length,
    sha256: createHash("sha256").update(titleBytes).digest("hex"),
    titles: systems.length,
  };
  const serialBytes = Buffer.from(encodeSerialIndex([]), "utf8");
  writeFileSync(join(dataDir, "serial-index.json"), serialBytes);
  const serialIndex = {
    file: "serial-index.json",
    format: SERIAL_INDEX_FORMAT,
    rawBytes: serialBytes.length,
    sha256: createHash("sha256").update(serialBytes).digest("hex"),
  };
  const linkBytes = readFileSync(HACK_LINKS_SOURCE);
  writeFileSync(join(dataDir, "rom-hack-links.json"), linkBytes);
  const hackLinks = {
    file: "rom-hack-links.json",
    format: HACK_LINKS_FORMAT,
    rawBytes: linkBytes.length,
    sha256: createHash("sha256").update(linkBytes).digest("hex"),
  };
  writeFileSync(
    join(dataDir, "index.json"),
    JSON.stringify({
      catalog: "catalog.json",
      checksumRoutes,
      titleIndex,
      serialIndex,
      hackLinks,
      format: INDEX_FORMAT,
      cheats,
      sources: {
        libretro: {
          licenseFile: LIBRETRO_LICENSE_FILE,
          revision: LIBRETRO_REVISION,
          url: LIBRETRO_REPOSITORY,
        },
        opengood: { revision: OPENGOOD_REVISION, url: OPENGOOD_REPOSITORY },
        opengoodHeadered: {
          revision: OPENGOOD_HEADERED_REVISION,
          url: OPENGOOD_REPOSITORY,
        },
        goodToolsHeadered: {
          archive: GOODTOOLS_ARCHIVE,
          archiveSha256: GOODTOOLS_ARCHIVE_SHA256,
          datPath: GOODTOOLS_DAT_PATH,
          license: GOODTOOLS_LICENSE,
          release: GOODTOOLS_RELEASE,
          url: GOODTOOLS_REPOSITORY,
        },
      },
      systems,
    }),
  );
  return { dataDir, work };
}

test("hasCurrentData accepts a freshly built data dir", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    assert.equal(hasCurrentData(dataDir), true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects stale pack group assignments", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    index.systems[0].group = "optional-extended";
    index.systems[0].defaultPack = false;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a data dir without catalog.json", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    rmSync(join(dataDir, "catalog.json"));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a pre-catalog index.json", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    delete index.catalog;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects data built before hacks and translations were excluded", () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const catalogPath = join(dataDir, "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    delete catalog.generated.policyVersion;
    writeFileSync(catalogPath, JSON.stringify(catalog));
    assert.equal(hasCurrentData(dataDir), false);
    catalog.generated.policyVersion = IDENTIFY_DATA_POLICY_VERSION - 1;
    writeFileSync(catalogPath, JSON.stringify(catalog));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a catalog with an unknown format", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const catalogPath = join(dataDir, "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    catalog.format = "rom-weaver-identify-catalog-v0";
    writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a catalog from another OpenGood revision", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const catalogPath = join(dataDir, "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    catalog.generated.opengoodRevision = "0000000000000000000000000000000000000000";
    writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a catalog from another headered OpenGood revision", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const catalogPath = join(dataDir, "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    catalog.generated.opengoodHeaderedRevision = "0000000000000000000000000000000000000000";
    writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a pack file the index never listed", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    writeFileSync(join(dataDir, "mystery.pack"), Buffer.from("mystery"));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a catalog missing an OpenGood platform", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const catalogPath = join(dataDir, "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    catalog.platforms = catalog.platforms.slice(1);
    writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a data dir without the checksum router", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    rmSync(join(dataDir, "checksum-routes.bin"));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a corrupt checksum router", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const routerPath = join(dataDir, "checksum-routes.bin");
    const bytes = readFileSync(routerPath);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(routerPath, bytes);
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects an index that never recorded the checksum router", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    delete index.checksumRoutes;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects ROM hack links that differ from the committed ones", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    assert.equal(hasCurrentData(dataDir), true);
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    const stale = Buffer.from("{}\n");
    writeFileSync(join(dataDir, "rom-hack-links.json"), stale);
    index.hackLinks.rawBytes = stale.length;
    index.hackLinks.sha256 = createHash("sha256").update(stale).digest("hex");
    writeFileSync(indexPath, JSON.stringify(index));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a data dir without the title index", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    rmSync(join(dataDir, "title-index.json"));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a corrupt title index", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const titlePath = join(dataDir, "title-index.json");
    const bytes = readFileSync(titlePath);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(titlePath, bytes);
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects an index that never recorded the title index", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    delete index.titleIndex;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects data built before the game ID index", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    delete index.serialIndex;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects an index without cheat shards", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const indexPath = join(dataDir, "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    delete index.cheats;
    writeFileSync(indexPath, JSON.stringify(index, null, 2));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a cheat shard whose bytes drifted from the index", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    const index = JSON.parse(readFileSync(join(dataDir, "index.json"), "utf8"));
    writeFileSync(join(dataDir, index.cheats[0].file), "{}\n");
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("hasCurrentData rejects a data dir without the Libretro license text", async () => {
  const { dataDir, work } = buildCurrentDataDir();
  try {
    rmSync(join(dataDir, LIBRETRO_LICENSE_FILE));
    assert.equal(hasCurrentData(dataDir), false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

const lockWorkDir = (t) => {
  const work = mkdtempSync(join(os.tmpdir(), "rw-identify-lock-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  return { dataDir: join(work, "v1"), lockPath: join(work, ".v1.lock") };
};

test("withBuildLock runs concurrent builds of one data dir one at a time", { timeout: 5000 }, async (t) => {
  const { dataDir, lockPath } = lockWorkDir(t);
  let active = 0;
  let maxActive = 0;
  const build = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 50));
    active -= 1;
  };
  await Promise.all([1, 2, 3].map(() => withBuildLock(dataDir, build)));
  assert.equal(maxActive, 1);
  assert.equal(existsSync(lockPath), false);
});

test("withBuildLock takes over a lock its holder can no longer release", { timeout: 5000 }, async (t) => {
  const exitedPid = spawnSync(process.execPath, ["-e", ""]).pid;
  const longAgo = new Date(Date.now() - 60_000);
  for (const [name, leaveLock] of [
    ["a lock whose process exited", (lockPath) => writeFileSync(lockPath, `${exitedPid}\n`)],
    [
      "a lock left empty by a crash",
      (lockPath) => {
        writeFileSync(lockPath, "");
        utimesSync(lockPath, longAgo, longAgo);
      },
    ],
  ]) {
    const { dataDir, lockPath } = lockWorkDir(t);
    leaveLock(lockPath);
    let built = false;
    await withBuildLock(dataDir, async () => {
      built = true;
    });
    assert.equal(built, true, name);
  }
});

test("withBuildLock releases the lock when the build fails", async (t) => {
  const { dataDir, lockPath } = lockWorkDir(t);
  await assert.rejects(
    withBuildLock(dataDir, async () => {
      throw new Error("download failed");
    }),
    /download failed/,
  );
  assert.equal(existsSync(lockPath), false);
});

test("main skips the build when another caller finishes it while main waits for the lock", { timeout: 5000 }, async (t) => {
  const { dataDir, work } = buildCurrentDataDir();
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const builtDir = join(work, "built");
  renameSync(dataDir, builtDir);
  const lockPath = join(work, ".data.lock");
  writeFileSync(lockPath, `${process.pid}\n`);
  // Without curl on PATH, a rebuild fails at once instead of downloading.
  const emptyBinDir = join(work, "bin");
  mkdirSync(emptyBinDir);
  const originalPath = process.env.PATH;
  process.env.PATH = emptyBinDir;
  t.after(() => {
    process.env.PATH = originalPath;
  });

  // main checks the data and starts waiting for the lock before it yields.
  const ensured = main([], dataDir);
  renameSync(builtDir, dataDir);
  rmSync(lockPath);
  await ensured;
  assert.equal(hasCurrentData(dataDir), true);
});
