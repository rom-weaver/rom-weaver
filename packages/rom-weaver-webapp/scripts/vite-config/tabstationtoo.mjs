import fs from "node:fs";
import path from "node:path";
import { vendorRelativePath } from "./emulatorjs.mjs";
import { securityHeaders } from "./headers.mjs";
import { rootDir } from "./paths.mjs";

const TAB_STATION_TOO_PREFIX = "/tabstationtoo/";
const tabStationTooDir = path.join(rootDir, "vendor", "tabstationtoo");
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

/** Serves vendor/tabstationtoo (scripts/ensure-tabstationtoo.mjs) under /tabstationtoo/ on the Vite dev server. */
export const serveTabStationTooAssets = () => {
  const middleware = (req, res, next) => {
    const requestPath = req.url ? req.url.split("?")[0] : "";
    if (!requestPath.startsWith(TAB_STATION_TOO_PREFIX)) {
      next();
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
      // The framed page runs threads on SharedArrayBuffer, so it MUST be cross-origin isolated like the app.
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
