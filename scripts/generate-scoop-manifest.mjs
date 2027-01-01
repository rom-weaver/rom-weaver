#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const [version, checksumDirectory, output = "bucket/rom-weaver.json"] = process.argv.slice(2);
if (!version || !checksumDirectory) {
  throw new Error("usage: generate-scoop-manifest.mjs <version> <checksum-directory> [output]");
}

const platforms = {
  "64bit": "win32-x64-msvc",
  "32bit": "win32-ia32-msvc",
  arm64: "win32-arm64-msvc",
};
const checksums = Object.fromEntries(
  Object.entries(platforms).map(([architecture, platform]) => {
    const asset = `rom-weaver-${platform}.tar.gz`;
    const checksum = readFileSync(resolve(checksumDirectory, `${asset}.sha256`), "utf8").match(
      /^[a-f0-9]{64}/,
    )?.[0];
    if (!checksum) throw new Error(`invalid checksum for ${asset}`);
    return [architecture, { asset, checksum }];
  }),
);
const docsAsset = "rom-weaver-cli-assets.zip";
const docsChecksum = readFileSync(
  resolve(checksumDirectory, `${docsAsset}.sha256`),
  "utf8",
).match(/^[a-f0-9]{64}/)?.[0];
if (!docsChecksum) throw new Error(`invalid checksum for ${docsAsset}`);

const rootDescription = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"),
).description;
if (typeof rootDescription !== "string" || !rootDescription.trim()) {
  throw new Error("missing description in root package.json");
}

// Scoop extracts the binary tar.gz itself (fetching 7-Zip on demand). The
// identify data is built into the binary. Windows has no standard manpath.
// So the documentation zip goes into the app's private docs directory.
const manifest = {
  version,
  description: rootDescription,
  homepage: "https://rom-weaver.com",
  license: "AGPL-3.0-or-later",
  architecture: Object.fromEntries(
    Object.entries(checksums).map(([architecture, { asset, checksum }]) => [
      architecture,
      {
        url: [
          `https://github.com/rom-weaver/rom-weaver/releases/download/v${version}/${asset}`,
          `https://github.com/rom-weaver/rom-weaver/releases/download/v${version}/${docsAsset}`,
        ],
        hash: [checksum, docsChecksum],
      },
    ]),
  ),
  bin: "rom-weaver.exe",
  installer: {
    script: [
      `$docsArchive = Join-Path $dir "${docsAsset}"`,
      '$docsDir = Join-Path $dir "docs"',
      "Expand-Archive -LiteralPath $docsArchive -DestinationPath $docsDir -Force",
      "Remove-Item $docsArchive -Force",
    ],
  },
};

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
