#!/usr/bin/env node
// Pins a newer release of one emulator core fork in emulatorjs.lock.json, NOTICE and about.md.
// Usage: update-emulator-core.mjs <core> [tag]
// Without a tag it takes the newest numbered release that is newer than the pinned one.
// .github/workflows/emulator-core-updates.yml turns the result into a pull request.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const LOCK_FILE = "packages/rom-weaver-webapp/vendor/emulatorjs.lock.json";
const TEXT_FILES = ["packages/rom-weaver-webapp/vendor/emulatorjs/NOTICE", "docs/legal/about.md"];

export const CORES = {
  azahar: { label: "Nintendo 3DS emulator core", numbered: /^emulatorjs-[\d.]+-rw\d+$/, repo: "rom-weaver/azahar" },
  dolphin: { label: "GameCube emulator core", numbered: /^emulatorjs-v\d+\.\d+\.\d+$/, repo: "rom-weaver/dolphin" },
  openps2bios: { label: "PlayStation 2 BIOS", numbered: /^v[\d.]+-rw\.\d+$/, repo: "rom-weaver/OpenPS2BIOS" },
  tabstationtoo: {
    label: "PlayStation 2 emulator core",
    numbered: /^emulatorjs-v\d+\.\d+\.\d+$/,
    repo: "rom-weaver/TabStationToo",
  },
};

const downloadPrefix = (repo) => `https://github.com/${repo}/releases/download/`;
const rawPrefix = (repo) => `https://raw.githubusercontent.com/${repo}/`;

export const pinnedTag = (lock, repo) => {
  const prefix = downloadPrefix(repo);
  const tags = new Set(
    Object.values(lock.sources)
      .filter((url) => url.startsWith(prefix))
      .map((url) => url.slice(prefix.length).split("/")[0]),
  );
  if (tags.size !== 1) throw new Error(`Expected one pinned ${repo} release, found ${tags.size}`);
  return [...tags][0];
};

export const newestNumbered = (releases, numbered, pinned) =>
  releases
    .filter((release) => !(release.draft || release.prerelease) && numbered.test(release.tag_name))
    .filter((release) => release.published_at > pinned.published_at)
    .sort((a, b) => (a.published_at < b.published_at ? 1 : -1))[0];

// Maps each lock entry of the repository to its URL at the new release.
export const movedSources = (lock, { commit, newTag, oldTag, repo }) => {
  const moved = {};
  for (const [file, url] of Object.entries(lock.sources)) {
    const oldDownload = `${downloadPrefix(repo)}${oldTag}/`;
    if (url.startsWith(oldDownload)) moved[file] = `${downloadPrefix(repo)}${newTag}/${url.slice(oldDownload.length)}`;
    else if (url.startsWith(rawPrefix(repo))) {
      const path = url.slice(rawPrefix(repo).length).split("/").slice(1).join("/");
      moved[file] = `${rawPrefix(repo)}${commit}/${path}`;
    }
  }
  return moved;
};

// Two forks can use the same tag name, so only text tied to this repository changes.
export const replaceTag = (text, { newTag, oldTag, repo }) => {
  let result = text;
  for (const path of ["tree", "releases/tag", "releases/download"]) {
    const link = `https://github.com/${repo}/${path}/`;
    for (const end of ["\n", ")", "/", " "]) result = result.replaceAll(`${link}${oldTag}${end}`, `${link}${newTag}${end}`);
    if (result.endsWith(`${link}${oldTag}`)) result = `${result.slice(0, -oldTag.length)}${newTag}`;
  }
  return result.replaceAll(
    `at tag ${oldTag}](https://github.com/${repo}/`,
    `at tag ${newTag}](https://github.com/${repo}/`,
  );
};

const request = async (url, headers = {}) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response;
};

const api = async (path) => {
  const token = process.env.GITHUB_TOKEN;
  const response = await request(`https://api.github.com/repos/${path}`, {
    accept: "application/vnd.github+json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });
  return response.json();
};

const sha256 = async (url) =>
  createHash("sha256")
    .update(Buffer.from(await (await request(url)).arrayBuffer()))
    .digest("hex");

export const updateCore = async ({ core, getJson = api, hashUrl = sha256, root, tag }) => {
  const config = CORES[core];
  if (!config) throw new Error(`Unknown core ${core}; use one of ${Object.keys(CORES).join(", ")}`);
  const { label, numbered, repo } = config;
  const lockPath = join(root, LOCK_FILE);
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const oldTag = pinnedTag(lock, repo);
  const release = tag
    ? await getJson(`${repo}/releases/tags/${encodeURIComponent(tag)}`)
    : newestNumbered(
        await getJson(`${repo}/releases?per_page=100`),
        numbered,
        await getJson(`${repo}/releases/tags/${encodeURIComponent(oldTag)}`),
      );
  if (!release || release.tag_name === oldTag) return null;

  const newTag = release.tag_name;
  const { sha: commit } = await getJson(`${repo}/commits/${encodeURIComponent(newTag)}`);
  const change = { commit, newTag, oldTag, repo };
  const sources = movedSources(lock, change);
  const digests = new Map(release.assets.map((asset) => [asset.browser_download_url, asset.digest]));
  for (const [file, sameName] of Object.entries(sources)) {
    const isAsset = sameName.startsWith(downloadPrefix(repo));
    // The BIOS file name holds its version, so match that one by extension.
    const url =
      isAsset && core === "openps2bios" ? ([...digests.keys()].find((name) => name.endsWith(".bin")) ?? sameName) : sameName;
    if (isAsset && !digests.has(url)) throw new Error(`${newTag} has no file ${url.split("/").at(-1)}`);
    const hash = await hashUrl(url);
    const digest = digests.get(url);
    if (digest && digest !== `sha256:${hash}`) throw new Error(`${url} does not match the digest GitHub lists`);
    lock.sources[file] = url;
    lock.files[file] = hash;
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  for (const file of TEXT_FILES) {
    const path = join(root, file);
    writeFileSync(path, replaceTag(readFileSync(path, "utf8"), change));
  }
  return { label, newTag, oldTag, repo };
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [core, tag] = process.argv.slice(2);
  const result = await updateCore({ core, root: process.cwd(), tag });
  console.log(result ? `${result.repo}: ${result.oldTag} -> ${result.newTag}` : `${core}: no newer release`);
  if (result && process.env.GITHUB_OUTPUT) {
    const lines = Object.entries(result).map(([key, value]) => `${key}=${value}\n`);
    appendFileSync(process.env.GITHUB_OUTPUT, lines.join(""));
  }
}
