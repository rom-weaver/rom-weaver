import fs from "node:fs";
import path from "node:path";
import { createLockedFileManifest, vendorRelativePath } from "./emulatorjs.mjs";
import { securityHeaders } from "./headers.mjs";
import { rootDir } from "./paths.mjs";

const TAB_STATION_TOO_PREFIX = "/tabstationtoo/";
const TAB_STATION_TOO_MANIFEST_PATH = "/tabstationtoo/manifest.json";
const tabStationTooDir = path.join(rootDir, "vendor", "tabstationtoo");
export const tabStationTooLock = JSON.parse(
  fs.readFileSync(path.join(rootDir, "vendor", "tabstationtoo.lock.json"), "utf8"),
);
// Emscripten streams the module only when it arrives as application/wasm.
const CONTENT_TYPES = {
  ".bin": "application/octet-stream",
  ".css": "text/css; charset=utf-8",
  ".data": "application/octet-stream",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const createTabStationTooManifest = (sourceDir) =>
  createLockedFileManifest({
    label: "rom-weaver-tabstationtoo",
    relativePaths: Object.keys(tabStationTooLock.files),
    sourceDir,
    version: tabStationTooLock.commit,
  });

/** Serves vendor/tabstationtoo (scripts/ensure-tabstationtoo.mjs) under /tabstationtoo/ on the Vite dev server. */
export const serveTabStationTooAssets = () => {
  const middleware = (req, res, next) => {
    const requestPath = req.url ? req.url.split("?")[0] : "";
    if (!requestPath.startsWith(TAB_STATION_TOO_PREFIX)) {
      next();
      return;
    }
    if (requestPath === TAB_STATION_TOO_MANIFEST_PATH) {
      for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(createTabStationTooManifest(tabStationTooDir)) + "\n");
      return;
    }
    const relativePath = vendorRelativePath(requestPath, TAB_STATION_TOO_PREFIX);
    const contentType = relativePath ? CONTENT_TYPES[path.extname(relativePath)] : undefined;
    if (!contentType) {
      res.statusCode = 404;
      res.end("TabStationToo asset not found");
      return;
    }
    fs.readFile(path.join(tabStationTooDir, ...relativePath.split("/")), (err, source) => {
      if (err) {
        res.statusCode = err.code === "ENOENT" ? 404 : 500;
        res.end(err.code === "ENOENT" ? "TabStationToo asset not found" : `TabStationToo asset failed: ${err.code}`);
        return;
      }
      // The framed page uses SharedArrayBuffer threads, so it MUST be cross-origin isolated, like the app.
      for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
      res.setHeader("Content-Type", contentType);
      res.statusCode = 200;
      res.end(source);
    });
  };
  return {
    apply: "serve",
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    name: "rom-weaver-tabstationtoo-assets",
  };
};

/** Copies vendor/tabstationtoo into dist/tabstationtoo, with the manifest the offline download reads. */
export const copyTabStationTooAssets = (distDir) => {
  const outputDir = path.join(distDir, "tabstationtoo");
  // Built first, so a missing locked file fails the build before anything is copied.
  const manifest = createTabStationTooManifest(tabStationTooDir);
  fs.cpSync(tabStationTooDir, outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "manifest.json"), JSON.stringify(manifest) + "\n");
};
