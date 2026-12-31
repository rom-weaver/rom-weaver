/** What scripts/vite-config/channel-stamp.mjs stamps into a deployment, from scripts/version.mjs. */
type BuildInfo = {
  commitHash: string;
  commitsSinceVersion: number | null;
  dirtyHash: string;
  gitBranch: string;
  version: string;
  versionBranch: string;
  versionIsTagged: boolean;
};

const isBuildInfo = (value: unknown): value is BuildInfo =>
  typeof value === "object" && value !== null && typeof (value as Partial<BuildInfo>).version === "string";

// Pages get the values from build-info.js, which loads before the bundle. The service worker
// cannot load it, so the stamp writes the values into its script.
const readStampedBuildInfo = (): BuildInfo | undefined => {
  const stamped: unknown = globalThis.__ROM_WEAVER_BUILD_INFO__;
  return isBuildInfo(stamped) ? stamped : undefined;
};

const stampedBuildInfo = readStampedBuildInfo();
const APP_VERSION = stampedBuildInfo?.version ?? "";
const COMMIT_HASH = stampedBuildInfo?.commitHash ?? "";
const COMMITS_SINCE_VERSION = stampedBuildInfo?.commitsSinceVersion ?? null;
const GIT_BRANCH = stampedBuildInfo?.gitBranch ?? "";
const DIRTY_HASH = stampedBuildInfo?.dirtyHash ?? "";

const COMMITS_AHEAD = Math.max(COMMITS_SINCE_VERSION ?? 0, 0);
const COMMIT_DISTANCE_LABEL = COMMITS_AHEAD ? `+${COMMITS_AHEAD}` : "";
/** The 8-character commit, with `*` for a dirty build; "" when the build has no commit. */
const COMMIT_LABEL = COMMIT_HASH ? `${COMMIT_HASH.slice(0, 8)}${DIRTY_HASH ? "*" : ""}` : "";

const formatBuildVersion = ({ commitHash, dirtyHash, version, versionBranch, versionIsTagged }: BuildInfo) => {
  // A clean build of the tagged release commit is just the version, no suffix.
  if (versionIsTagged && !dirtyHash) return version;
  const versionBranchPrefix = versionBranch ? `${versionBranch}.` : "";
  return `${version}+${versionBranchPrefix}${dirtyHash ? `dirty.${dirtyHash}` : commitHash}`;
};
const APP_BUILD_VERSION = stampedBuildInfo ? formatBuildVersion(stampedBuildInfo) : "";

export {
  APP_BUILD_VERSION,
  APP_VERSION,
  COMMITS_AHEAD,
  COMMITS_SINCE_VERSION,
  COMMIT_DISTANCE_LABEL,
  COMMIT_HASH,
  COMMIT_LABEL,
  DIRTY_HASH,
  GIT_BRANCH,
};
