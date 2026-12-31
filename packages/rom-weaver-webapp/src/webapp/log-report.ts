import { getLogLevel } from "../lib/logging.ts";
import type { LogLevel } from "../types/logging.ts";
import { CHANNEL_BADGE, COMMIT_DISTANCE_LABEL } from "./build-channel.ts";
import { APP_VERSION, COMMIT_LABEL } from "./build-version.ts";
import { formatCopyLine } from "./log-lines.ts";
import { getLogEntries, type LogStoreEntry } from "./log-store.ts";
import { readPwaState } from "./pwa/pwa-state.ts";

const describeBuild = () => {
  const commit = COMMIT_LABEL ? `, commit ${COMMIT_LABEL}` : "";
  return `rom-weaver ${APP_VERSION || "development build"}${COMMIT_DISTANCE_LABEL}${commit}, ${CHANNEL_BADGE.toLowerCase() || "production"}`;
};

/** The current page and log level. Neither describes the last visit. */
const describeCurrentVisit = (logLevel: LogLevel, startedAt: string | undefined) => [
  `Page: ${location.pathname}, ${readPwaState() ? "installed app" : "browser tab"}, shared memory ${globalThis.crossOriginIsolated ? "on" : "off"}`,
  `Log: level ${logLevel}${startedAt ? `, from ${startedAt}` : ""}`,
];

const describeLastVisit = (startedAt: string | undefined) => [
  ...(startedAt ? [`Log: from ${startedAt}`] : []),
  "This log is from the last visit. That visit may have used another version.",
];

/**
 * The lines that open a copied or downloaded log. People paste them in public bug reports. They MUST hold no address,
 * file name, or setting that is private: of the page's address, only the path is given.
 */
const formatLogReportHeader = ({
  lastVisit = false,
  logLevel,
  startedAt,
}: {
  /** The log is from the page's last visit, so its level and page are unknown. */
  lastVisit?: boolean;
  logLevel: LogLevel;
  /** The time of the first line. The lines themselves give no date. */
  startedAt: string | undefined;
}): string =>
  [
    describeBuild(),
    `Browser: ${navigator.userAgent}`,
    `Device: ${navigator.platform || "unknown"}, screen ${screen.width}x${screen.height} at ${devicePixelRatio}x, ${navigator.hardwareConcurrency} CPU threads`,
    ...(lastVisit ? describeLastVisit(startedAt) : describeCurrentVisit(logLevel, startedAt)),
  ].join("\n");

/** Enough lines to show what came before an error, and few enough to paste in a message. */
const ERROR_REPORT_LINES = 50;

/** A log as people paste it: the header, the error if one is given, and the lines. */
const formatLogReport = ({
  entries,
  errorMessage,
  lastVisit,
  logLevel,
}: {
  entries: readonly LogStoreEntry[];
  errorMessage?: string;
  lastVisit?: boolean;
  logLevel: LogLevel;
}): string =>
  [
    formatLogReportHeader({ lastVisit, logLevel, startedAt: entries[0]?.timestamp }),
    errorMessage === undefined ? "" : `Error: ${errorMessage.trim()}`,
    entries.map(formatCopyLine).join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

/** What **Copy details** on an error gives: the app and device, the error as shown, and the newest log lines. */
const formatErrorReport = (errorMessage: string): string =>
  formatLogReport({ entries: getLogEntries().slice(-ERROR_REPORT_LINES), errorMessage, logLevel: getLogLevel() });

export { formatErrorReport, formatLogReport, formatLogReportHeader };
