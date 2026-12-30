import { normalizeRelativeFilePath } from "../../../storage/shared/path-utils.ts";
import { DEFAULT_VFS_ROOT } from "../../../storage/vfs/path.ts";

const WORKER_OPFS_MOUNTPOINT = DEFAULT_VFS_ROOT;
const WORKER_STORAGE_BUCKETS = ["input", "patches", "output", "temp"] as const;
type WorkerStorageBucket = (typeof WORKER_STORAGE_BUCKETS)[number] | "inputs" | "outputs" | "temps";

// Runs of slashes are collapsed first, so at most one can be left at the end.
const TRAILING_SLASH_REGEX = /\/$/;

const normalizeWorkerStorageMountPoint = (mountPoint: string, fallback = WORKER_OPFS_MOUNTPOINT) => {
  const normalized = `/${String(mountPoint || fallback)}`.replace(/\/+/g, "/");
  return normalized.replace(TRAILING_SLASH_REGEX, "") || fallback;
};

const getWorkerStorageBucketPath = (mountPoint: string, relativePath: string, fallbackFileName?: string) =>
  `${normalizeWorkerStorageMountPoint(mountPoint)}/${normalizeRelativeFilePath(relativePath, fallbackFileName)}`;

export type { WorkerStorageBucket };
export { getWorkerStorageBucketPath, WORKER_OPFS_MOUNTPOINT };
