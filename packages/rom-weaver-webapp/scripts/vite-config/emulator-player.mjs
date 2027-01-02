import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { build } from "vite";
import { rootDir } from "./paths.mjs";

/** The player's source, and the shaders that it downloads when one is picked. */
export const emulatorPlayerSourceDir = path.join(rootDir, "src", "emulator-player");
const shadersDir = path.join(emulatorPlayerSourceDir, "shaders");

/** The output's names are those of the EmulatorJS files that it replaced, so offline copies update in place. */
const ENTRIES = { "emulator.min.js": "index.ts", "loader.js": "loader.ts" };

const bundle = async (fileName, entry, format) => {
  const [{ output }] = await build({
    build: {
      lib: {
        entry: path.join(emulatorPlayerSourceDir, entry),
        fileName: () => fileName,
        formats: [format],
        name: "rw",
      },
      minify: true,
      // The library build keeps an ES module's line breaks otherwise.
      rolldownOptions: { output: { minify: true } },
      sourcemap: false,
      target: "es2022",
      write: false,
    },
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    root: rootDir,
  });
  return Buffer.from(output[0].code);
};

/** Each file's bytes by its path under `emulatorjs/data/`. */
export const buildEmulatorPlayer = async () => {
  const files = {};
  for (const [fileName, entry] of Object.entries(ENTRIES)) {
    // A plain script tag loads the loader, and the loader imports the player.
    files[fileName] = await bundle(fileName, entry, fileName === "loader.js" ? "iife" : "es");
  }
  for (const shader of fs.readdirSync(shadersDir).sort()) {
    // The host compresses a `.txt` file, and not a `.glsl` one.
    files[`shaders/${shader}.txt`] = fs.readFileSync(path.join(shadersDir, shader));
  }
  return files;
};

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
