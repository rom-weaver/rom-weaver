import baseConfig from "./vitest.wasm.browser.config.mjs";

// Times WASM commands in the browser. scripts/bench-browser-compare.mjs runs this against two checkouts.
export default {
  ...baseConfig,
  test: {
    ...baseConfig.test,
    include: ["tests/wasm/browser-speed.timing.mjs"],
    testTimeout: 900_000,
  },
};
