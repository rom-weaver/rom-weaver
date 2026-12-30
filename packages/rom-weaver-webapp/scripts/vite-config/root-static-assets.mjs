import fs from "node:fs";
import path from "node:path";
import { MARKDOWN_ROUTES } from "../../functions/markdown-routes.js";
import { SITE_SAMPLE_PATHS } from "../../src/webapp/docs-routing.mjs";
import {
  LEGACY_WORKFLOW_ROUTES,
  WHATS_NEW_ROUTE,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_LOCALES,
  WORKFLOW_SEO_ROUTES,
} from "../../src/webapp/workflow-seo.mjs";
import { DOCS_SCREENSHOT_NAMES } from "../docs-screenshot-manifest.mjs";
import { createFirstSampleAssetFiles } from "../first-sample-assets.mjs";
import { readRouteSocialCards } from "../route-social-cards.mjs";
import { generatedChannelAssetPath, generatedSocialPreviewPath } from "../generated-icon-assets.mjs";
import { createRootManifestSource, PRODUCTION_SITE_ORIGIN, rootManifestSourcePath } from "./channel.mjs";
import { identifyDataSources } from "./identify-data.mjs";
import { repoRoot, rootDir } from "./paths.mjs";

const rootAssetDir = path.join(rootDir, "src", "assets", "app", "root");
const docsScreenshotSources = Object.fromEntries(
  DOCS_SCREENSHOT_NAMES.map((name) => [`/docs/screenshots/${name}`, path.join(repoRoot, "docs", "screenshots", name)]),
);

// llms.txt is authored against production. Every link is rewritten to the
// deployment serving it; repository and raw.githubusercontent.com links stay put.
export const createLlmsSource = (sourcePath, siteOrigin) =>
  fs.readFileSync(sourcePath, "utf8").replaceAll(PRODUCTION_SITE_ORIGIN, siteOrigin);

const CHANNEL_ICON_NAMES = [
  "apple-touch-icon.png",
  "favicon.ico",
  "favicon-32x32.png",
  "favicon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "logo.svg",
];
// Engines look for the key at a path named after it.
const indexNowKeyPath = path.join(rootAssetDir, "indexnow-key.txt");
const llmsSourcePath = path.join(rootAssetDir, "llms.txt");

const channelIconSources = (channel, iconDir) =>
  Object.fromEntries(CHANNEL_ICON_NAMES.map((name) => [`/${name}`, generatedChannelAssetPath(channel, name, iconDir)]));

// All channels share these. The build writes them once, and a channel stamp leaves them alone.
const neutralRootStaticAssetSources = () => ({
  "/auth.md": path.join(rootAssetDir, "auth.md"),
  // The Docker image rewrites this one from ROM_WEAVER_DEFAULT_* variables; see docker-entrypoint.sh.
  "/host-config/settings.js": path.join(rootAssetDir, "host-config", "settings.js"),
  "/_redirects": path.join(rootAssetDir, "_redirects"),
  [`/${fs.readFileSync(indexNowKeyPath, "utf8").trim()}.txt`]: indexNowKeyPath,
  "/install.sh": path.join(repoRoot, "install.sh"),
  "/emulatorjs/LICENSE": path.join(rootDir, "vendor", "emulatorjs", "LICENSE"),
  "/emulatorjs/NOTICE": path.join(rootDir, "vendor", "emulatorjs", "NOTICE"),
  "/rom-weaver-bundle-v1.schema.json": path.join(repoRoot, "docs", "rom-weaver-bundle-v1.schema.json"),
  "/rom-weaver-bundle-v2.schema.json": path.join(repoRoot, "docs", "rom-weaver-bundle-v2.schema.json"),
  "/rom-weaver-weave-v1.schema.json": path.join(repoRoot, "docs", "rom-weaver-weave-v1.schema.json"),
  "/rom-weaver-weave-v2.schema.json": path.join(repoRoot, "docs", "rom-weaver-weave-v2.schema.json"),
  "/social-preview.avif": generatedSocialPreviewPath("social-preview.avif"),
  "/social-preview.png": generatedSocialPreviewPath("social-preview.png"),
  "/social-preview.webp": generatedSocialPreviewPath("social-preview.webp"),
  ...Object.fromEntries(readRouteSocialCards().map((card) => [`/${card.path}`, generatedSocialPreviewPath(card.path)])),
  ...identifyDataSources,
  ...docsScreenshotSources,
  ...Object.fromEntries(SITE_SAMPLE_PATHS.map((file) => [`/${file}`, path.join(repoRoot, file)])),
});

export const rootStaticAssetSourcesForChannel = (channel) => ({
  ...neutralRootStaticAssetSources(),
  ...channelIconSources(channel),
  "/llms.txt": llmsSourcePath,
  "/manifest.json": rootManifestSourcePath,
});

export const writeNeutralRootStaticAssets = (distDir) => {
  for (const [assetPath, sourcePath] of Object.entries(neutralRootStaticAssetSources())) {
    const outputPath = path.join(distDir, assetPath);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(sourcePath, outputPath);
  }
  fs.appendFileSync(path.join(distDir, "_redirects"), pageSlashRedirects());
};

const pageSlashRedirects = () =>
  `\n# Trailing-slash duplicates of the published pages.\n${slashRedirectTargets()
    .map((route) => `${route}/ ${route} 301\n`)
    .join("")}`;

/** Writes the channel's root files: its icons, the web app manifest, and llms.txt. */
export const writeChannelRootStaticAssets = (distDir, { channel, channelLabel, iconDir, siteOrigin }) => {
  for (const [assetPath, sourcePath] of Object.entries(channelIconSources(channel, iconDir))) {
    fs.copyFileSync(sourcePath, path.join(distDir, assetPath));
  }
  fs.writeFileSync(path.join(distDir, "manifest.json"), createRootManifestSource(channel, channelLabel));
  fs.writeFileSync(path.join(distDir, "llms.txt"), createLlmsSource(llmsSourcePath, siteOrigin));
};
export const generatedSampleAssetPaths = new Set([
  "/first-create.zip",
  "/first-weave.zip",
  "/hello-world.nes",
  "/modified-world.nes",
]);
let generatedSampleAssets;
export const getGeneratedSampleAsset = (requestPath) => {
  if (!generatedSampleAssetPaths.has(requestPath)) return null;
  generatedSampleAssets ||= createFirstSampleAssetFiles();
  return generatedSampleAssets.get(requestPath.slice(1));
};
export const generatedLicenseAssetSources = {
  "/NOTICE": path.join(rootDir, "src", "wasm", "NOTICE"),
  "/WEBAPP_NOTICE": path.join(rootDir, "src", "wasm", "WEBAPP_NOTICE"),
};
const setRootStaticAssetContentType = (requestPath, res) => {
  if (requestPath.endsWith(".html")) res.setHeader("Content-Type", "text/html; charset=utf-8");
  else if (requestPath.endsWith(".json")) res.setHeader("Content-Type", "application/json; charset=utf-8");
  else if (requestPath.endsWith(".js")) res.setHeader("Content-Type", "text/javascript; charset=utf-8");
  else if (requestPath.endsWith(".sh")) res.setHeader("Content-Type", "text/plain; charset=utf-8");
  else if (requestPath.endsWith(".txt")) res.setHeader("Content-Type", "text/plain; charset=utf-8");
  else if (requestPath.endsWith(".md")) res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  else if (requestPath.endsWith(".avif")) res.setHeader("Content-Type", "image/avif");
  else if (requestPath.endsWith(".png")) res.setHeader("Content-Type", "image/png");
  else if (requestPath.endsWith(".zip")) res.setHeader("Content-Type", "application/zip");
  else if (requestPath.endsWith(".webp")) res.setHeader("Content-Type", "image/webp");
  else if (requestPath.endsWith(".svg")) res.setHeader("Content-Type", "image/svg+xml");
  else if (requestPath.endsWith(".ico")) res.setHeader("Content-Type", "image/x-icon");
  else if (/\.(?:pack|chd|rvz|zcci|bps|ips|ups|xdelta)$/.test(requestPath))
    res.setHeader("Content-Type", "application/octet-stream");
  else if (requestPath.endsWith("LICENSE") || requestPath.endsWith("NOTICE")) {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
  }
};

/** Each published page's canonical path. The host redirects that path plus `/` to it. */
const slashRedirectTargets = () => [
  ...[...MARKDOWN_ROUTES.map(({ path: routePath }) => routePath), `/${WHATS_NEW_ROUTE.slug}`].filter(
    (routePath) => routePath !== "/",
  ),
  ...WORKFLOW_LOCALES.flatMap((locale) => [
    `/${locale.prefix}`,
    ...[...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]
      .filter(({ slug }) => slug)
      .map(({ slug }) => `/${locale.prefix}/${slug}`),
  ]),
];

// Paths the host answers with a redirect: `_redirects` 30x rules, including the build's trailing-slash ones.
// The service worker sends these to the network when online, so redirects run. Offline, it still serves the cached copy.
export const redirectSourcePaths = () => {
  const paths = new Set();
  for (const line of fs.readFileSync(path.join(rootAssetDir, "_redirects"), "utf8").split("\n")) {
    const match = /^(\/\S*)\s+\S+\s+30[1278]\s*$/.exec(line.trim());
    if (match && !/[*:]/.test(match[1])) paths.add(match[1]);
  }
  for (const routePath of slashRedirectTargets()) paths.add(`${routePath}/`);
  return [...paths];
};

const applyRootStaticAssetMiddleware = (middlewares, channel, channelLabel, siteOrigin) => {
  // Resolved on first request, so the stamp's prerender server never needs the generated icons.
  let rootStaticAssetSources;
  middlewares.use((req, res, next) => {
    rootStaticAssetSources ??= rootStaticAssetSourcesForChannel(channel);
    const requestPath = req.url ? req.url.split("?")[0] : "";
    const markdown = requestPath.endsWith(".md");
    const legacySlug = requestPath.replace(/^\//, "").replace(/(?:\/index\.html|\/|\.html|\.md)$/, "");
    const destination = Object.hasOwn(LEGACY_WORKFLOW_ROUTES, legacySlug) && LEGACY_WORKFLOW_ROUTES[legacySlug];
    if (destination && (!markdown || Object.values(WORKFLOW_SEO_ROUTES).some(({ slug }) => slug === destination))) {
      res.writeHead(301, { Location: `/${destination}${markdown ? ".md" : ""}${req.url.slice(requestPath.length)}` });
      res.end();
      return;
    }
    const generatedSampleAsset = getGeneratedSampleAsset(requestPath);
    const sourcePath = rootStaticAssetSources[requestPath] ?? generatedLicenseAssetSources[requestPath];
    if (!(generatedSampleAsset || sourcePath)) {
      next();
      return;
    }
    if (generatedSampleAsset) {
      res.statusCode = 200;
      setRootStaticAssetContentType(requestPath, res);
      res.setHeader("Cache-Control", "no-cache");
      res.end(generatedSampleAsset);
      return;
    }
    if (requestPath === "/manifest.json") {
      res.statusCode = 200;
      setRootStaticAssetContentType(requestPath, res);
      res.setHeader("Cache-Control", "no-cache");
      res.end(createRootManifestSource(channel, channelLabel));
      return;
    }
    if (requestPath === "/llms.txt") {
      res.statusCode = 200;
      setRootStaticAssetContentType(requestPath, res);
      res.setHeader("Cache-Control", "no-cache");
      res.end(createLlmsSource(sourcePath, siteOrigin));
      return;
    }
    fs.readFile(sourcePath, (err, source) => {
      if (err) {
        next(err);
        return;
      }
      res.statusCode = 200;
      setRootStaticAssetContentType(requestPath, res);
      res.setHeader("Cache-Control", "no-cache");
      res.end(source);
    });
  });
};

export const serveRootStaticAssets = (channel, channelLabel, siteOrigin) => ({
  apply: "serve",
  configurePreviewServer(server) {
    applyRootStaticAssetMiddleware(server.middlewares, channel, channelLabel, siteOrigin);
  },
  configureServer(server) {
    applyRootStaticAssetMiddleware(server.middlewares, channel, channelLabel, siteOrigin);
  },
  name: "rom-weaver-root-static-assets",
});
