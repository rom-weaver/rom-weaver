#!/usr/bin/env node

// Builds `rc_hash_file`, a command-line wrapper around the reference rcheevos hashing code, from
// the rcheevos revision the emulator runtime pins. Prints the binary path for ROM_WEAVER_RC_HASH.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const RCHEEVOS_PATH = "ext/rcheevos";

const findRcheevosSource = () => {
  const sources = JSON.parse(readFileSync(join(here, "../emulator-runtime/sources.json"), "utf8"));
  const pending = [sources];
  while (pending.length) {
    const value = pending.pop();
    if (value && typeof value === "object") {
      if (value.path === RCHEEVOS_PATH && value.url && value.sha256) return value;
      pending.push(...Object.values(value));
    }
  }
  throw new Error(`scripts/emulator-runtime/sources.json has no ${RCHEEVOS_PATH} entry`);
};

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: ["ignore", "inherit", "inherit"] });
  if (result.error) throw new Error(`${command} failed to start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
};

const downloadVerified = async (source, archivePath) => {
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`download ${source.url} failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== source.sha256) throw new Error(`${source.url} sha256 ${digest}, expected ${source.sha256}`);
  writeFileSync(`${archivePath}.partial`, bytes);
  renameSync(`${archivePath}.partial`, archivePath);
};

const main = async () => {
  const source = findRcheevosSource();
  const cacheRoot = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  const workDir = join(cacheRoot, "rom-weaver", "ra-hash-oracle", source.revision);
  const binary = join(workDir, process.platform === "win32" ? "rc_hash_file.exe" : "rc_hash_file");
  if (!existsSync(binary)) {
    mkdirSync(workDir, { recursive: true });
    const archivePath = join(workDir, "rcheevos.tar.gz");
    if (!existsSync(archivePath)) await downloadVerified(source, archivePath);
    const sourceDir = join(workDir, "src");
    rmSync(sourceDir, { force: true, recursive: true });
    mkdirSync(sourceDir);
    run("tar", ["-xzf", archivePath, "-C", sourceDir, "--strip-components=1"]);
    const rhash = join(sourceDir, "src", "rhash");
    const cSources = readdirSync(rhash)
      .filter((name) => name.endsWith(".c"))
      .map((name) => join(rhash, name));
    // CC may carry a launcher such as `ccache cc`.
    const [compiler, ...compilerArgs] = (process.env.CC || "cc").trim().split(/\s+/);
    run(compiler, [
      ...compilerArgs,
      "-O1",
      "-o",
      `${binary}.partial`,
      `-I${join(sourceDir, "include")}`,
      `-I${join(sourceDir, "src")}`,
      join(here, "rc_hash_file.c"),
      ...cSources,
      join(sourceDir, "src", "rc_compat.c"),
      join(sourceDir, "src", "rc_util.c"),
    ]);
    renameSync(`${binary}.partial`, binary);
  }
  console.log(binary);
};

await main();
