import { createLogger } from "../../lib/logging.ts";

const logger = createLogger("launch");

/**
 * Logs when the app became ready and, if the browser painted, when content first showed. Both are in ms
 * from `startedAt`, the page's time origin. On iOS that can be after the worker received the request.
 */
const logLaunchPaintTiming = () => {
  if (typeof performance === "undefined" || typeof performance.getEntriesByName !== "function") return;
  const firstPaint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
  logger.info("launch timing", {
    appReadyMs: Math.round(performance.now()),
    startedAt: Math.round(performance.timeOrigin),
    ...(firstPaint === undefined ? {} : { firstContentMs: Math.round(firstPaint) }),
  });
};

export { logLaunchPaintTiming };
