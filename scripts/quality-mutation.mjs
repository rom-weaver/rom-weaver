#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runMain } from "./run-main.mjs";

const CONFIGS = {
  default: {
    path: ".config/mutants.toml",
    testTimeoutSeconds: 120,
    note: "scope and test-helper exclusion; no equivalent claims",
    excluded: {
      path: "crates/rom-weaver-patches/src/test_support.rs",
      reason: "Assertion and fixture helpers are not shipped behavior",
    },
  },
  wide: {
    path: ".config/mutants-wide.toml",
    // The CLI suite alone takes about 80 seconds unmutated on four cores.
    testTimeoutSeconds: 300,
    note: "scope, test-file and save-catalog exclusions; no equivalent claims",
    excluded: {
      path: "crates/rom-weaver-save/src/schema/catalog/**",
      reason: "Declarative save field offsets are too many to mutate weekly",
    },
  },
};

export function mutationSummary(report, config = CONFIGS.default) {
  if (!Array.isArray(report.outcomes)) throw new Error("Missing mutation outcomes");
  const counts = { caught: 0, surviving: 0, timeouts: 0, unviable: 0, baselineFailures: 0 };
  const survivors = [];
  // Unviable mutants never compiled (cargo-mutants mutates by syntax, e.g. `Default::default()`
  // for a type without `Default`), so they are neither catches nor findings.
  const categories = {
    CaughtMutant: "caught",
    MissedMutant: "surviving",
    Timeout: "timeouts",
    Unviable: "unviable",
  };
  for (const outcome of report.outcomes) {
    if (outcome.scenario === "Baseline") {
      if (outcome.summary !== "Success") counts.baselineFailures++;
      continue;
    }
    if (!outcome.scenario?.Mutant || !categories[outcome.summary]) {
      throw new Error(`Unknown mutation outcome: ${outcome.summary}`);
    }
    counts[categories[outcome.summary]]++;
    if (outcome.summary !== "CaughtMutant" && outcome.summary !== "Unviable") {
      survivors.push({
        outcome: outcome.summary,
        mutant: outcome.scenario.Mutant,
        log: outcome.log_path,
        diff: outcome.diff_path,
      });
    }
  }
  return {
    tool: report.cargo_mutants_version,
    ...counts,
    equivalent: 0,
    explicitlyExcluded: [config.excluded],
    exclusions: `${config.path} (${config.note})`,
    survivors,
  };
}

// Leave 30 minutes before the 360-minute CI shard timeout for setup and upload.
const SUBPROCESS_TIMEOUT_MS = 330 * 60 * 1000;
const LINUX_TEST_RUNNER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "quality-mutation-runner.sh",
);

export function linuxTestRunnerEnv(
  env = process.env,
  platform = process.platform,
  runnerPath = LINUX_TEST_RUNNER,
) {
  const limit =
    env.QUALITY_MUTATION_MEM_LIMIT_KB === undefined
      ? undefined
      : String(env.QUALITY_MUTATION_MEM_LIMIT_KB);
  if (limit !== undefined && !/^(?:0|[1-9]\d*)$/u.test(limit)) {
    throw new Error("Mutation memory limit must be 0 or a positive integer in KiB");
  }
  // Cargo splits CARGO_TARGET_*_RUNNER on whitespace with no quoting syntax.
  if (platform !== "linux" || limit === "0" || /\s/u.test(runnerPath)) return {};
  const runnerEnv = {};
  if (!env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER) {
    runnerEnv.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER = runnerPath;
  }
  if (!env.CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_RUNNER) {
    runnerEnv.CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_RUNNER = runnerPath;
  }
  return runnerEnv;
}

export function parseShard(shard) {
  if (!/^(?:0|[1-9]\d*)\/[1-9]\d*$/u.test(shard)) throw new Error("Mutation shard must be i/n");
  const [index, count] = shard.split("/").map(Number);
  if (index >= count) throw new Error("Mutation shard index exceeds shard count");
  return [index, count];
}

/**
 * Whether surviving and timed-out mutants are listed without failing the run. The nightly sweeps
 * set this: each night mutates code no earlier night reached. Every other failure still fails.
 */
export function gapsReported(env) {
  const mode = env.QUALITY_MUTATION_GAPS ?? "";
  if (mode !== "" && mode !== "report")
    throw new Error('QUALITY_MUTATION_GAPS must be "report" or unset');
  return mode === "report";
}

export function assertSubprocessFinished(result) {
  if (result.error || result.signal || result.status === null) {
    throw new Error(
      `Mutation subprocess failed: ${result.error?.message ?? result.signal ?? "no exit status"}`,
    );
  }
}

export function mutationArgs({
  diff,
  output,
  list = false,
  shard,
  jobs = "2",
  config = CONFIGS.default,
}) {
  const jobCount = String(jobs);
  if (!/^[1-9]\d*$/u.test(jobCount)) throw new Error("Mutation jobs must be a positive integer");
  const args = [
    "mutants",
    "--config",
    config.path,
    "--output",
    output,
    "--jobs",
    jobCount,
    "--timeout",
    String(config.testTimeoutSeconds),
    "--build-timeout",
    "600",
  ];
  if (diff) args.push("--in-diff", diff);
  if (shard) {
    parseShard(shard);
    // Consecutive ranges put all of one slow crate in one shard, which then ran past 4 hours.
    // Dealing the mutants out one at a time gives every shard a share of each crate.
    args.push("--shard", shard, "--sharding", "round-robin");
  }
  if (list) args.push("--list", "--json");
  return args;
}

export function runMutation(
  argv,
  {
    run = spawnSync,
    output = path.resolve(".agent/quality-mutation"),
    env = process.env,
    platform = process.platform,
  } = {},
) {
  const [mode = "broad", base = "origin/main"] = argv;
  if (!["broad", "wide", "diff", "list"].includes(mode))
    throw new Error("Usage: quality-mutation.mjs [broad|wide|diff|list] [shard or base]");
  const sweep = mode === "broad" || mode === "wide";
  const config = mode === "wide" ? CONFIGS.wide : CONFIGS.default;
  // A diff run checks changed lines, so its gaps always fail.
  const reportGaps = gapsReported(env) && sweep;
  fs.mkdirSync(output, { recursive: true });
  const report = path.join(output, "mutants.out", "outcomes.json");
  // Stale results MUST never provide evidence for a failed new invocation.
  fs.rmSync(report, { force: true });
  fs.rmSync(path.join(output, "summary.json"), { force: true });
  let diff;
  if (mode === "diff") {
    const merge = run("git", ["merge-base", base, "HEAD"], { encoding: "utf8" });
    if (merge.status !== 0) throw new Error("Cannot resolve mutation merge base");
    const changes = run(
      "git",
      // Pin a/ b/ prefixes: cargo-mutants matches only those, and diff.mnemonicPrefix or
      // diff.noprefix would otherwise make every diff select zero mutants.
      [
        "diff",
        "--no-ext-diff",
        "--unified=0",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        merge.stdout.trim(),
        "--",
        "crates",
      ],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    );
    if (changes.status !== 0) throw new Error("Cannot obtain mutation diff");
    diff = path.join(output, "changes.diff");
    fs.writeFileSync(diff, changes.stdout);
  }
  const result = run(
    "cargo",
    mutationArgs({
      diff,
      output,
      list: mode === "list",
      shard: sweep && argv[1] ? argv[1] : undefined,
      config,
      jobs: env.QUALITY_MUTATION_JOBS ?? "2",
    }),
    {
      stdio: "inherit",
      env: {
        ...env,
        ...linuxTestRunnerEnv(env, platform),
        CARGO_BUILD_JOBS: env.CARGO_BUILD_JOBS ?? "4",
        TMPDIR: output,
        TMP: output,
        TEMP: output,
      },
      timeout: SUBPROCESS_TIMEOUT_MS,
    },
  );
  assertSubprocessFinished(result);
  if (mode !== "list") {
    if (!fs.existsSync(report) && mode === "diff" && result.status === 0) {
      const summary = mutationSummary({ outcomes: [] }, config);
      summary.noSelectedMutants = true;
      fs.writeFileSync(path.join(output, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
      console.log("No selected mutants; this diff provides no mutation evidence.");
      return 0;
    }
    if (!fs.existsSync(report))
      throw new Error(
        "Mutation run produced no outcomes; setup/build failure is not a caught mutation",
      );
    const summary = mutationSummary(JSON.parse(fs.readFileSync(report, "utf8")), config);
    fs.writeFileSync(path.join(output, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify(summary, null, 2));
    const gaps = summary.timeouts + summary.surviving;
    if (summary.baselineFailures || (gaps && !reportGaps)) return 1;
    // cargo-mutants exits 3 when a mutant timed out, and 2 when one only survived.
    const listedStatus = gaps ? (summary.timeouts ? 3 : 2) : undefined;
    if (result.status !== 0 && result.status !== listedStatus) return result.status;
    // Every selected mutant failing to build points at the scratch build, not the code.
    if (summary.caught === 0 && summary.unviable) {
      console.log(
        `All ${summary.unviable} selected mutants were unviable; check the scratch build before trusting this run.`,
      );
      return 1;
    }
    if (summary.caught === 0) {
      console.log("No selected mutants; this run provides no mutation evidence.");
      return mode === "diff" ? 0 : 1;
    }
    if (gaps) {
      console.log(
        `Listed ${summary.surviving} surviving and ${summary.timeouts} timed-out mutants; this sweep does not fail on them.`,
      );
      return 0;
    }
  }
  return result.status ?? 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  runMain(() => runMutation(process.argv.slice(2)));
