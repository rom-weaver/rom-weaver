import { describe, expect, it } from "vitest";
import {
  getWorkerStorageBucketPath,
  WORKER_OPFS_MOUNTPOINT,
} from "../../src/workers/shared/worker-storage/storage-layout.ts";

describe("getWorkerStorageBucketPath", () => {
  it.each([
    ["work", "/work/game.bin"],
    ["/work", "/work/game.bin"],
    ["///work///nested//", "/work/nested/game.bin"],
    ["", `${WORKER_OPFS_MOUNTPOINT}/game.bin`],
    ["/", `${WORKER_OPFS_MOUNTPOINT}/game.bin`],
  ])("puts a file under the mount point %j", (mountPoint, expected) => {
    expect(getWorkerStorageBucketPath(mountPoint, "game.bin")).toBe(expected);
  });

  it("names a file that has no name", () => {
    expect(getWorkerStorageBucketPath("/work", "")).toBe("/work/file.bin");
    expect(getWorkerStorageBucketPath("/work", "", "disc.iso")).toBe("/work/disc.iso");
  });
});
