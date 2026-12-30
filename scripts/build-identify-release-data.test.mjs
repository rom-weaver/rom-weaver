import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { brotliCompressSync } from "node:zlib";
import { join } from "node:path";
import test from "node:test";
import { makeTempDir } from "./test-temp-dirs.mjs";
import { buildIdentifyReleaseData, parseArgs } from "./build-identify-release-data.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const fixture = ({ grouped = false } = {}) => {
  const root = makeTempDir("rw-identify-release-");
  const input = join(root, "input");
  mkdirSync(input);
  const packs = [
    ["zeta", Buffer.from("RWFP1 zeta fixture")],
    ["alpha", Buffer.from("RWFP1 alpha fixture")],
  ];
  const systems = packs.map(([slug, bytes]) => {
    const file = `${slug}.pack`;
    writeFileSync(join(input, file), bytes);
    writeFileSync(join(input, `${file}.br`), brotliCompressSync(bytes));
    return {
      file,
      platform: slug,
      rawBytes: bytes.length,
      sha256: sha256(bytes),
      slug,
      source: "fixture",
    };
  });
  const groups = grouped
    ? [
        { default: true, id: "core", label: "Core", systems: ["alpha"] },
        {
          default: false,
          id: "optional-computers",
          label: "Computers",
          systems: ["zeta"],
        },
      ]
    : undefined;
  const cheatShard = Buffer.from('{"schemaVersion":1,"system":"nes","games":[]}\n');
  const linkBytes = Buffer.from('{"fixture":"links"}\n');
  writeFileSync(join(input, "rom-hack-links.json"), linkBytes);
  writeFileSync(join(input, "rom-hack-links.json.br"), brotliCompressSync(linkBytes));
  const hackLinks = { file: "rom-hack-links.json", sha256: sha256(linkBytes) };
  writeFileSync(join(input, "cheats-alpha.json"), cheatShard);
  writeFileSync(join(input, "cheats-alpha.json.br"), brotliCompressSync(cheatShard));
  const cheats = [
    {
      cheatSystem: "nes",
      file: "cheats-alpha.json",
      platform: "alpha",
      rawBytes: cheatShard.length,
      sha256: sha256(cheatShard),
      slug: "alpha",
    },
  ];
  writeFileSync(join(input, "libretro-database-LICENSE"), "fixture license\n");
  const sources = { libretro: { licenseFile: "libretro-database-LICENSE", revision: "fixture" } };
  writeFileSync(
    join(input, "index.json"),
    `${JSON.stringify({ cheats, checksumRoutes: { file: "checksum-routes.bin" }, titleIndex: { file: "title-index.json" }, hackLinks, format: "fixture", groups, sources, systems })}\n`,
  );
  writeFileSync(join(input, "checksum-routes.bin"), Buffer.from("RWCR1 fixture router"));
  writeFileSync(join(input, "checksum-routes.bin.br"), Buffer.from("RWCR1 fixture router br"));
  writeFileSync(join(input, "title-index.json"), Buffer.from("{} fixture title index"));
  writeFileSync(join(input, "title-index.json.br"), Buffer.from("{} fixture title index br"));
  writeFileSync(
    join(input, "catalog.json"),
    `${JSON.stringify({ format: "fixture-catalog", platforms: systems.map((entry) => ({ packSlug: entry.slug })) })}\n`,
  );
  return { input, root };
};

test("builds deterministic Brotli packs and a stable release archive", () => {
  const { input, root } = fixture();
  const first = buildIdentifyReleaseData({
    archive: join(root, "first.tar.br"),
    input,
    out: join(root, "first"),
  });
  const second = buildIdentifyReleaseData({
    archive: join(root, "second.tar.br"),
    input,
    out: join(root, "second"),
  });
  assert.deepEqual(readFileSync(first.archive), readFileSync(second.archive));

  const index = JSON.parse(readFileSync(join(first.dataDir, "index.json"), "utf8"));
  assert.deepEqual(
    index.systems.map((system) => system.slug),
    ["alpha", "zeta"],
  );
  for (const system of index.systems) {
    assert.equal(system.brotliFile, `packs/${system.slug}.pack.br`);
    const compressed = readFileSync(join(first.dataDir, system.brotliFile));
    assert.equal(system.brotliBytes, compressed.length);
    assert.equal(system.brotliSha256, sha256(compressed));
  }
});

test("writes a built-in tree that holds the optional groups too", () => {
  const { input, root } = fixture({ grouped: true });
  const result = buildIdentifyReleaseData({
    archive: join(root, "identify.tar.br"),
    input,
    out: join(root, "release"),
    tree: true,
  });

  const index = JSON.parse(readFileSync(join(result.builtin, "index.json"), "utf8"));
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const entry of index.systems) assert.equal(entry.release, version);
  assert.deepEqual(
    index.systems.map((system) => system.slug),
    ["alpha", "zeta"],
  );
  for (const system of index.systems) assert.ok(existsSync(join(result.builtin, system.brotliFile)));
  assert.ok(existsSync(join(result.builtin, "cheats", "alpha.json.br")));
  assert.ok(existsSync(join(result.builtin, "libretro-database-LICENSE")));
});

test("creates a missing release archive directory", () => {
  const { input, root } = fixture();
  const archive = join(root, "target", "rom-weaver-identify-data.tar.br");
  const result = buildIdentifyReleaseData({
    archive,
    input,
    out: join(root, "release"),
  });
  assert.equal(result.archive, archive);
  assert.ok(readFileSync(archive).length > 0);
});

test("tree-only builds the share trees and no archive", () => {
  const { input, root } = fixture({ grouped: true });
  const archive = join(root, "target", "rom-weaver-identify-data.tar.br");
  const result = buildIdentifyReleaseData({
    archive,
    input,
    out: join(root, "release"),
    tree: true,
  });
  assert.equal(result.archive, null);
  assert.equal(result.sha256, null);
  assert.equal(result.optional[0].archive, null);
  assert.ok(existsSync(join(result.dataDir, "index.json")));
  assert.ok(existsSync(join(result.optional[0].dataDir, "index.json")));
  assert.equal(existsSync(join(root, "target")), false);
});

test("--tree-only is the CI spelling of the tree option", () => {
  assert.equal(parseArgs(["--tree-only"]).tree, true);
  assert.equal(parseArgs([]).tree, false);
  assert.throws(() => parseArgs(["--tree"]), /unknown argument: --tree/);
});

test("separates default packs from complete optional group archives", () => {
  const { input, root } = fixture({ grouped: true });
  const result = buildIdentifyReleaseData({
    archive: join(root, "rom-weaver-identify-data.tar.br"),
    input,
    out: join(root, "release"),
  });
  assert.deepEqual(
    JSON.parse(readFileSync(join(result.dataDir, "index.json"), "utf8")).systems.map(
      ({ slug }) => slug,
    ),
    ["alpha"],
  );
  assert.equal(result.optional.length, 1);
  assert.equal(result.optional[0].group, "optional-computers");
  const optionalIndex = JSON.parse(
    readFileSync(join(result.optional[0].dataDir, "index.json"), "utf8"),
  );
  assert.deepEqual(
    optionalIndex.systems.map(({ slug }) => slug),
    ["zeta"],
  );
  assert.deepEqual(
    optionalIndex.groups.map(({ id }) => id),
    ["optional-computers"],
  );
});

test("rejects a raw pack that does not match its index integrity fields", () => {
  const { input, root } = fixture();
  writeFileSync(join(input, "alpha.pack"), "tampered");
  assert.throws(
    () =>
      buildIdentifyReleaseData({
        archive: join(root, "data.tar.br"),
        input,
        out: join(root, "out"),
      }),
    /does not match index\.json/u,
  );
});

test("rejects a Brotli sidecar that does not match its raw pack", () => {
  const { input, root } = fixture();
  writeFileSync(join(input, "alpha.pack.br"), brotliCompressSync(Buffer.from("tampered")));
  assert.throws(
    () =>
      buildIdentifyReleaseData({
        archive: join(root, "data.tar.br"),
        input,
        out: join(root, "out"),
      }),
    /does not match alpha\.pack/u,
  );
});

test("release indexes drop the browser-only checksum router and title index", () => {
  const { input, root } = fixture({ grouped: true });
  const built = buildIdentifyReleaseData({
    archive: join(root, "default.tar.br"),
    input,
    out: join(root, "out"),
  });
  const index = JSON.parse(readFileSync(join(built.dataDir, "index.json"), "utf8"));
  assert.ok(!("checksumRoutes" in index));
  assert.ok(!("titleIndex" in index));
  assert.ok(built.optional.length > 0);
  for (const optional of built.optional) {
    const optionalIndex = JSON.parse(readFileSync(join(optional.dataDir, "index.json"), "utf8"));
    assert.ok(!("checksumRoutes" in optionalIndex), optional.group);
    assert.ok(!("titleIndex" in optionalIndex), optional.group);
    assert.ok(!existsSync(join(optional.dataDir, "checksum-routes.bin")), optional.group);
    assert.ok(!existsSync(join(optional.dataDir, "title-index.json")), optional.group);
  }
  assert.ok(!existsSync(join(built.dataDir, "checksum-routes.bin")));
  assert.ok(!existsSync(join(built.dataDir, "title-index.json")));
});

test("only the default release tree carries the ROM hack links", () => {
  const { input, root } = fixture({ grouped: true });
  const options = { archive: join(root, "default.tar.br"), input, out: join(root, "out") };
  const built = buildIdentifyReleaseData(options);
  const readIndex = (dataDir) => JSON.parse(readFileSync(join(dataDir, "index.json"), "utf8"));
  assert.equal(readIndex(built.dataDir).hackLinks.file, "rom-hack-links.json");
  assert.ok(existsSync(join(built.dataDir, "rom-hack-links.json.br")));
  for (const optional of built.optional) {
    assert.ok(!("hackLinks" in readIndex(optional.dataDir)), optional.group);
    assert.ok(!existsSync(join(optional.dataDir, "rom-hack-links.json.br")), optional.group);
  }
  writeFileSync(join(input, "rom-hack-links.json"), "{}\n");
  assert.throws(() => buildIdentifyReleaseData(options), /rom-hack-links\.json does not match index\.json/u);
});

test("cheat shards ride in the group that owns their platform pack", () => {
  const { input, root } = fixture({ grouped: true });
  const result = buildIdentifyReleaseData({
    archive: join(root, "rom-weaver-identify-data.tar.br"),
    input,
    out: join(root, "release"),
  });
  const index = JSON.parse(readFileSync(join(result.dataDir, "index.json"), "utf8"));
  assert.equal(result.cheats, 1);
  assert.equal(index.cheats.length, 1);
  assert.equal(index.cheats[0].brotliFile, "cheats/alpha.json.br");
  const shard = join(result.dataDir, "cheats", "alpha.json.br");
  assert.ok(existsSync(shard));
  assert.equal(index.cheats[0].brotliSha256, sha256(readFileSync(shard)));
  assert.ok(!existsSync(join(result.dataDir, "cheats-alpha.json")));
  const optionalIndex = JSON.parse(
    readFileSync(join(result.optional[0].dataDir, "index.json"), "utf8"),
  );
  assert.deepEqual(optionalIndex.cheats, []);
  assert.equal(result.optional[0].cheats, 0);
  for (const dataDir of [result.dataDir, result.optional[0].dataDir]) {
    assert.equal(readFileSync(join(dataDir, "libretro-database-LICENSE"), "utf8"), "fixture license\n");
  }
});

test("refuses a data dir that lost the Libretro license text", () => {
  const { input, root } = fixture();
  rmSync(join(input, "libretro-database-LICENSE"));
  assert.throws(
    () =>
      buildIdentifyReleaseData({
        archive: join(root, "rom-weaver-identify-data.tar.br"),
        input,
        out: join(root, "release"),
      }),
    /libretro-database-LICENSE is missing/u,
  );
});

test("rejects a cheat shard that does not match its index integrity fields", () => {
  const { input, root } = fixture();
  writeFileSync(join(input, "cheats-alpha.json"), "{}\n");
  assert.throws(
    () =>
      buildIdentifyReleaseData({
        archive: join(root, "rom-weaver-identify-data.tar.br"),
        input,
        out: join(root, "release"),
      }),
    /cheats-alpha\.json does not match index\.json/u,
  );
});
