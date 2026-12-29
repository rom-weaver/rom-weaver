import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { injectManifest } from "workbox-build";
import { WHATS_NEW_ROUTE } from "../../src/webapp/workflow-seo.mjs";
import { initialPrecacheUrls } from "../offline-downloads.mjs";
import { revisionUnhashedAssets } from "../precache-revisions.mjs";
import { expectedTransferBytes } from "./transfer-size.mjs";

// Workbox strips per-entry sizes, so the build writes them to `precache-sizes.json` at the dist root.
// The root keeps it out of the precache globs.
// `sizeBytes` is the stored size; `transferSizeBytes` is the bytes the host sends (see transfer-size.mjs).
const PRECACHE_SIZES_FILENAME = "precache-sizes.json";

const writePrecacheSizes = (distDir) => (manifestEntries) => {
  const sizes = {};
  for (const entry of manifestEntries) {
    if (typeof entry.size === "number") {
      sizes[entry.url] = { sizeBytes: entry.size, transferSizeBytes: entry.transferSizeBytes ?? entry.size };
    }
  }
  fs.writeFileSync(path.join(distDir, PRECACHE_SIZES_FILENAME), `${JSON.stringify(sizes)}\n`);
  return { manifest: manifestEntries };
};

const PAGE_PACK_PATTERN = /^offline-pages-[0-9a-f]{16}\.json$/;

// Each release changes the changelog on this page. In the shared pack, it would make every install download all pages again.
const CHANGELOG_PAGE = `${WHATS_NEW_ROUTE.slug}/index.html`;

/** Writes the HTML of `pages` to one hashed file, keyed by entry URL. Returns the entries that name it. */
const writePagePack = (distDir, pages) => {
  if (!pages.length) return [];
  const json = JSON.stringify(
    Object.fromEntries(pages.map(({ url }) => [url, fs.readFileSync(path.join(distDir, url), "utf8")])),
  );
  const pack = `assets/offline-pages-${createHash("sha256").update(json).digest("hex").slice(0, 16)}.json`;
  const packPath = path.join(distDir, pack);
  fs.writeFileSync(packPath, json);
  // Each page's download size is its share of the compressed pack.
  const transferShare = expectedTransferBytes(packPath) / pages.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
  return pages.map((page) => ({
    ...page,
    pack,
    transferSizeBytes: Math.round(page.sizeBytes * transferShare),
  }));
};

/**
 * Writes the HTML of every deferred page to hashed `assets/offline-pages-*.json` packs.
 * What's new gets its own pack, and the other pages share one.
 * Fetching each page by its own URL would add over 100 requests to an install.
 */
const packDeferredPages = (distDir) => (entries) => {
  const assetsDir = path.join(distDir, "assets");
  // A restamp rewrites the pages, so the packs of the previous stamp are stale.
  for (const name of fs.readdirSync(assetsDir)) {
    if (PAGE_PACK_PATTERN.test(name)) fs.rmSync(path.join(assetsDir, name));
  }
  const pages = entries.filter((entry) => !entry.install && entry.url.endsWith("/index.html"));
  const isChangelog = ({ url }) => url === CHANGELOG_PAGE;
  const packed = new Map(
    [pages.filter((page) => !isChangelog(page)), pages.filter(isChangelog)]
      .flatMap((group) => writePagePack(distDir, group))
      .map((entry) => [entry.url, entry]),
  );
  return { manifest: entries.map((entry) => packed.get(entry.url) ?? entry) };
};

const preparePrecacheEntries = (distDir) => (entries) => {
  const initial = initialPrecacheUrls(distDir);
  const manifest = entries.map((entry) => ({
    ...entry,
    install: initial.has(entry.url),
    sizeBytes: entry.size,
    // The wasm sidecar exists by now: the sidecar plugin runs before the channel stamp that injects.
    transferSizeBytes: expectedTransferBytes(path.join(distDir, entry.url)),
  }));
  return { manifest };
};

/** Writes `swDest` from `swSrc` with the `distDir` precache manifest injected, plus `precache-sizes.json`. */
export const injectPrecacheManifest = async ({ distDir, swDest, swSrc }) => {
  // swSrc MUST still hold the self.__WB_MANIFEST placeholder, so a restamp injects from the saved template.
  const { warnings } = await injectManifest({
    // Hashed asset names already change with their bytes; only the rest need a revision.
    dontCacheBustURLsMatching: /^assets\//,
    globDirectory: distDir,
    // The checksum router, title and game ID indexes, and ROM hack links are warm-up
    // data, like the packs. Their raw files and Brotli sidecars stay out of the precache.
    globIgnores: [
      "**/*.map",
      "assets/identify-*.pack.br",
      "assets/identify-*.bin",
      "assets/identify-*.bin.br",
      "assets/identify-cheats-*.json",
      "assets/identify-cheats-*.json.br",
      "assets/identify-title-index.json",
      "assets/identify-title-index.json.br",
      "assets/identify-serial-index.json",
      "assets/identify-serial-index.json.br",
      "assets/identify-rom-hack-links.json",
      "assets/identify-rom-hack-links.json.br",
      "assets/offline-pages-*.json",
    ],
    globPatterns: [
      // Every route ships its own prerendered document, so precache them all:
      // offline, a route the user has not visited yet has nothing in the runtime
      // cache, and without its own shell it falls back to the patcher one and
      // hydrates through a mismatch. Only the directory-index copy is listed -
      // the `<slug>.html` twin is the same bytes, and the service worker looks
      // routes up by the index form (see matchRouteDocument).
      "index.html",
      "**/index.html",
      "404.html",
      "manifest.json",
      "build-info.js",
      "rom-weaver-*.schema.json",
      "docs.md",
      "docs/*.md",
      "NOTICE",
      "WEBAPP_NOTICE",
      "emulatorjs/LICENSE",
      "emulatorjs/NOTICE",
      "emulatorjs/bios/*.rom",
      "emulatorjs/bios/*.bin",
      "logo.svg",
      "first-create.zip",
      "first-weave.zip",
      "favicon.ico",
      "favicon*.png",
      "favicon*.svg",
      "apple-touch-icon.png",
      "hello-world.nes",
      "modified-world.nes",
      "assets/**/*.{css,js,mjs,json,png,svg,jpg,jpeg,webp,woff2,wasm}",
      "docs/screenshots/*.{avif,webp}",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
    ],
    // Manifest revisions track precached shell assets; identify packs load
    // through background warm-up or on demand, outside the precache.
    manifestTransforms: [
      (entries) => revisionUnhashedAssets()(entries, undefined, distDir),
      preparePrecacheEntries(distDir),
      packDeferredPages(distDir),
      writePrecacheSizes(distDir),
    ],
    // Large WASM entries MUST remain in the deferred manifest for the offline installer.
    maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
    swDest,
    swSrc,
  });
  // An oversized entry only warns and drops out of the precache, so this fails the build.
  const oversized = warnings.filter((warning) => warning.includes("maximumFileSizeToCacheInBytes"));
  if (oversized.length) throw new Error(`[rom-weaver] precache: ${oversized.join("\n")}`);
  for (const warning of warnings) console.warn(`[rom-weaver] precache: ${warning}`);
};
