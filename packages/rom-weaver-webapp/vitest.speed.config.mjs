import baseConfig from "./vitest.wasm.browser.config.mjs";

const base = await baseConfig;

// Times WASM commands in the browser. scripts/bench-browser-compare.mjs runs this against two checkouts.
export default {
  ...base,
  test: {
    ...base.test,
    include: ["tests/wasm/browser-speed.timing.mjs"],
    testTimeout: 900_000,
  },
};
