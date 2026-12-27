// Run through scripts/quality-mutation-webapp.mjs, which picks the files and reads the report.
export default {
  testRunner: "vitest",
  plugins: [import.meta.resolve("@stryker-mutator/vitest-runner")],
  vitest: { configFile: "vitest.unit.config.mjs" },
  coverageAnalysis: "perTest",
  // Module-level code runs once, while its module loads, so every related test must rerun for its
  // mutants. With `true`, Stryker tries some of them against a few tests and reports false survivors.
  ignoreStatic: false,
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
