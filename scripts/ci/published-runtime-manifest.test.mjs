import assert from "node:assert/strict";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeTempDir } from "../test-temp-dirs.mjs";
import { RUNTIME_MANIFEST, runtimeFiles, verifyPublishedRuntime, writeManifest } from "./published-runtime-manifest.mjs";

const REPOSITORY = "rom-weaver/rom-weaver";
const PLATFORMS = ["linux-x64-gnu", "win32-x64"];
const KEY = "0123456789abcdef";
const TAG = `emulator-runtime-ci-${KEY}`;
const SOURCE = "a".repeat(40);

const publish = async (key = KEY) => {
  const directory = makeTempDir("runtime-manifest-");
  for (const name of runtimeFiles(PLATFORMS)) writeFileSync(join(directory, name), name);
  const path = await writeManifest({ key, source: SOURCE, directory, platforms: PLATFORMS });
  const { files } = JSON.parse(readFileSync(path, "utf8"));
  return { path, directory, release: { immutable: true, assets: Object.entries(files).map(([name, digest]) => ({ name, digest })) } };
};

const verify = ({ path, release }, { signed = true, calls = [] } = {}) =>
  verifyPublishedRuntime({
    repository: REPOSITORY,
    serverUrl: "https://github.com",
    key: KEY,
    tag: TAG,
    platforms: PLATFORMS,
    runGh: (args) => {
      calls.push(args);
      if (args[0] === "api") return JSON.stringify(release);
      if (args[0] === "release") copyFileSync(path, join(args[args.indexOf("--dir") + 1], RUNTIME_MANIFEST));
      if (args[0] === "attestation" && !signed) throw new Error("no matching attestation");
      return "";
    },
  });

test("a runtime main signed and published verifies, pinned to ci.yml on main", async () => {
  const calls = [];
  assert.equal(verify(await publish(), { calls }), SOURCE);
  const args = calls.find(([command]) => command === "attestation");
  const flag = (name) => args[args.indexOf(name) + 1];
  assert.equal(flag("--cert-identity"), `https://github.com/${REPOSITORY}/.github/workflows/ci.yml@refs/heads/main`);
  assert.equal(flag("--source-ref"), "refs/heads/main");
  assert.equal(flag("--source-digest"), SOURCE);
  assert.ok(args.includes("--deny-self-hosted-runners"));
});

test("a planted, replaced, or older runtime does not verify", async () => {
  await assert.rejects(async () => verify(await publish(), { signed: false }), /no matching attestation/u);
  await assert.rejects(async () => verify(await publish("fedcba9876543210")), /runtime key/u, "an older signed set under a new tag");

  const mutable = await publish();
  mutable.release.immutable = false;
  assert.throws(() => verify(mutable), /not immutable/u);

  const replaced = await publish();
  replaced.release.assets[0].digest = `sha256:${"0".repeat(64)}`;
  assert.throws(() => verify(replaced), /does not match/u);

  const missing = await publish();
  missing.release.assets.pop();
  assert.throws(() => verify(missing), /does not match/u);
});

test("the manifest covers exactly the runtime files", async () => {
  const { directory } = await publish();
  await writeManifest({ key: KEY, source: SOURCE, directory, platforms: PLATFORMS });
  const [first] = runtimeFiles(PLATFORMS);
  rmSync(join(directory, first));
  await assert.rejects(writeManifest({ key: KEY, source: SOURCE, directory, platforms: PLATFORMS }), new RegExp(`missing files: ${first}; unexpected files: none$`, "u"));
  writeFileSync(join(directory, first), first);
  writeFileSync(join(directory, "extra"), "");
  await assert.rejects(writeManifest({ key: KEY, source: SOURCE, directory, platforms: PLATFORMS }), /missing files: none; unexpected files: extra$/u);
});
