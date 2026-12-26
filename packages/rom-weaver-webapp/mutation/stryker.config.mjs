// Run through scripts/quality-mutation-webapp.mjs, which picks the files and reads the report.
export default {
  testRunner: "vitest",
  plugins: [import.meta.resolve("@stryker-mutator/vitest-runner")],
  vitest: { configFile: "vitest.unit.config.mjs" },
  coverageAnalysis: "perTest",
  // A mutant in module-level code reruns every test, so a few would take most of a shard.
  ignoreStatic: true,
  // Tests read ../../docs and ../../crates, which a copied sandbox would not have.
  inPlace: true,
  disableTypeChecks: false,
  tempDirName: "../../.agent/quality-mutation/stryker-tmp",
  reporters: ["progress-append-only", "json"],
  jsonReporter: { fileName: "../../.agent/quality-mutation/stryker.json" },
  dryRunTimeoutMinutes: 30,
  timeoutMS: 20_000,
  allowConsoleColors: false,
};
