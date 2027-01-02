// Builds rom-weaver-zstd.wasm from the Zstandard sources of the zstd-sys crate that Cargo.lock pins, so the app module
// and this one always hold the same version.

import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("./zstd-stream.c", import.meta.url));

// Only the fast strategies stay in. A save state is packed while its game waits.
const LEFT_OUT = ["GREEDY", "LAZY", "LAZY2", "BTLAZY2", "BTOPT", "BTULTRA"].map((name) => `-DZSTD_EXCLUDE_${name}_BLOCK_COMPRESSOR`);

export const zstdSourceDir = (metadata) => {
  const crate = metadata.packages.find(({ name }) => name === "zstd-sys");
  if (!crate) throw new Error("Cargo.lock has no zstd-sys crate");
  return join(dirname(crate.manifest_path), "zstd", "lib");
};

export const zstdClangArgs = ({ sourceDir, sysroot, output }) => [
  "--target=wasm32-wasip1",
  `--sysroot=${sysroot}`,
  "-O3",
  "-msimd128",
  "-flto",
  // A library: no main function, and it keeps its memory between calls.
  "-mexec-model=reactor",
  "-DZSTD_DISABLE_ASM",
  "-DZSTD_LEGACY_SUPPORT=0",
  "-DZSTD_STRIP_ERROR_STRINGS",
  ...LEFT_OUT,
  `-ffile-prefix-map=${sourceDir}=/zstd`,
  `-I${sourceDir}`,
  SOURCE,
  ...["common", "compress", "decompress"].flatMap((folder) =>
    readdirSync(join(sourceDir, folder))
      .filter((name) => name.endsWith(".c"))
      .sort()
      .map((name) => join(sourceDir, folder, name)),
  ),
  "-Wl,--gc-sections",
  "-Wl,--strip-all",
  "-o",
  output,
];

export const buildZstd = ({ root, output, env }) => {
  const metadata = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const args = zstdClangArgs({ output, sourceDir: zstdSourceDir(JSON.parse(metadata)), sysroot: env.WASI_SYSROOT });
  execFileSync(env.WASI_CLANG, args, { stdio: "inherit" });
};
