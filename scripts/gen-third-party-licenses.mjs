#!/usr/bin/env node
// Generate a build-time third-party attribution bundle from the resolved Cargo
// and npm dependency graphs.
//
// CLI scope: every non-workspace Cargo package reachable from the workspace
// members over normal + build dependency edges, plus the source trees that are
// deliberately inlined into rom-weaver-containers.
// Webapp scope: production npm dependencies and shared identify-data attribution.
// Combined scope: CLI and webapp inventories.
//
// Cargo metadata can fetch missing manifests; npm license texts need installed packages.
// Output uses stable ordering and omits timestamps.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const CRATES_IO_SOURCE = "registry+https://github.com/rust-lang/crates.io-index";
const WEBAPP_ROOT = path.join(REPO_ROOT, "packages", "rom-weaver-webapp");
const WEBAPP_LOCKFILE = path.join(WEBAPP_ROOT, "package-lock.json");
const TARGETS = new Set(["all", "cli", "webapp"]);
const NOTICE_FILES = { combined: "NOTICE", cli: "CLI_NOTICE", webapp: "WEBAPP_NOTICE" };
const PROJECT_NOTICE = [
  "rom-weaver",
  "Copyright (C) 2026 Brandon Casey and rom-weaver contributors",
  "",
  "First-party rom-weaver code is available under either:",
  "",
  "1. GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)",
  "2. Separate commercial terms available from Brandon Casey",
  "",
  "You may use first-party rom-weaver code under the terms of either license. See",
  "LICENSE and COMMERCIAL.md.",
  "",
  "Bundled third-party components remain subject to their own licenses. Release",
  "artifacts include the applicable third-party attribution and license inventory.",
].join("\n");
const WEBAPP_NOTICES_PAGE = `# Notices

This page links to the rom-weaver license and the third-party notices and licenses for every bundled component in the browser app and CLI.

<!-- START doctoc -->
## Table of contents

- [The project license](#the-project-license)
- [Other people's code](#other-peoples-code)
- [The full lists](#the-full-lists)
- [Something looks wrong](#something-looks-wrong)

<!-- END doctoc -->

## The project license

rom-weaver is licensed under the
[GNU Affero General Public License version 3 or later](https://github.com/rom-weaver/rom-weaver/blob/main/LICENSE).
The source code, the full history, the build setup, and the released files all
live in the
[rom-weaver repository](https://github.com/rom-weaver/rom-weaver).

The license text governs your rights and obligations.

## Other people's code

The browser app and the command-line tool are built on open-source components:
React, marked, EmulatorJS, TabStationToo, nod, libarchive, chd-rs, several
compression libraries, and everything those depend on in turn. Each of those keeps its own
license and copyright notice.

The Test page uses a player that began as EmulatorJS's and selected emulator cores,
including a Dolphin (GPL-2.0-or-later) core for GameCube.
Read its [license](/emulatorjs/LICENSE) and [core notice](/emulatorjs/NOTICE),
which links the Dolphin source.

The PlayStation 2 core is TabStationToo, which is PCSX2 compiled to WebAssembly
([license](/emulatorjs/data/licenses/TabStationToo-COPYING.GPLv3.txt)). It starts the
OpenPS2BIOS replacement BIOS ([license](/emulatorjs/data/licenses/OpenPS2BIOS-LICENSE.txt)),
which includes PS2SDK's memory card modules ([license](/emulatorjs/data/licenses/PS2SDK-LICENSE.txt)).

The build generates the inventories from the resolved dependency graphs and the recorded vendored sources. Report missing or incorrect entries through the link below.

## The full lists

The [webapp notice file](/WEBAPP_NOTICE) lists the production npm dependencies and shared identify-data attribution. The [combined notice file](/NOTICE) also lists the Rust engine's dependencies, build dependencies, and vendored components.

Each entry names the component, its version, its license, where the project
lives, and the license or notice files that came with it. They are plain text,
so release tooling, package managers, and automated license checks read
exactly what you are reading.

## Something looks wrong

The generator and the dependency policy are both in the public repository. If
a component, a copyright line, a source link, or a license looks wrong, please
[open an issue](https://github.com/rom-weaver/rom-weaver/issues) and say which
release version and which entry.

Back to the [guide index](../README.md).
`;
// License text file name prefixes (matched case-insensitively, files only).
const LICENSE_FILE_RE = /^(licen[sc]e|copying|unlicense|notice)/i;
const NO_ATTRIBUTION_FILE_RE = /(0bsd|cc0|mit[-_ ]?0|unlicense|wtfpl|public[-_ ]?domain)/i;
// These licenses do not require retaining copyright or attribution notices.
// Expressions containing any other identifier are kept conservatively.
const NO_ATTRIBUTION_LICENSES = new Set(["0BSD", "CC0-1.0", "MIT-0", "Unlicense", "WTFPL"]);
// C code that a -sys crate compiles in carries its own notices, relative to the crate.
const BUNDLED_C_NOTICE_FILES = {
  "libmimalloc-sys": ["mimalloc/LICENSE"],
  // The copyright line is in the README; the LICENSE file is the plain Apache-2.0 text.
  "libsais-sys": ["libsais/LICENSE", "libsais/README.md"],
};

const [outputDirInput, targetArg, targetValue] = process.argv.slice(2);
const target = targetArg === "--target" ? targetValue : (targetArg ?? "all");
if (!outputDirInput || !TARGETS.has(target)) {
  throw new Error(
    "usage: node scripts/gen-third-party-licenses.mjs <output-dir> [--target cli|webapp|all]",
  );
}

const OUTPUT_DIR = path.resolve(process.cwd(), outputDirInput);
const LICENSES_DIR = path.join(OUTPUT_DIR, "third_party", "licenses");

const IN_SOURCE_DEPENDENCIES = [
  {
    name: "libarchive",
    versionFile: path.join(
      REPO_ROOT,
      "crates",
      "rom-weaver-containers",
      "libarchive",
      "vendor",
      "LIBARCHIVE_VERSION",
    ),
    versionKey: "ref",
    sourceKey: "source",
    license: "Apache-2.0 and per-file terms",
    licenseFiles: [
      path.join(
        REPO_ROOT,
        "crates",
        "rom-weaver-containers",
        "libarchive",
        "vendor",
        "libarchive",
        "COPYING",
      ),
    ],
  },
  {
    name: "chd-rs",
    versionFile: path.join(
      REPO_ROOT,
      "crates",
      "rom-weaver-containers",
      "src",
      "chd_rs",
      "CHD_RS_VERSION",
    ),
    versionKey: "upstream-tag",
    sourceKey: "source",
    license: "BSD-3-Clause",
    licenseFiles: [
      path.join(REPO_ROOT, "crates", "rom-weaver-containers", "src", "chd_rs", "LICENSE.md"),
    ],
  },
  {
    name: "nod",
    versionFile: path.join(
      REPO_ROOT,
      "crates",
      "rom-weaver-containers",
      "src",
      "nod",
      "NOD_VERSION",
    ),
    versionKey: "commit",
    sourceKey: "source",
    license: "MIT OR Apache-2.0",
    licenseFiles: [
      path.join(REPO_ROOT, "crates", "rom-weaver-containers", "src", "nod", "LICENSE-APACHE"),
      path.join(REPO_ROOT, "crates", "rom-weaver-containers", "src", "nod", "LICENSE-MIT"),
    ],
  },
  {
    name: "xdvdfs",
    versionFile: path.join(
      REPO_ROOT,
      "crates",
      "rom-weaver-containers",
      "src",
      "xdvdfs",
      "XDVDFS_VERSION",
    ),
    versionKey: "version",
    sourceKey: "source",
    license: "MIT",
    licenseFiles: [
      path.join(REPO_ROOT, "crates", "rom-weaver-containers", "src", "xdvdfs", "LICENSE"),
    ],
  },
  {
    // Public domain, so no attribution is legally owed - but the SDK's coders
    // are linked into every binary, and someone auditing what ships should
    // find it beside the other vendored drops rather than have to read
    // build.rs to learn it is there.
    name: "lzma-sdk",
    versionFile: path.join(
      REPO_ROOT,
      "crates",
      "rom-weaver-containers",
      "lzma-sdk",
      "LZMA_SDK_VERSION",
    ),
    versionKey: "version",
    sourceKey: "source",
    license: "public domain",
    licenseFiles: [
      path.join(REPO_ROOT, "crates", "rom-weaver-containers", "lzma-sdk", "vendor", "lzma-sdk.txt"),
    ],
  },
];
const IDENTIFY_DATA_DIR = path.join(
  REPO_ROOT,
  "crates",
  "rom-weaver-cli",
  "data",
  "identify",
  "v1",
);

// The Libretro database supplies the identify DATs and the cheat shards, so
// one attribution row covers the whole adapted data set.
// The build pins the revision and copies the license text into the data dir.
function identifyDataRows() {
  const indexPath = path.join(IDENTIFY_DATA_DIR, "index.json");
  if (!fs.existsSync(indexPath)) {
    throw new Error(`${indexPath} is missing; run node scripts/ensure-identify-data.mjs first`);
  }
  const libretro = JSON.parse(fs.readFileSync(indexPath, "utf8")).sources?.libretro;
  if (!libretro?.revision || !libretro.licenseFile) {
    throw new Error(`${indexPath} records no Libretro source revision and license file`);
  }
  return [
    {
      kind: "data",
      license: libretro.license,
      licenseFiles: [path.join(IDENTIFY_DATA_DIR, libretro.licenseFile)],
      name: "libretro/libretro-database",
      source: `${libretro.url}/tree/${libretro.revision}`,
      version: libretro.revision,
    },
  ];
}

/**
 * Run `cargo metadata` and parse the JSON document.
 *
 * Deliberately not `--offline`: metadata resolves the graph for every platform,
 * so it needs manifests a single-target build never downloads (e.g. the
 * `cfg(windows)`-gated `anstyle-wincon` when building wasm on Linux CI).
 * `Cargo.lock` still pins versions, so this only permits the fetch.
 */
function loadCargoMetadata() {
  const raw = execFileSync("cargo", ["metadata", "--format-version", "1"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return JSON.parse(raw);
}

/**
 * Walk the resolve graph from the workspace members over normal + build edges,
 * skipping dev-only edges. Returns the set of reachable package ids, excluding
 * all first-party workspace members.
 */
function resolveThirdPartyIds(metadata) {
  const workspaceIds = new Set(metadata.workspace_members);
  const nodesById = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));

  const reached = new Set();
  const queue = [...metadata.workspace_members];
  while (queue.length > 0) {
    const id = queue.pop();
    if (id === undefined) {
      continue;
    }
    const node = nodesById.get(id);
    if (node === undefined) {
      continue;
    }
    for (const dep of node.deps ?? []) {
      const kinds = (dep.dep_kinds ?? []).map((k) => k.kind);
      // Keep an edge if it is a normal (kind === null) or build dependency.
      const isNonDev = kinds.some((kind) => kind === null || kind === "build");
      if (!isNonDev) {
        continue;
      }
      if (!reached.has(dep.pkg)) {
        reached.add(dep.pkg);
        queue.push(dep.pkg);
      }
    }
  }

  for (const id of workspaceIds) reached.delete(id);
  return reached;
}

/** Human-facing Source column value for a package. */
function sourceLabel(pkg) {
  if (!pkg.source) {
    return "local";
  }
  if (pkg.source === CRATES_IO_SOURCE) {
    return "crates.io";
  }
  if (pkg.source.startsWith("git+")) {
    return pkg.source.slice("git+".length);
  }
  if (pkg.source.startsWith("registry+")) {
    return pkg.source.slice("registry+".length);
  }
  return pkg.source;
}

function metadataValue(file, key) {
  const line = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((entry) => entry.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() ?? "unknown";
}

function inSourceRows() {
  return IN_SOURCE_DEPENDENCIES.map((dependency) => ({
    kind: "source",
    name: dependency.name,
    version: metadataValue(dependency.versionFile, dependency.versionKey),
    license: dependency.license,
    source: metadataValue(dependency.versionFile, dependency.sourceKey),
    licenseFiles: dependency.licenseFiles,
  }));
}

function licenseIds(expression) {
  return (expression ?? "UNKNOWN")
    .split(/\s+(?:OR|AND)\s+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

function requiresAttribution(expression) {
  return licenseIds(expression).some((id) => !NO_ATTRIBUTION_LICENSES.has(id));
}

/** Build rows for resolved Cargo packages that require attribution. */
function cargoRows(metadata) {
  const packagesById = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  return [...resolveThirdPartyIds(metadata)]
    .map((id) => packagesById.get(id))
    .filter((pkg) => pkg !== undefined)
    .map((pkg) => ({
      kind: "crate",
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      source: sourceLabel(pkg),
      pkg,
    }))
    .filter((row) => requiresAttribution(row.license));
}

function packageLockKey(packageName, fromKey, packages) {
  let parent = fromKey;
  while (true) {
    const candidate = path.posix.join(parent, "node_modules", packageName);
    if (packages[candidate]) return candidate;
    const marker = parent.lastIndexOf("/node_modules/");
    parent = marker === -1 ? "" : parent.slice(0, marker);
    if (!parent) {
      const rootCandidate = path.posix.join("node_modules", packageName);
      return packages[rootCandidate] ? rootCandidate : undefined;
    }
  }
}

function npmDependencyNames(pkg) {
  const names = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
  ]);
  for (const name of Object.keys(pkg.peerDependencies ?? {})) {
    if (pkg.peerDependenciesMeta?.[name]?.optional !== true) names.add(name);
  }
  return names;
}

function loadWebappRows() {
  const lockfile = JSON.parse(fs.readFileSync(WEBAPP_LOCKFILE, "utf8"));
  const packages = lockfile.packages ?? {};
  const reached = new Set();
  const queue = [{ key: "", pkg: packages[""] }];
  while (queue.length > 0) {
    const current = queue.pop();
    for (const name of npmDependencyNames(current.pkg)) {
      const key = packageLockKey(name, current.key, packages);
      if (!key || reached.has(key)) continue;
      reached.add(key);
      queue.push({ key, pkg: packages[key] });
    }
  }

  return [...reached]
    .map((key) => ({ key, pkg: packages[key] }))
    .filter(({ pkg }) => pkg?.version)
    .map(({ key, pkg }) => ({
      kind: "npm",
      name: key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length),
      version: pkg.version,
      license: pkg.license,
      source: pkg.resolved?.startsWith("https://registry.npmjs.org/")
        ? "npmjs.com"
        : (pkg.resolved ?? "npm"),
      licenseDirs: [path.join(WEBAPP_ROOT, ...key.split("/"))],
    }))
    .filter((row) => requiresAttribution(row.license));
}

/** Candidate directories to scan for a Cargo package's license text files. */
function licenseSearchDirs(pkg) {
  const manifestDir = path.dirname(pkg.manifest_path);
  const dirs = [manifestDir];
  // Local path dependencies can keep their license above the crate manifest.
  if (!pkg.source) {
    dirs.push(path.dirname(manifestDir));
  }
  return dirs;
}

/**
 * Find license text files for a package. Returns a sorted, de-duplicated list
 * of absolute file paths from the first directory with matching files.
 */
function findLicenseFiles(row) {
  const seenNames = new Set();
  const found = [];
  for (const dir of row.licenseDirs ?? licenseSearchDirs(row.pkg)) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !LICENSE_FILE_RE.test(entry.name) ||
        NO_ATTRIBUTION_FILE_RE.test(entry.name)
      ) {
        continue;
      }
      if (seenNames.has(entry.name)) {
        continue;
      }
      seenNames.add(entry.name);
      found.push(path.join(dir, entry.name));
    }
    if (found.length > 0) {
      // Stop at the first directory that yielded matches so a parent-dir
      // fallback never shadows the crate's own files.
      break;
    }
  }
  for (const file of BUNDLED_C_NOTICE_FILES[row.pkg?.name] ?? []) {
    found.push(path.join(path.dirname(row.pkg.manifest_path), file));
  }
  found.sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  return found;
}

/** Recursively remove a directory if it exists. */
function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Build one notice containing the project terms and third-party inventory. */
function renderNotice(rows, scope) {
  const lines = [PROJECT_NOTICE];
  lines.push("");
  lines.push("Third-party components");
  lines.push("");
  lines.push(`This ${scope} build includes third-party components whose declared licenses`);
  lines.push("require retaining attribution or license notices.");
  lines.push("Public-domain and no-attribution-only expressions are omitted.");
  lines.push("");
  lines.push("License texts or SPDX metadata are stored under");
  lines.push("third_party/licenses/.");
  lines.push("");
  const tableRows = [
    ["Component", "Version", "License expression", "Source"],
    ...rows.map((row) => [row.name, row.version, row.license ?? "UNKNOWN", row.source]),
  ];
  const widths = tableRows[0].map((_, column) =>
    Math.max(...tableRows.map((row) => row[column].length)),
  );
  lines.push(`| ${tableRows[0].map((cell, column) => cell.padEnd(widths[column])).join(" | ")} |`);
  lines.push(`| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`);
  for (const row of tableRows.slice(1)) {
    lines.push(`| ${row.map((cell, column) => cell.padEnd(widths[column])).join(" | ")} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function licenseDirName(row) {
  const prefix = row.kind === "crate" ? "" : `${row.kind}-`;
  return `${prefix}${row.name.replaceAll("/", "-")}-${row.version}`;
}

function main() {
  const metadata = loadCargoMetadata();
  const cargo = cargoRows(metadata);
  const source = inSourceRows();
  const npm = target === "cli" ? [] : loadWebappRows();
  // Both delivery targets MUST retain attribution for the shared game data
  // and the PlayStation save-signing code ported into rom-weaver-save.
  const identifyData = [
    ...identifyDataRows(),
    {
      kind: "data",
      name: "RyudoSynbios/game-tools-collection",
      version: "fd8ca0beba05723fcfdb5af83c453ba9bea1221a",
      source:
        "https://github.com/RyudoSynbios/game-tools-collection/tree/fd8ca0beba05723fcfdb5af83c453ba9bea1221a",
      license: "MIT",
      licenseFiles: [
        path.join(
          REPO_ROOT,
          "crates/rom-weaver-save/src/schema/catalog/LICENSE-GAME-TOOLS-COLLECTION",
        ),
      ],
    },
    {
      kind: "data",
      name: "ShuaLyons/thps2-save-editor",
      version: "1a08592fa4ed202aa0b7729ca51cd7128945e6db",
      source:
        "https://github.com/ShuaLyons/thps2-save-editor/tree/1a08592fa4ed202aa0b7729ca51cd7128945e6db",
      license: "MIT",
      licenseFiles: [
        path.join(
          REPO_ROOT,
          "crates/rom-weaver-save/src/schema/catalog/LICENSE-THPS2-SAVE-EDITOR",
        ),
      ],
    },
    {
      kind: "data",
      name: "clickysteve/Oh-Mother-Earthbound-Save-File-Editor",
      version: "6087a2fb4a5cc16df1892b257ab947ba55fc3c1e",
      source:
        "https://github.com/clickysteve/Oh-Mother-Earthbound-Save-File-Editor/tree/6087a2fb4a5cc16df1892b257ab947ba55fc3c1e",
      license: "MIT",
      licenseFiles: [
        path.join(
          REPO_ROOT,
          "crates/rom-weaver-save/src/schema/catalog/LICENSE-OH-MOTHER-EARTHBOUND",
        ),
      ],
    },
    {
      kind: "data",
      name: "ailequal/ffcc-gci",
      version: "c729209f03de86bec95cf11b01bb2a830347b491",
      source:
        "https://github.com/ailequal/ffcc-gci/tree/c729209f03de86bec95cf11b01bb2a830347b491",
      license: "MIT",
      licenseFiles: [
        path.join(
          REPO_ROOT,
          "crates/rom-weaver-save/src/schema/catalog/LICENSE-FFCC-GCI",
        ),
      ],
    },
    {
      kind: "data",
      name: "rempred/LordlyCaliber",
      version: "c3a5055763ba54bf2858d54bcc9a1bc397f6aca7",
      source:
        "https://github.com/rempred/LordlyCaliber/tree/c3a5055763ba54bf2858d54bcc9a1bc397f6aca7",
      license: "MIT",
      licenseFiles: [
        path.join(
          REPO_ROOT,
          "crates/rom-weaver-save/src/schema/catalog/LICENSE-LORDLY-CALIBER",
        ),
      ],
    },
    {
      kind: "source",
      name: "superctr/buram",
      version: "98c27a650be9c8f8e35271f44f5d127ba450edb6",
      source:
        "https://github.com/superctr/buram/blob/98c27a650be9c8f8e35271f44f5d127ba450edb6/buram.c",
      license: "MIT",
      licenseFiles: [path.join(REPO_ROOT, "crates/rom-weaver-save/src/schema/catalog/LICENSE-BURAM")],
    },
    {
      kind: "source",
      name: "bucanero/apollo-ps3",
      version: "4d0bb83d2011048a23f652259d241bf6c3395d60",
      source:
        "https://github.com/bucanero/apollo-ps3/blob/4d0bb83d2011048a23f652259d241bf6c3395d60/source/psv_resign.c",
      license: "GPL-3.0",
      licenseFiles: [path.join(REPO_ROOT, "crates/rom-weaver-save/src/LICENSE-APOLLO-PS3")],
    },
  ];
  // The Test page self-hosts a Dolphin core build; its NOTICE links the source.
  // The release tag comes from the lock's `sources`.
  const emulatorJsLock = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "packages", "rom-weaver-webapp", "vendor", "emulatorjs.lock.json"), "utf8"),
  );
  const dolphinRelease = /^(https:\/\/github\.com\/[^/]+\/[^/]+)\/releases\/download\/([^/]+)\//.exec(
    emulatorJsLock.sources?.["cores/dolphin-thread-wasm.data"] ?? "",
  );
  if (!dolphinRelease) throw new Error("emulatorjs.lock.json has no release source for the Dolphin core");
  const dolphinCore = {
    kind: "source",
    name: "rom-weaver/dolphin",
    version: dolphinRelease[2],
    source: `${dolphinRelease[1]}/tree/${dolphinRelease[2]}`,
    license: "GPL-2.0-or-later",
    licenseFiles: [path.join(REPO_ROOT, "packages", "rom-weaver-webapp", "vendor", "emulatorjs", "NOTICE")],
  };
  const cliRows = [...cargo, ...source, ...identifyData];
  const rowsByScope = {
    cli: cliRows,
    webapp: [...npm, ...identifyData, dolphinCore],
    combined: [...cliRows, ...npm, dolphinCore],
  };
  const scopes =
    target === "all"
      ? ["cli", "webapp", "combined"]
      : target === "webapp"
        ? ["webapp", "combined"]
        : ["cli"];
  const rows = [
    ...new Map(
      scopes.flatMap((scope) => rowsByScope[scope]).map((row) => [licenseDirName(row), row]),
    ).values(),
  ];
  const expectedDirs = new Set();
  const missingLicense = [];
  let copiedDirCount = 0;

  rows.sort((a, b) => {
    const byName = a.name.localeCompare(b.name);
    return byName !== 0 ? byName : a.version.localeCompare(b.version);
  });

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // Copy license files into deterministic per-component directories.
  for (const row of rows) {
    const dirName = licenseDirName(row);
    const targetDir = path.join(LICENSES_DIR, dirName);
    expectedDirs.add(dirName);

    const licenseFiles = row.licenseFiles ?? findLicenseFiles(row);
    if (licenseFiles.length === 0) {
      missingLicense.push(dirName);
      removeDir(targetDir);
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, "LICENSE-SPDX-NOTICE.txt"),
        [
          `Package: ${row.name}`,
          `Version: ${row.version}`,
          `License expression: ${row.license ?? "UNKNOWN"}`,
          `Source: ${row.source}`,
          "",
          "The published package did not include a top-level license file.",
          "The SPDX expression above is retained as the package license metadata.",
          "",
        ].join("\n"),
      );
      copiedDirCount += 1;
      continue;
    }

    // Rewrite the dir from scratch so removed upstream files do not linger.
    removeDir(targetDir);
    fs.mkdirSync(targetDir, { recursive: true });
    for (const src of licenseFiles) {
      // Copy the upstream text but strip per-line trailing whitespace and
      // collapse trailing blank lines. Some crates ship license files with
      // trailing spaces (legally insignificant); the repo's whitespace hook
      // (`git diff --check`) rejects them and the existing tree is clean.
      const text = fs.readFileSync(src, "utf8");
      const cleaned = `${text
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]+$/gm, "")
        .replace(/\n+$/, "")}\n`;
      fs.writeFileSync(path.join(targetDir, path.basename(src)), cleaned);
    }
    copiedDirCount += 1;
  }

  // Prune phantom directories no longer in the graph.
  const pruned = [];
  if (fs.existsSync(LICENSES_DIR)) {
    for (const entry of fs.readdirSync(LICENSES_DIR, { withFileTypes: true })) {
      if (entry.isDirectory() && !expectedDirs.has(entry.name)) {
        removeDir(path.join(LICENSES_DIR, entry.name));
        pruned.push(entry.name);
      }
    }
  } else {
    fs.mkdirSync(LICENSES_DIR, { recursive: true });
  }

  for (const scope of scopes) {
    fs.writeFileSync(
      path.join(OUTPUT_DIR, NOTICE_FILES[scope]),
      renderNotice(rowsByScope[scope], scope),
    );
  }
  if (target === "cli") {
    fs.rmSync(path.join(OUTPUT_DIR, "notices.md"), { force: true });
  } else {
    fs.writeFileSync(path.join(OUTPUT_DIR, "notices.md"), WEBAPP_NOTICES_PAGE);
  }
  for (const filename of Object.values(NOTICE_FILES)) {
    if (!scopes.some((scope) => NOTICE_FILES[scope] === filename)) {
      fs.rmSync(path.join(OUTPUT_DIR, filename), { force: true });
    }
  }
  fs.rmSync(path.join(OUTPUT_DIR, "THIRD_PARTY_LICENSES.md"), { force: true });

  // Deliberately NOT deduped here: this bundle also lands inside the npm
  // platform packages, and `npm pack` deadlocks on a hardlinked tree. Callers
  // that ship the bundle to a browser collapse it themselves - see
  // scripts/dedupe-tree.mjs.

  pruned.sort();
  missingLicense.sort();
  process.stdout.write(
    [
      `Inventory crates: ${cargo.length}`,
      `Inventory in-source components: ${source.length}`,
      target === "cli" ? "" : `Inventory webapp packages: ${npm.length}`,
      `License dirs written: ${copiedDirCount}`,
      `Components without a findable license file: ${missingLicense.length}`,
      missingLicense.length > 0 ? `  ${missingLicense.join(", ")}` : "",
      `Pruned stale dirs: ${pruned.length}`,
      pruned.length > 0 ? `  ${pruned.join(", ")}` : "",
    ]
      .filter((line) => line !== "")
      .join("\n") + "\n",
  );
}

main();
