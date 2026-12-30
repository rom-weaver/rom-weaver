#!/usr/bin/env node

// The signed list of the files in an `emulator-runtime-ci-<key>` prerelease.
//
// `write` runs in ci.yml's `emulator-runtime-publish` on main. That job signs the manifest and
// publishes it beside the runtimes. `verify` runs on the release pull request, whose reused
// runtimes the release ships. Anyone with write access can create a prerelease under the next
// runtime key. It is immutable at once, so immutability does not show that main built the files. The runtimes count only when:
//   - the prerelease is immutable, so its files cannot change after this check;
//   - main's ci.yml signed the manifest, on a GitHub-hosted runner;
//   - the manifest names this runtime key, so an older signed set cannot stand in for it;
//   - it lists exactly the expected files, with the digests GitHub reports for them.
//
// Usage: published-runtime-manifest.mjs write --key <key> --source <commit> --directory <dir>
//        published-runtime-manifest.mjs verify --key <key> --tag <tag>
// Env (verify): GITHUB_REPOSITORY, GITHUB_SERVER_URL, GH_TOKEN

import { createHash } from "node:crypto";
import { createReadStream, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { certIdentityFor, sourceRefFor, verifyArgs } from "./fetch-verified-wasm.mjs";
import { COMMIT, gh, OIDC_ISSUER } from "./verify-release-pr-build.mjs";

export const RUNTIME_MANIFEST = "emulator-runtime-manifest.json";
const SOURCES = new URL("../emulator-runtime/sources.json", import.meta.url);

// `merge-emulator-sources.sh` leaves one source archive for all platforms.
export const SOURCE_ARCHIVE = "rom-weaver-emulator-sources.tar.gz";

export const runtimeFiles = (platforms) => [
  ...platforms.flatMap((platform) => [`rom-weaver-emulator-${platform}.tar.gz`, `rom-weaver-emulator-${platform}.tar.gz.sha256`]),
  SOURCE_ARCHIVE,
];

const readPlatforms = () => {
  const { platforms } = JSON.parse(readFileSync(SOURCES, "utf8"));
  if (!platforms?.length) throw new Error("sources.json lists no platforms");
  return platforms;
};

const digestOf = async (file) => {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return `sha256:${hash.digest("hex")}`;
};

export async function writeManifest({ key, source, directory, platforms = readPlatforms() }) {
  if (!key) throw new Error("no runtime key");
  if (!COMMIT.test(source ?? "")) throw new Error("no source commit");
  const expected = runtimeFiles(platforms).sort();
  const found = readdirSync(directory).filter((name) => name !== RUNTIME_MANIFEST).sort();
  const missing = expected.filter((name) => !found.includes(name));
  const unexpected = found.filter((name) => !expected.includes(name));
  if (missing.length || unexpected.length) throw new Error(`missing files: ${missing.join(", ") || "none"}; unexpected files: ${unexpected.join(", ") || "none"}`);
  const files = Object.fromEntries(await Promise.all(expected.map(async (name) => [name, await digestOf(join(directory, name))])));
  const path = join(directory, RUNTIME_MANIFEST);
  writeFileSync(path, `${JSON.stringify({ key, source, files }, null, 2)}\n`);
  return path;
}

export function verifyPublishedRuntime({ repository, serverUrl, key, tag, platforms = readPlatforms(), runGh = gh }) {
  const release = JSON.parse(runGh(["api", `repos/${repository}/releases/tags/${tag}`]));
  if (release.immutable !== true) throw new Error(`${tag} is not immutable`);
  const directory = mkdtempSync(join(tmpdir(), "emulator-runtime-manifest-"));
  try {
    runGh(["release", "download", tag, "--repo", repository, "--pattern", RUNTIME_MANIFEST, "--dir", directory]);
    const file = join(directory, RUNTIME_MANIFEST);
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (!COMMIT.test(manifest.source ?? "")) throw new Error("the manifest names no commit");
    // Nothing else in the manifest counts until this passes.
    const event = "push";
    runGh([
      ...verifyArgs({
        file,
        repository,
        identity: certIdentityFor({ serverUrl, repository, event }),
        sourceRef: sourceRefFor({ event }),
        sourceDigest: manifest.source,
      }),
      "--cert-oidc-issuer",
      OIDC_ISSUER,
    ]);
    if (manifest.key !== key) throw new Error(`the manifest is for runtime key ${manifest.key}, not ${key}`);
    const expected = runtimeFiles(platforms).sort();
    if (Object.keys(manifest.files).sort().join("\n") !== expected.join("\n")) throw new Error("the manifest does not list exactly the expected files");
    const published = new Map(release.assets.map(({ name, digest }) => [name, digest]));
    for (const name of expected)
      if (!manifest.files[name] || published.get(name) !== manifest.files[name]) throw new Error(`${name} does not match the signed manifest`);
    return manifest.source;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { key: { type: "string" }, source: { type: "string" }, directory: { type: "string" }, tag: { type: "string" } },
  });
  if (positionals[0] === "write") {
    process.stdout.write(`${await writeManifest(values)}\n`);
  } else if (positionals[0] === "verify") {
    const source = verifyPublishedRuntime({ repository: process.env.GITHUB_REPOSITORY, serverUrl: process.env.GITHUB_SERVER_URL, key: values.key, tag: values.tag });
    process.stdout.write(`${values.tag} was built by main at ${source}\n`);
  } else throw new Error("use write or verify");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
