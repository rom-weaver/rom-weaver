import { getLogLevel } from "../lib/logging.ts";
import type { LogLevel } from "../types/logging.ts";
import { CHANNEL_BADGE } from "./build-channel.ts";
import { APP_VERSION, COMMIT_HASH, COMMITS_SINCE_VERSION, DIRTY_HASH } from "./build-version.ts";
import { formatCopyLine } from "./log-lines.ts";
import { getLogEntries } from "./log-store.ts";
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

/** Enough lines to show what came before an error, and few enough to paste in a message. */
const ERROR_REPORT_LINES = 50;

/** What **Copy details** on an error gives: the app and device, the error as shown, and the newest log lines. */
const formatErrorReport = (message: string): string => {
  const entries = getLogEntries().slice(-ERROR_REPORT_LINES);
  const header = formatLogReportHeader({ logLevel: getLogLevel(), startedAt: entries[0]?.timestamp });
  return [header, `Error: ${message.trim()}`, entries.map(formatCopyLine).join("\n")].filter(Boolean).join("\n\n");
};

export { formatErrorReport, formatLogReportHeader };
