import fs from "node:fs";
import path from "node:path";
import { buildEmulatorPlayer, emulatorPlayerSourceDir, sha256 } from "./emulator-player.mjs";
import { rootDir } from "./paths.mjs";
import { expectedTextTransferBytes, expectedTransferBytes } from "./transfer-size.mjs";

const EMULATORJS_DATA_PREFIX = "/emulatorjs/data/";
const EMULATORJS_BIOS_PREFIX = "/emulatorjs/bios/";
const EMULATORJS_MANIFEST_PATH = "/emulatorjs/manifest.json";
const emulatorJsBiosSourceDir = path.join(rootDir, "vendor", "emulatorjs", "bios");
const emulatorJsDataSourceDir = path.join(rootDir, "vendor", "emulatorjs", "data");
export const emulatorJsLock = JSON.parse(fs.readFileSync(path.join(rootDir, "vendor", "emulatorjs.lock.json"), "utf8"));

/** The player's files by their path under `emulatorjs/data/`. The dev server builds them again after a change. */
let player;
const playerFiles = async () => {
  player ??= await buildEmulatorPlayer();
  return player;
};

/** The SHA-256 of every file under `emulatorjs/data/`: the pinned downloads and the player built from this source. */
export const readEmulatorJsHashes = async () => {
  const built = Object.entries(await playerFiles()).map(([relativePath, bytes]) => [relativePath, sha256(bytes)]);
  return Object.fromEntries(
    [...Object.entries(emulatorJsLock.files), ...built].sort(([left], [right]) => (left < right ? -1 : 1)),
  );
};

const isRegularFile = (sourcePath) => {
  try {
    return fs.statSync(sourcePath).isFile();
  } catch {
    return false;
  }
};

const emulatorJsRelativePath = (requestPath) => {
  if (!requestPath.startsWith(EMULATORJS_DATA_PREFIX)) return null;
  let relativePath;
  try {
    relativePath = decodeURIComponent(requestPath.slice(EMULATORJS_DATA_PREFIX.length));
  } catch {
    return null;
  }
  const segments = relativePath.split("/");
  if (!relativePath || segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  return relativePath;
};

const resolveEmulatorJsSource = (requestPath) => {
  const relativePath = emulatorJsRelativePath(requestPath);
  if (!relativePath) return null;
  const commonSourcePath = path.join(emulatorJsDataSourceDir, ...relativePath.split("/"));
  if (isRegularFile(commonSourcePath)) return commonSourcePath;
  return null;
};

const createEmulatorJsManifest = (assetRoot, builtFiles) => ({
  version: emulatorJsLock.version,
  files: [
    ...Object.entries(emulatorJsLock.files).map(([relativePath, hash]) => {
      const sourcePath = path.join(assetRoot, "data", ...relativePath.split("/"));
      if (!isRegularFile(sourcePath)) {
        throw new Error(`rom-weaver-emulatorjs: locked asset is missing: ${relativePath}`);
      }
      return {
        path: relativePath,
        sha256: hash,
        sizeBytes: fs.statSync(sourcePath).size,
        transferSizeBytes: expectedTransferBytes(sourcePath),
      };
    }),
    ...Object.entries(builtFiles).map(([relativePath, bytes]) => ({
      path: relativePath,
      sha256: sha256(bytes),
      sizeBytes: bytes.length,
      transferSizeBytes: expectedTextTransferBytes(bytes),
    })),
  ],
});

const setEmulatorJsContentType = (requestPath, res) => {
  if (requestPath.endsWith(".js")) res.setHeader("Content-Type", "text/javascript; charset=utf-8");
  else if (requestPath.endsWith(".json")) res.setHeader("Content-Type", "application/json; charset=utf-8");
  else if (requestPath.endsWith(".css")) res.setHeader("Content-Type", "text/css; charset=utf-8");
  else if (requestPath.endsWith(".zip")) res.setHeader("Content-Type", "application/zip");
  else if (requestPath.endsWith(".pack") || requestPath.endsWith(".bin"))
    res.setHeader("Content-Type", "application/octet-stream");
  else if (requestPath.endsWith(".wasm.data")) res.setHeader("Content-Type", "application/octet-stream");
};

export const serveEmulatorJsAssets = () => {
  const handle = async (req, res, next) => {
    const requestPath = req.url ? req.url.split("?")[0] : "";
    if (requestPath === EMULATORJS_MANIFEST_PATH) {
      res.statusCode = 200;
      setEmulatorJsContentType(requestPath, res);
      res.setHeader("Cache-Control", "public, max-age=3600");
      const manifest = createEmulatorJsManifest(path.join(rootDir, "vendor", "emulatorjs"), await playerFiles());
      res.end(`${JSON.stringify(manifest)}\n`);
      return;
    }
    if (requestPath.startsWith(EMULATORJS_BIOS_PREFIX)) {
      const biosName = requestPath.slice(EMULATORJS_BIOS_PREFIX.length);
      const biosPath = path.join(emulatorJsBiosSourceDir, biosName);
      if (!(/^[\w.-]+$/.test(biosName) && biosName !== ".." && isRegularFile(biosPath))) {
        res.statusCode = 404;
        res.end("EmulatorJS BIOS not found");
        return;
      }
      fs.readFile(biosPath, (err, source) => {
        if (err) {
          next(err);
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.end(source);
      });
      return;
    }
    if (!requestPath.startsWith(EMULATORJS_DATA_PREFIX)) {
      next();
      return;
    }
    const relativePath = emulatorJsRelativePath(requestPath);
    const built = relativePath ? (await playerFiles())[relativePath] : undefined;
    if (built) {
      res.statusCode = 200;
      setEmulatorJsContentType(requestPath, res);
      res.setHeader("Cache-Control", "no-cache");
      res.end(built);
      return;
    }
    const sourcePath = resolveEmulatorJsSource(requestPath);
    if (!(relativePath && sourcePath)) {
      res.statusCode = 404;
      res.end("EmulatorJS asset not found");
      return;
    }
    fs.readFile(sourcePath, (err, source) => {
      if (err) {
        next(err);
        return;
      }
      res.statusCode = 200;
      setEmulatorJsContentType(requestPath, res);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.end(source);
    });
  };
  const middleware = (req, res, next) => {
    void handle(req, res, next).catch(next);
  };
  return {
    apply: "serve",
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    configureServer(server) {
      server.watcher.on("change", (file) => {
        if (file.startsWith(emulatorPlayerSourceDir + path.sep)) player = undefined;
      });
      server.middlewares.use(middleware);
    },
    name: "rom-weaver-emulatorjs-assets",
  };
};

/** Runs as the build closes, where other plugins read its output, so it MUST NOT wait for anything. */
export const copyEmulatorJsAssets = (distDir) => {
  if (!player) throw new Error("rom-weaver-emulatorjs: readEmulatorJsHashes() MUST build the player first");
  const outputDir = path.join(distDir, "emulatorjs");
  fs.cpSync(path.join(rootDir, "vendor", "emulatorjs"), outputDir, { recursive: true });
  for (const [relativePath, bytes] of Object.entries(player)) {
    const outputPath = path.join(outputDir, "data", ...relativePath.split("/"));
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, bytes);
  }
  const manifest = createEmulatorJsManifest(outputDir, player);
  fs.writeFileSync(path.join(outputDir, "manifest.json"), `${JSON.stringify(manifest)}\n`);
};
