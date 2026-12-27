import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { makeTempDir } from "../test-temp-dirs.mjs";
import { SOURCE_ARCHIVE } from "./published-runtime-manifest.mjs";

const SCRIPT = fileURLToPath(new URL("merge-emulator-sources.sh", import.meta.url));
const PLATFORMS = JSON.parse(readFileSync(new URL("../emulator-runtime/sources.json", import.meta.url), "utf8")).platforms;
const archiveName = (platform) => `rom-weaver-emulator-sources-${platform}.tar.gz`;
// The merge runs in Linux publish jobs and needs GNU tar.
const skip = process.platform === "linux" ? false : "needs GNU tar";

const merge = (contentFor) => {
  const directory = makeTempDir("emulator-sources-");
  for (const platform of PLATFORMS) {
    const source = makeTempDir("emulator-source-package-");
    mkdirSync(join(source, "archives"));
    writeFileSync(join(source, "archives", "core.tar.gz"), contentFor(platform));
    assert.equal(spawnSync("tar", ["-czf", join(directory, archiveName(platform)), "-C", source, "."]).status, 0);
  }
  const result = spawnSync("bash", [SCRIPT, directory], { encoding: "utf8" });
  return { status: result.status, names: readdirSync(directory).sort(), log: result.stdout + result.stderr };
};

test("matching source archives become the one the manifest expects", { skip }, () => {
  const result = merge(() => "same sources");
  assert.equal(result.status, 0, result.log);
  assert.deepEqual(result.names, [SOURCE_ARCHIVE]);
});

test("a platform with different sources fails and keeps every archive", { skip }, () => {
  const result = merge((platform) => (platform === PLATFORMS.at(-1) ? "other sources" : "same sources"));
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.names, PLATFORMS.map(archiveName).sort());
  assert.match(result.log, /hold different files/u);
});
