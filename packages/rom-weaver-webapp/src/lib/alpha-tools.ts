/** The page keeps the alpha tools setting on its root element from boot. */
const areAlphaToolsEnabled = (): boolean =>
  typeof document !== "undefined" && document.documentElement.dataset.alphaToolsEnabled === "true";

export { areAlphaToolsEnabled };
