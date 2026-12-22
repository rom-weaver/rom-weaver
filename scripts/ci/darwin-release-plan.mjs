#!/usr/bin/env node

// Routes the release's Darwin packages so a macOS runner is requested only when a package has to
// be compiled. Verifying and staging a CI-built binary never runs it, so that path runs on Linux;
// only a source build needs macOS.
//
//   split     MATRIX (the full platform matrix JSON) -> `build` (every non-Darwin entry) and
//             `darwin` (the Darwin entries), each a JSON array for a job matrix `include`.
//   fallback  DARWIN (that array) and REUSED (the `needs.<reuse job>.outputs` JSON) -> `matrix`
//             (the Darwin entries whose output `reused-<package>` is not exactly "true") and
//             `count`. A reuse job that failed, was skipped, or staged nothing reports no output,
//             so its package lands in the fallback and is built from source.

import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

export const isDarwin = (platform) => platform.package.startsWith("darwin-");

export const splitDarwin = (matrix) => ({
  build: matrix.filter((platform) => !isDarwin(platform)),
  darwin: matrix.filter(isDarwin),
});

export const reusedOutput = (platform) => `reused-${platform.package}`;

export const planFallback = (darwin, reused) => {
  const matrix = darwin.filter((platform) => reused?.[reusedOutput(platform)] !== "true");
  return { matrix, count: matrix.length };
};

const emit = (values, env) => {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${typeof value === "string" ? value : JSON.stringify(value)}`);
  process.stdout.write(`${lines.join("\n")}\n`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
};

export function main(argv = process.argv.slice(2), env = process.env) {
  const [command] = argv;
  if (command === "split") return emit(splitDarwin(JSON.parse(env.MATRIX)), env);
  if (command === "fallback") {
    const { matrix, count } = planFallback(JSON.parse(env.DARWIN), JSON.parse(env.REUSED || "{}"));
    return emit({ matrix, count: String(count) }, env);
  }
  throw new Error("usage: darwin-release-plan.mjs split|fallback");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
