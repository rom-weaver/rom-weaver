import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const vfs = {
    read: vi.fn(async (_path: string, buffer: Uint8Array) => {
      buffer.set(new TextEncoder().encode("cue"));
      return 3;
    }),
    stat: vi.fn(async () => ({ size: 3 })),
    truncate: vi.fn(async () => undefined),
    write: vi.fn(async () => 3),
  };
  return { createOptions: [] as unknown[], vfs };
});

vi.mock("../../src/lib/path-utils.ts", () => ({
  getPathBaseName: (path: string, fallback = "") =>
    String(path || fallback)
      .split(/[\\/]/u)
      .pop() || fallback,
}));
vi.mock("../../src/storage/browser/browser-large-file-vfs.ts", () => ({
  createBrowserLargeFileVfs: (options: unknown) => {
    state.createOptions.push(options);
    return state.vfs;
  },
}));
vi.mock("../../src/workers/shared/worker-storage/storage-layout.ts", () => ({ WORKER_OPFS_MOUNTPOINT: "/work" }));
vi.mock("../../src/platform/browser/workflow-runtime-helpers.ts", () => ({
  joinPath: (...parts: string[]) => parts.join("/").replace(/\/+/gu, "/"),
  normalizeEntryPath: (path: string) => path.replace(/\\/gu, "/"),
}));

const {
  browserVfs,
  filterOutputCandidatesAwayFromSource,
  getBrowserExtractOutputPathCandidates,
  readTextFromBrowserVfs,
  sumBrowserVfsPathBytes,
  writeTextToBrowserVfs,
} = await import("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts");

beforeEach(() => {
  vi.clearAllMocks();
  state.vfs.stat.mockResolvedValue({ size: 3 });
  state.vfs.read.mockImplementation(async (_path: string, buffer: Uint8Array) => {
    buffer.set(new TextEncoder().encode("cue"));
    return 3;
  });
});

describe("browser workflow VFS cleanup helpers", () => {
  it("builds output candidates and excludes the source", () => {
    expect(filterOutputCandidatesAwayFromSource(["/work/a", "/work/source"], "/work/source")).toEqual(["/work/a"]);
    expect(filterOutputCandidatesAwayFromSource(["/work/a"], "")).toEqual(["/work/a"]);
    expect(getBrowserExtractOutputPathCandidates("/work/out", "folder/game.bin")).toEqual([
      "/work/out/folder/game.bin",
      "/work/out/game.bin",
    ]);
    expect(getBrowserExtractOutputPathCandidates("/work/out", "")).toEqual([]);
  });

  it("keeps its files under the worker's storage root", () => {
    expect(state.createOptions).toEqual([{ rootPath: "/work" }]);
  });

  it("ignores padding when it compares and builds paths", () => {
    expect(filterOutputCandidatesAwayFromSource([" /work/source ", "/work/a"], " /work/source ")).toEqual(["/work/a"]);
    expect(getBrowserExtractOutputPathCandidates("/work/out", "game.bin ")).toEqual(["/work/out/game.bin"]);
  });

  it("returns the candidates as they are when there is no source", () => {
    const candidates = ["", "/work/a"];
    for (const source of ["", " "]) expect(filterOutputCandidatesAwayFromSource(candidates, source)).toBe(candidates);
  });

  it("reads the whole file, and nothing from a missing or empty one", async () => {
    await readTextFromBrowserVfs("/work/game.cue");
    expect(state.vfs.read).toHaveBeenCalledWith("/work/game.cue", expect.any(Uint8Array), {
      bufferOffset: 0,
      fileOffset: 0,
      length: 3,
    });
    state.vfs.read.mockClear();
    for (const stat of [null, { size: 0 }]) {
      state.vfs.stat.mockResolvedValue(stat as never);
      await expect(readTextFromBrowserVfs("/work/game.cue")).resolves.toBe("");
    }
    expect(state.vfs.read).not.toHaveBeenCalled();
  });

  it("only empties the file for empty text", async () => {
    await writeTextToBrowserVfs("/work/out.cue", "");
    expect(state.vfs.truncate).toHaveBeenCalledWith("/work/out.cue", 0);
    expect(state.vfs.write).not.toHaveBeenCalled();
  });

  it("counts a path without a usable size as empty", async () => {
    state.vfs.stat.mockResolvedValueOnce(null as never).mockResolvedValueOnce({ size: Number.NaN });
    await expect(sumBrowserVfsPathBytes(["/work/a", "/work/b", "/work/c"])).resolves.toBe(3);
  });

  it("reads and writes text through the browser VFS and sums available paths", async () => {
    await expect(readTextFromBrowserVfs("/work/game.cue")).resolves.toBe("cue");
    await writeTextToBrowserVfs("/work/out.cue", 'FILE "track.bin" BINARY');
    expect(state.vfs.truncate).toHaveBeenCalledWith("/work/out.cue", 0);
    expect(state.vfs.write).toHaveBeenCalledWith("/work/out.cue", expect.any(Uint8Array), { fileOffset: 0 });
    state.vfs.stat.mockImplementation(async (path: string) => {
      if (path.endsWith("missing")) throw new Error("gone");
      return path.endsWith("zero") ? { size: -1 } : { size: 4.9 };
    });
    await expect(sumBrowserVfsPathBytes(["/work/a", "/work/missing", "/work/zero"])).resolves.toBe(4);
    expect(browserVfs).toBe(state.vfs);
  });
});
