import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { sourceUrlOf } from "./ensure-emulatorjs.mjs";

const vendorDir = fileURLToPath(new URL("../vendor/", import.meta.url));
const lock = JSON.parse(readFileSync(join(vendorDir, "emulatorjs.lock.json"), "utf8"));

test("a path without a source resolves against the release baseUrl", () => {
  assert.equal(sourceUrlOf(lock, "loader.js"), `${lock.baseUrl}loader.js`);
});

test("a file in a folder resolves to its file name alone", () => {
  const release = { baseUrl: "https://release.test/", sources: {} };
  assert.equal(sourceUrlOf(release, "cores/reports/fceumm.json"), "https://release.test/fceumm.json");
});

test("files downloaded from baseUrl have unique names", () => {
  const names = Object.keys(lock.files)
    .filter((relativePath) => !(relativePath in lock.sources))
    .map((relativePath) => posix.basename(relativePath));
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  assert.ok(names.length > 0, "the stock files have no sources entry");
  assert.deepEqual(repeated, [], "a release cannot hold two assets with one name");
});

test("a path with a source resolves to that URL", () => {
  const url = "https://example.test/release/dolphin-thread-wasm.data";
  const sourced = { baseUrl: "https://release.test/", sources: { "cores/dolphin-thread-wasm.data": url } };
  assert.equal(sourceUrlOf(sourced, "cores/dolphin-thread-wasm.data"), url);
  assert.equal(sourceUrlOf(sourced, "loader.js"), "https://release.test/loader.js");
});

test("every lock source is a hash-pinned rom-weaver file and the vendored bytes match", () => {
  const sourced = Object.entries(lock.sources);
  assert.ok(sourced.length > 0, "the Azahar, Dolphin and PlayStation 2 cores have sources");
  for (const [relativePath, url] of sourced) {
    // A release asset, or a licence at a full commit id: neither moves under the hash.
    assert.match(
      url,
      /^https:\/\/(github\.com\/rom-weaver\/\w+\/releases\/download\/[\w.-]+|raw\.githubusercontent\.com\/rom-weaver\/\w+\/[0-9a-f]{40})\/[\w./-]+$/,
    );
    assert.match(lock.files[relativePath] ?? "", /^[0-9a-f]{64}$/, `${relativePath} has a files hash`);
    const vendored = join(vendorDir, "emulatorjs", "data", relativePath);
    if (!existsSync(vendored)) continue;
    const digest = createHash("sha256").update(readFileSync(vendored)).digest("hex");
    assert.equal(digest, lock.files[relativePath], `${relativePath} matches the lock`);
  }
});
