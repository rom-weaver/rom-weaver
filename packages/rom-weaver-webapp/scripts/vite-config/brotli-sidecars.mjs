import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  brotliCompressBufferCached,
  brotliCompressFile,
  DEFAULT_BROTLI_CACHE_DIR,
} from "../../../../scripts/wasm/brotli-compress.mjs";
import { WASM_MODULES } from "../../../../scripts/wasm/wasm-modules.mjs";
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

/** Puts the module's prebuilt sidecar beside its hashed asset. Returns the asset's name. */
const stageWasmSidecar = (assetsDir, moduleName) => {
  const prefix = moduleName.replace(/\.wasm$/u, "-");
  const names = fs.readdirSync(assetsDir).filter((name) => name.startsWith(prefix) && name.endsWith(".wasm"));
  if (names.length !== 1) {
    throw new Error(`expected exactly one ${moduleName} asset in ${assetsDir}, found: ${names.join(", ") || "none"}`);
  }
  const sourceWasm = path.join(rootDir, "src", "wasm", moduleName);
  const sourceSidecar = `${sourceWasm}.br`;
  const emittedWasm = path.join(assetsDir, names[0]);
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
  return names[0];
};

export const writeBrotliSidecars = () => {
  let outDir = "dist";
  return {
    apply: "build",
    async closeBundle() {
      const distDir = path.resolve(rootDir, outDir);
      const assetsDir = path.join(distDir, "assets");
      const wasmNames = WASM_MODULES.map((moduleName) => stageWasmSidecar(assetsDir, moduleName));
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
      // A listed route invokes a Pages Function per request, so the wasm modules MUST stay the only
      // assets here: Cloudflare's own compression costs them about 1 MB more per cold load.
      // Pages stay out so that page views never use the metered Function allowance. `_redirects`
      // handles their trailing slashes, and a zone rule serves their Markdown (docs/development/ci.md).
      const include = [
        ...wasmNames.map((name) => `/assets/${name}`),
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
    },
    configResolved(config) {
      outDir = config.build.outDir;
    },
    name: "rom-weaver-brotli-sidecars",
  };
};
