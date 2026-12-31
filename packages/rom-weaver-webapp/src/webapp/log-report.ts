import type { LogLevel } from "../types/logging.ts";
import { CHANNEL_BADGE } from "./build-channel.ts";
import { APP_VERSION, COMMIT_HASH, COMMITS_SINCE_VERSION, DIRTY_HASH } from "./build-version.ts";
import { readPwaState } from "./pwa/pwa-state.ts";

const describeBuild = () => {
  const distance = COMMITS_SINCE_VERSION ? `+${COMMITS_SINCE_VERSION}` : "";
  const commit = COMMIT_HASH ? `, commit ${COMMIT_HASH.slice(0, 8)}${DIRTY_HASH ? "*" : ""}` : "";
  return `rom-weaver ${APP_VERSION || "development build"}${distance}${commit}, ${CHANNEL_BADGE.toLowerCase() || "production"}`;
};

/**
 * The lines that open a copied or downloaded log. People paste them in public bug reports. They MUST hold no address,
 * file name, or setting that is private: of the page's address, only the path is given.
 */
const formatLogReportHeader = ({
  lastVisit = false,
  logLevel,
  startedAt,
}: {
  /** The log is from the page's last visit, and only the current build is known. */
  lastVisit?: boolean;
  logLevel: LogLevel;
  /** The time of the first line. The lines themselves give no date. */
  startedAt: string | undefined;
}): string =>
  [
    describeBuild(),
    `Browser: ${navigator.userAgent}`,
    `Device: ${navigator.platform || "unknown"}, screen ${screen.width}x${screen.height} at ${devicePixelRatio}x, ${navigator.hardwareConcurrency} CPU threads`,
    `Page: ${location.pathname}, ${readPwaState() ? "installed app" : "browser tab"}, shared memory ${globalThis.crossOriginIsolated ? "on" : "off"}`,
    `Log: level ${logLevel}${startedAt ? `, from ${startedAt}` : ""}`,
    ...(lastVisit ? ["This log is from the last visit. That visit may have used another version."] : []),
  ].join("\n");

export { formatLogReportHeader };
