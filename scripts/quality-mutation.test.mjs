import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { linuxTestRunnerEnv, mutationArgs, mutationSummary, runMutation } from "./quality-mutation.mjs";
const outcome = (summary) => ({
  scenario: { Mutant: { file: "src/parser.rs", line: 42 } },
  summary,
  log_path: "logs/parser.log",
});
test("mutation report keeps caught, survivors, unviable and timeouts separate", () => {
  const report = mutationSummary({
    cargo_mutants_version: "27.1.0",
    outcomes: [
      outcome("CaughtMutant"),
      outcome("MissedMutant"),
      outcome("Timeout"),
      outcome("Unviable"),
      { scenario: "Baseline", summary: "Failure" },
    ],
  });
  assert.equal(report.caught, 1);
  assert.equal(report.surviving, 1);
  assert.equal(report.timeouts, 1);
  assert.equal(report.unviable, 1);
  assert.equal(report.baselineFailures, 1);
  assert.deepEqual(
    report.survivors.map((survivor) => survivor.outcome),
    ["MissedMutant", "Timeout"],
  );
  assert.equal(report.survivors[0].mutant.line, 42);
});
test("unviable mutants do not fail an otherwise caught run", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const runner = () => {
    fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "mutants.out/outcomes.json"),
      JSON.stringify({
        outcomes: [
          { scenario: "Baseline", summary: "Success" },
          outcome("CaughtMutant"),
          outcome("Unviable"),
        ],
      }),
    );
    return { status: 0 };
  };
  assert.equal(runMutation(["broad"], { run: runner, output }), 0);
});
test("a diff run whose selected mutants are all unviable fails", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const runner = (command, args) => {
    if (command === "git") return { status: 0, stdout: args[0] === "merge-base" ? "abc\n" : "" };
    fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "mutants.out/outcomes.json"),
      JSON.stringify({
        outcomes: [{ scenario: "Baseline", summary: "Success" }, outcome("Unviable")],
      }),
    );
    return { status: 0 };
  };
  assert.equal(runMutation(["diff", "main"], { run: runner, output }), 1);
});
test("unknown/absent outcomes cannot silently count as caught", () => {
  assert.throws(() => mutationSummary({}), /Missing/);
  assert.throws(() => mutationSummary({ outcomes: [outcome("Success")] }), /Unknown/);
});
test("diff runs retain config and baseline and broad runs omit diff filter", () => {
  assert.deepEqual(mutationArgs({ diff: "change.diff", output: "out" }), [
    "mutants",
    "--config",
    ".config/mutants.toml",
    "--output",
    "out",
    "--jobs",
    "2",
    "--timeout",
    "120",
    "--build-timeout",
    "600",
    "--in-diff",
    "change.diff",
  ]);
  assert.ok(!mutationArgs({ output: "out" }).includes("--baseline"));
  assert.ok(!mutationArgs({ output: "out" }).includes("--in-diff"));
});

test("broad mutation sharding is explicit and invalid shards fail", () => {
  const sharded = mutationArgs({ output: "out", shard: "1/16" });
  assert.ok(sharded.includes("1/16"));
  assert.equal(sharded[sharded.indexOf("--sharding") + 1], "round-robin");
  assert.throws(() => mutationArgs({ output: "out", shard: "16/16" }), /shard/);
  assert.throws(() => mutationArgs({ output: "out", shard: "17/16" }), /exceeds/);
});

test("wide runs use their own scope and shard, and report that scope", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  let capturedArgs;
  const runner = (_command, args) => {
    capturedArgs = args;
    fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "mutants.out/outcomes.json"),
      JSON.stringify({
        outcomes: [{ scenario: "Baseline", summary: "Success" }, outcome("CaughtMutant")],
      }),
    );
    return { status: 0 };
  };
  assert.equal(runMutation(["wide", "5/160"], { run: runner, output }), 0);
  const config = capturedArgs[capturedArgs.indexOf("--config") + 1];
  assert.equal(config, ".config/mutants-wide.toml");
  assert.ok(fs.existsSync(config));
  assert.equal(capturedArgs[capturedArgs.indexOf("--shard") + 1], "5/160");
  assert.equal(capturedArgs[capturedArgs.indexOf("--timeout") + 1], "300");
  const summary = JSON.parse(fs.readFileSync(path.join(output, "summary.json"), "utf8"));
  assert.match(summary.exclusions, /mutants-wide\.toml/);
});

test("QUALITY_MUTATION_JOBS overrides cargo-mutants worker count and rejects non-positive values", (context) => {
  assert.throws(() => mutationArgs({ output: "out", jobs: "0" }), /positive integer/);
  assert.throws(() => mutationArgs({ output: "out", jobs: "abc" }), /positive integer/);
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  let capturedArgs;
  let capturedOptions;
  const runner = (_command, args, options) => {
    capturedArgs = args;
    capturedOptions = options;
    fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "mutants.out/outcomes.json"),
      JSON.stringify({
        outcomes: [{ scenario: "Baseline", summary: "Success" }, outcome("CaughtMutant")],
      }),
    );
    return { status: 0 };
  };
  assert.equal(
    runMutation(["broad", "1/64"], {
      run: runner,
      output,
      env: { QUALITY_MUTATION_JOBS: "1" },
      platform: "linux",
    }),
    0,
  );
  const jobsIndex = capturedArgs.indexOf("--jobs");
  assert.equal(capturedArgs[jobsIndex + 1], "1");
  assert.equal(capturedOptions.timeout, 330 * 60 * 1000);
  assert.ok(
    capturedOptions.env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER.endsWith(
      "quality-mutation-runner.sh",
    ),
  );
});

test("Linux mutation runs cap test-binary address space unless disabled", () => {
  const linuxEnv = linuxTestRunnerEnv({}, "linux");
  assert.ok(linuxEnv.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER.endsWith("quality-mutation-runner.sh"));
  assert.ok(linuxEnv.CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_RUNNER.endsWith("quality-mutation-runner.sh"));
  assert.deepEqual(linuxTestRunnerEnv({}, "darwin"), {});
  assert.deepEqual(linuxTestRunnerEnv({ QUALITY_MUTATION_MEM_LIMIT_KB: "0" }, "linux"), {});
  assert.deepEqual(linuxTestRunnerEnv({ QUALITY_MUTATION_MEM_LIMIT_KB: 0 }, "linux"), {});
  assert.deepEqual(
    linuxTestRunnerEnv({}, "linux", "/tmp/dir with space/quality-mutation-runner.sh"),
    {},
  );
  assert.deepEqual(
    linuxTestRunnerEnv(
      {
        CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER: "custom-x86",
        CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_RUNNER: "custom-arm",
      },
      "linux",
    ),
    {},
  );
  assert.throws(
    () => linuxTestRunnerEnv({ QUALITY_MUTATION_MEM_LIMIT_KB: "-1" }, "linux"),
    /memory limit/i,
  );
  assert.throws(
    () => linuxTestRunnerEnv({ QUALITY_MUTATION_MEM_LIMIT_KB: "abc" }, "linux"),
    /memory limit/i,
  );
  if (process.platform === "linux") {
    const runner = linuxEnv.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER;
    const def = spawnSync(runner, ["bash", "-c", 'printf "%s:%s" "$MALLOC_ARENA_MAX" "$(ulimit -v)"'], {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });
    assert.equal(def.status, 0, def.stderr);
    assert.equal(def.stdout, "2:6291456");

    const disabled = spawnSync(runner, ["bash", "-c", 'printf "%s" "$MALLOC_ARENA_MAX"'], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, QUALITY_MUTATION_MEM_LIMIT_KB: "0" },
    });
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(disabled.stdout, "2");
  }
});

for (const result of [
  { status: 7 },
  { status: null, signal: "SIGTERM" },
  { status: null, error: new Error("ETIMEDOUT") },
]) {
  test(`failed mutation subprocess cannot hide behind empty outcomes: ${result.status ?? result.signal ?? result.error.message}`, (context) => {
    const scratch = path.resolve(".agent/quality-mutation-tests");
    fs.mkdirSync(scratch, { recursive: true });
    const output = fs.mkdtempSync(path.join(scratch, "run-"));
    context.after(() => fs.rmSync(output, { recursive: true, force: true }));
    const runner = (command, args) => {
      if (command === "git") return { status: 0, stdout: args[0] === "merge-base" ? "abc\n" : "" };
      fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
      fs.writeFileSync(
        path.join(output, "mutants.out/outcomes.json"),
        JSON.stringify({ outcomes: [] }),
      );
      return result;
    };
    if (result.status === 7)
      assert.equal(runMutation(["diff", "main"], { run: runner, output }), 7);
    else
      assert.throws(
        () => runMutation(["diff", "main"], { run: runner, output }),
        /subprocess failed/,
      );
  });
}
test("stale outcomes are removed before invoking the tool", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  fs.mkdirSync(path.join(output, "mutants.out"));
  fs.writeFileSync(
    path.join(output, "mutants.out/outcomes.json"),
    JSON.stringify({ outcomes: [] }),
  );
  assert.throws(() => runMutation(["broad"], { run: () => ({ status: 1 }), output }), /no outcomes/);
});

test("successful diff runs with no selected mutants report no mutation evidence", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const runner = (command, args) => {
    if (command === "git") return { status: 0, stdout: args[0] === "merge-base" ? "abc\n" : "" };
    return { status: 0 };
  };

  assert.equal(runMutation(["diff", "main"], { run: runner, output }), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(output, "summary.json"), "utf8")), {
    caught: 0,
    surviving: 0,
    timeouts: 0,
    unviable: 0,
    baselineFailures: 0,
    equivalent: 0,
    explicitlyExcluded: [
      {
        path: "crates/rom-weaver-patches/src/test_support.rs",
        reason: "Assertion and fixture helpers are not shipped behavior",
      },
    ],
    exclusions: ".config/mutants.toml (scope and test-helper exclusion; no equivalent claims)",
    survivors: [],
    noSelectedMutants: true,
  });
});

test("diff runs pin a/ b/ prefixes regardless of user diff config", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const gitCalls = [];
  const runner = (command, args) => {
    if (command === "git") {
      gitCalls.push(args);
      return { status: 0, stdout: args[0] === "merge-base" ? "abc\n" : "" };
    }
    return { status: 0 };
  };

  runMutation(["diff", "main"], { run: runner, output });
  const diffArgs = gitCalls.find((args) => args[0] === "diff");
  assert.ok(diffArgs.includes("--src-prefix=a/"));
  assert.ok(diffArgs.includes("--dst-prefix=b/"));
});

test("a sweep that reports gaps lists them, and still fails on anything else", (context) => {
  const scratch = path.resolve(".agent/quality-mutation-tests");
  fs.mkdirSync(scratch, { recursive: true });
  const output = fs.mkdtempSync(path.join(scratch, "run-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const env = { QUALITY_MUTATION_GAPS: "report" };
  const runner = (status, summaries, baseline = "Success") => (command) => {
    if (command === "git") return { status: 0, stdout: "" };
    fs.mkdirSync(path.join(output, "mutants.out"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "mutants.out/outcomes.json"),
      JSON.stringify({ outcomes: [{ scenario: "Baseline", summary: baseline }, ...summaries.map(outcome)] }),
    );
    return { status };
  };
  const sweep = (status, summaries, baseline) =>
    runMutation(["broad"], { run: runner(status, summaries, baseline), output, env });
  assert.equal(sweep(2, ["CaughtMutant", "MissedMutant"]), 0);
  assert.equal(sweep(3, ["CaughtMutant", "MissedMutant", "Timeout"]), 0);
  const summary = JSON.parse(fs.readFileSync(path.join(output, "summary.json"), "utf8"));
  assert.deepEqual([summary.surviving, summary.timeouts], [1, 1]);
  assert.equal(sweep(4, ["CaughtMutant", "MissedMutant"], "Failure"), 1);
  assert.equal(sweep(70, ["CaughtMutant", "MissedMutant"]), 70);
  assert.equal(sweep(3, ["CaughtMutant", "MissedMutant"]), 3);
  assert.equal(sweep(2, ["MissedMutant"]), 1);
  assert.equal(
    runMutation(["diff", "main"], { run: runner(2, ["CaughtMutant", "MissedMutant"]), output, env }),
    1,
  );
  assert.throws(
    () => runMutation(["broad"], { run: runner(0, []), output, env: { QUALITY_MUTATION_GAPS: "yes" } }),
    /must be "report"/,
  );
});
