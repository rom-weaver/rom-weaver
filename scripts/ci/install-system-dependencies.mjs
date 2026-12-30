#!/usr/bin/env node

// Reuses working runner tools before installing missing system dependencies.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import process from "node:process";

export function findLibclangDir(roots = ["/usr/lib", "/usr/lib64"], run = execFileSync) {
  const present = roots.filter((root) => existsSync(root));
  if (!present.length) return "";
  let paths;
  try {
    // Apt layouts (llvm-N/lib, multiarch dirs) sit within three levels of a root.
    paths = run("find", [...present, "-maxdepth", "3", "-name", "libclang.so*"], {
      encoding: "utf8",
      timeout: 30_000,
    });
  } catch (error) {
    paths = error.stdout || "";
  }
  for (const path of paths.split(/\r?\n/).filter(Boolean)) {
    try {
      run(
        "python3",
        [
          "-c",
          "import ctypes,sys; lib=ctypes.CDLL(sys.argv[1]); lib.clang_createIndex; lib.clang_disposeIndex; lib.clang_getClangVersion",
          path,
        ],
        { stdio: "ignore", timeout: 10_000 },
      );
      return dirname(path);
    } catch {
      // A library MUST load with bindgen's entry points before it replaces libclang-dev.
    }
  }
  return "";
}

const commands = {
  cmake: ["cmake", /cmake version \d/],
  "ninja-build": ["ninja", /^\d+\.\d/],
  "pkg-config": ["pkg-config", /^\d+\.\d/],
  clang: ["clang", /clang version \d/],
  imagemagick: ["convert", /Version: ImageMagick \d/],
};

function dependencyAvailable(packageName, run, libclang) {
  if (packageName === "libclang-dev") return Boolean(libclang());
  const command = commands[packageName];
  if (!command) return areAptPackagesInstalled([packageName], run);
  try {
    const version = run(command[0], ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    });
    if (packageName === "cmake") {
      const match = version.match(/cmake version (\d+)\.(\d+)/);
      return Boolean(
        match && (Number(match[1]) > 3 || (Number(match[1]) === 3 && Number(match[2]) >= 17)),
      );
    }
    return command[1].test(version);
  } catch {
    return false;
  }
}

// A stalled mirror or a transient index failure often clears within seconds.
// Three attempts at this bound keep one stalled step well inside the shortest
// calling job's timeout, so the script reports its own error first.
const APT_ATTEMPTS = 3;
const APT_ATTEMPT_TIMEOUT_MS = 150_000;
const APT_BACKOFF_MS = [5_000, 15_000];

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withAptRetries(label, action, sleep) {
  for (let attempt = 1; ; attempt++) {
    try {
      return action();
    } catch (error) {
      if (attempt >= APT_ATTEMPTS) throw error;
      process.stderr.write(
        `apt-get ${label} failed (attempt ${attempt} of ${APT_ATTEMPTS}): ${error.message}; retrying\n`,
      );
      sleep(APT_BACKOFF_MS[attempt - 1]);
    }
  }
}

export function areAptPackagesInstalled(packages, run = execFileSync) {
  return packages.every((packageName) => {
    try {
      const status = run("dpkg-query", ["-W", "-f=${Status}", packageName], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 10_000,
      });
      return status.trim() === "install ok installed";
    } catch {
      return false;
    }
  });
}

// Ubuntu 24.04 lists its own archive in ubuntu.sources. 22.04 still uses sources.list.
export function ubuntuSourceList(exists = existsSync) {
  const deb822 = "/etc/apt/sources.list.d/ubuntu.sources";
  const legacy = "/etc/apt/sources.list";
  return !exists(deb822) && exists(legacy) ? legacy : deb822;
}

export function installAptPackages(
  packages,
  run = execFileSync,
  { libclang = () => findLibclangDir(undefined, run), sleep = sleepSync, exists = existsSync } = {},
) {
  const missing = [...new Set(packages)].filter(
    (name) => !dependencyAvailable(name, run, libclang),
  );
  if (!missing.length) return false;

  // CI packages MUST use Ubuntu sources so unrelated repositories cannot block setup.
  // See https://manpages.ubuntu.com/manpages/noble/man5/apt.conf.5.html for source selection.
  const sourceOptions = [
    "-o",
    `Dir::Etc::sourcelist=${ubuntuSourceList(exists)}`,
    "-o",
    "Dir::Etc::sourceparts=-",
    "-o",
    "Acquire::Retries=2",
    "-o",
    "Acquire::http::Timeout=30",
    "-o",
    "Acquire::https::Timeout=30",
    "-o",
    "DPkg::Lock::Timeout=60",
  ];
  withAptRetries(
    "update",
    () => run("sudo", ["apt-get", ...sourceOptions, "update"], { stdio: "inherit", timeout: APT_ATTEMPT_TIMEOUT_MS }),
    sleep,
  );
  withAptRetries(
    "install",
    () =>
      run("sudo", ["apt-get", ...sourceOptions, "install", "--yes", ...missing], {
        stdio: "inherit",
        timeout: APT_ATTEMPT_TIMEOUT_MS,
      }),
    sleep,
  );
  return true;
}

export function main(env = process.env, run = execFileSync, sleep = sleepSync) {
  const packages = (env.APT_PACKAGES || "").split(/\s+/).filter(Boolean);
  if (!packages.length) return;

  let libclang = "";
  const discoverLibclang = () =>
    (libclang = findLibclangDir(
      env.LIBCLANG_PATH ? [env.LIBCLANG_PATH, "/usr/lib", "/usr/lib64"] : undefined,
      run,
    ));
  try {
    const installed = !installAptPackages(packages, run, { libclang: discoverLibclang, sleep });
    process.stdout.write(
      installed
        ? `system dependencies already available: ${packages.join(" ")}\n`
        : "missing system dependencies installed\n",
    );
  } catch (error) {
    process.stderr.write(`installing apt packages failed: ${error.message}\n`);
    process.exitCode = 1;
    return;
  }

  if (!packages.includes("libclang-dev") && !packages.includes("clang")) return;
  libclang ||= discoverLibclang();
  if (libclang && env.GITHUB_ENV) appendFileSync(env.GITHUB_ENV, `LIBCLANG_PATH=${libclang}\n`);
  process.stdout.write(
    libclang ? `LIBCLANG_PATH=${libclang}\n` : "no libclang found; leaving LIBCLANG_PATH unset\n",
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
