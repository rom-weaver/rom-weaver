import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  brotliCompressBufferCached,
  brotliCompressFile,
  DEFAULT_BROTLI_CACHE_DIR,
} from "../../../../scripts/wasm/brotli-compress.mjs";
import { MARKDOWN_ROUTES } from "../../functions/markdown-routes.js";
import { mapConcurrently } from "../map-concurrently.mjs";
import { rootDir } from "./paths.mjs";

// Every webapp bundle carries quality-11 brotli sidecars for immutable assets
// where q11 saves at least 2%, for Docker and self-hosters to serve as static
// siblings. On Cloudflare Pages a Function serves the wasm sidecar; every other
// asset is static and compressed per request.
// Already-compressed formats (woff2, png, zip) fail the savings bar. This writer
// skips mutable root files (such as index.html, the service worker, and changelog.json).
const SIDECAR_MIN_SAVINGS = 0.02;
const PAGES_ROUTES_MAX_INCLUDES = 100;

/** `_redirects` lines that send each page's trailing-slash URL to its canonical one. Pages keeps the query string. */
const pageSlashRedirects = () =>
  `\n# Trailing-slash duplicates of the published pages.\n${MARKDOWN_ROUTES.filter(({ path: route }) => route !== "/")
    .map(({ path: route }) => `${route}/ ${route} 301\n`)
    .join("")}`;

export const writeBrotliSidecars = () => {
  let outDir = "dist";
  return {
    apply: "build",
    async closeBundle() {
      const distDir = path.resolve(rootDir, outDir);
      const assetsDir = path.join(distDir, "assets");
      const allWasmNames = fs.readdirSync(assetsDir).filter((name) => name.endsWith(".wasm"));
      const wasmNames = allWasmNames.filter((name) => name.startsWith("rom-weaver-app-"));
      if (wasmNames.length !== 1) {
        throw new Error(
          `expected exactly one rom-weaver app WASM asset in ${assetsDir}, found: ${wasmNames.join(", ") || "none"}`,
        );
      }
      const sourceWasm = path.join(rootDir, "src", "wasm", "rom-weaver-app.wasm");
      const sourceSidecar = `${sourceWasm}.br`;
      const emittedWasm = path.join(assetsDir, wasmNames[0]);
      if (!fs.readFileSync(emittedWasm).equals(fs.readFileSync(sourceWasm))) {
        throw new Error(`${emittedWasm} does not match ${sourceWasm}; refusing to stage a mismatched brotli sidecar`);
      }
      if (fs.existsSync(sourceSidecar)) fs.copyFileSync(sourceSidecar, `${emittedWasm}.br`);
      else
        brotliCompressFile({
          inputPath: emittedWasm,
          outputPath: `${emittedWasm}.br`,
          quality: 11,
          parameterProfile: "default",
        });
      const prebuiltIdentifyAssets = new Set(
        fs
          .readdirSync(assetsDir)
          .filter((name) => /^identify-(?:.*\.pack|cheats-.*\.json)\.br$/u.test(name))
          .map((name) => name.slice(0, -3)),
      );
      // Quality-11 compression is the slow step, so run it on libuv's thread pool
      // with bounded concurrency.
      const candidates = fs
        .readdirSync(assetsDir)
        .sort()
        // `.map` files are devtools-only: nothing on a normal page load
        // requests them, so a q11 pass would buy nothing.
        .filter((name) => !(name.endsWith(".wasm") || name.endsWith(".br") || name.endsWith(".map")))
        // Identify packs and shards already have prebuilt `.br` files.
        .filter((name) => !prebuiltIdentifyAssets.has(name));
      const compressed = await mapConcurrently(
        candidates,
        Math.max(1, Math.min(os.availableParallelism(), 8)),
        async (name) => {
          const source = await fs.promises.readFile(path.join(assetsDir, name));
          const result = await brotliCompressBufferCached(source, {
            cacheDir: DEFAULT_BROTLI_CACHE_DIR,
            quality: 11,
          });
          return { compressed: result.compressed, sourceSize: source.byteLength };
        },
      );
      for (const [index, name] of candidates.entries()) {
        const assetPath = path.join(assetsDir, name);
        const { compressed: sidecar, sourceSize } = compressed[index];
        if (sidecar.byteLength > sourceSize * (1 - SIDECAR_MIN_SAVINGS)) continue;
        fs.writeFileSync(`${assetPath}.br`, sidecar);
      }
      // A listed route invokes a Pages Function per request, so the wasm MUST stay the only
      // asset here: Cloudflare's own compression costs it about 1 MB more per cold load.
      // Pages stay out so that page views never use the metered Function allowance: `_redirects`
      // handles their trailing slashes, and a zone rule serves their Markdown (docs/development/ci.md).
      const include = [
        `/assets/${wasmNames[0]}`,
        "/mcp",
        "/mcp/*",
        "/.well-known/mcp/server-card.json",
        "/.well-known/ai-catalog.json",
        "/.well-known/ard.json",
      ].sort();
      const exclude = [];
      if (include.length + exclude.length > PAGES_ROUTES_MAX_INCLUDES) {
        throw new Error(
          `${include.length + exclude.length} function routes exceed the ${PAGES_ROUTES_MAX_INCLUDES} budget`,
        );
      }
      fs.writeFileSync(
        path.join(distDir, "_routes.json"),
        `${JSON.stringify({ version: 1, include, exclude }, null, 2)}\n`,
      );
      fs.appendFileSync(path.join(distDir, "_redirects"), pageSlashRedirects());
    },
    configResolved(config) {
      outDir = config.build.outDir;
    },
    name: "rom-weaver-brotli-sidecars",
  };
};
