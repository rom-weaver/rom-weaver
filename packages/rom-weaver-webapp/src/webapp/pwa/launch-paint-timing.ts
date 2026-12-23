import { createLogger } from "../../lib/logging.ts";

const logger = createLogger("launch");

/** Logs when this page first showed content, in ms from the start of the navigation. */
const logLaunchPaintTiming = () => {
  if (typeof performance === "undefined" || typeof performance.getEntriesByName !== "function") return;
  const firstPaint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
  logger.info("launch timing", {
    appReadyMs: Math.round(performance.now()),
    ...(firstPaint === undefined ? {} : { firstContentMs: Math.round(firstPaint) }),
  });
};

export { logLaunchPaintTiming };
