import { describe, expect, it, vi } from "vitest";
import {
  copyRuntimeOutputToPath,
  createRuntimeOutputFromBytes,
  readRuntimeOutputBlob,
  readRuntimeOutputFile,
} from "../../src/storage/vfs/runtime-output.ts";
import type { LargeFileVfs } from "../../src/storage/vfs/types.ts";

const createVfs = () => {
  const files = new Map<string, Uint8Array>();
  const vfs: LargeFileVfs = {
    createOutputRef: async (path: string, fileName: string, options = {}) => ({
      dispose: async () => undefined,
      fileName,
      path,
      saveAs: async () => undefined,
      size: (options as { size?: number }).size ?? 0,
      vfs,
    }),
    hostKind: "browser-opfs",
    normalizePath: (path: string) => path,
    read: vi.fn(async (path: string, buffer: ArrayBuffer | ArrayBufferView, options = {}) => {
      const source = files.get(path) || new Uint8Array();
      const fileOffset = options.fileOffset || 0;
      const bufferOffset = options.bufferOffset || 0;
      const length = Math.min(options.length ?? source.byteLength - fileOffset, source.byteLength - fileOffset);
      const target =
        buffer instanceof ArrayBuffer
          ? new Uint8Array(buffer)
          : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
      if (length > 0) target.set(source.subarray(fileOffset, fileOffset + length), bufferOffset);
      return Math.max(0, length);
    }),
    remove: vi.fn(async (path: string) => {
      files.delete(path);
    }),
    rootPath: "/work",
    saveAs: vi.fn(),
    stat: vi.fn(),
    truncate: vi.fn(async (path: string) => {
      files.set(path, new Uint8Array());
    }),
    write: vi.fn(async (path: string, bytes: ArrayBuffer | ArrayBufferView) => {
      const view =
        bytes instanceof ArrayBuffer
          ? new Uint8Array(bytes)
          : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      files.set(path, new Uint8Array(view));
      return view.byteLength;
    }),
  };
  return { files, vfs };
};

describe("runtime output paths", () => {
  it("copies a path-backed output into the emulator retention scope", async () => {
    const { files, vfs } = createVfs();
    files.set("/work/patched.nes", new Uint8Array([1, 2, 3]));

    const retained = await copyRuntimeOutputToPath(
      {
        fileName: "patched.nes",
        path: "/work/patched.nes",
        size: 3,
        vfs,
      },
      "patched.nes",
    );

    expect(retained.path).toMatch(/^\/work\/runtime-output\/emulator\/[0-9a-f-]+-patched\.nes$/);
    expect(files.get(retained.path)).toEqual(new Uint8Array([1, 2, 3]));
    expect(new Uint8Array(await (await retained.getBlob()).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    await retained.dispose();
    expect(files.has(retained.path)).toBe(false);
  });

  it("returns a native VFS file snapshot without reading the output into a second buffer", async () => {
    const { vfs } = createVfs();
    const nativeFile = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "application/octet-stream" }) as File;
    vfs.getFile = vi.fn(async () => nativeFile);

    const blob = await readRuntimeOutputBlob({
      mediaType: "application/x-rom",
      path: "/work/large.bin",
      size: 3,
      vfs,
    });

    expect(vfs.getFile).toHaveBeenCalledWith("/work/large.bin");
    expect(vfs.read).not.toHaveBeenCalled();
    expect(blob.type).toBe("application/x-rom");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("hands a reader the stored file without copying it", async () => {
    const { vfs } = createVfs();
    const source = new Blob([new Uint8Array([1, 2, 3, 4])]);
    const nativeFile = {
      arrayBuffer: vi.fn(() => source.arrayBuffer()),
      size: source.size,
      slice: vi.fn((start?: number, end?: number, type?: string) => source.slice(start, end, type)),
      type: "",
    };
    vfs.getFile = vi.fn(async () => nativeFile as unknown as File);

    const blob = await readRuntimeOutputFile({ mediaType: "application/x-rom", path: "/work/game.bin", size: 3, vfs });

    // One slice of the whole file, and no bytes read: the view stays backed by browser storage.
    expect(nativeFile.slice).toHaveBeenCalledExactlyOnceWith(0, 3, "application/x-rom");
    expect(nativeFile.arrayBuffer).not.toHaveBeenCalled();
    expect(vfs.read).not.toHaveBeenCalled();
    expect(blob.type).toBe("application/x-rom");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("falls back to an owned copy when the VFS has no stored files", async () => {
    const { files, vfs } = createVfs();
    files.set("/work/game.bin", new Uint8Array([5, 6]));

    const blob = await readRuntimeOutputFile({ path: "/work/game.bin", size: 2, vfs });

    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([5, 6]));
  });

  it("gives a retained output a stored-file view next to its owned copy", async () => {
    const { files, vfs } = createVfs();
    files.set("/work/patched.nes", new Uint8Array([1, 2, 3]));
    const retained = await copyRuntimeOutputToPath(
      { fileName: "patched.nes", path: "/work/patched.nes", size: 3, vfs },
      "patched.nes",
    );
    const nativeFile = new Blob([files.get(retained.path) ?? new Uint8Array()]) as File;
    vfs.getFile = vi.fn(async () => nativeFile);
    vi.mocked(vfs.read).mockClear();

    const view = await retained.getFile?.();

    expect(vfs.getFile).toHaveBeenCalledWith(retained.path);
    expect(vfs.read).not.toHaveBeenCalled();
    expect(new Uint8Array(await (view ?? new Blob()).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("copies a native VFS file snapshot one bounded chunk at a time", async () => {
    const { vfs } = createVfs();
    const chunkSize = 8 * 1024 * 1024;
    const bytes = new Uint8Array(chunkSize * 2 + 3).map((_, index) => index % 251);
    const source = new Blob([bytes]);
    // WebKit buffers a whole streamed Blob several times over, so a disc-sized stream crashes an iOS tab.
    const nativeFile = {
      size: source.size,
      slice: vi.fn((start?: number, end?: number) => source.slice(start, end)),
      stream: vi.fn(() => source.stream()),
      type: "",
    };
    vfs.getFile = vi.fn(async () => nativeFile as unknown as File);

    const blob = await readRuntimeOutputBlob({ path: "/work/disc.chd", size: bytes.byteLength, vfs });

    expect(nativeFile.stream).not.toHaveBeenCalled();
    for (const [start = 0, end = bytes.byteLength] of nativeFile.slice.mock.calls) {
      expect(end - start).toBeLessThanOrEqual(chunkSize);
    }
    // toEqual on two 16 MiB arrays exhausts the test worker's heap.
    expect(Buffer.from(await blob.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it("removes a randomized output path and runs caller cleanup when construction fails", async () => {
    const { files, vfs } = createVfs();
    const cleanup = vi.fn();
    vi.mocked(vfs.write).mockRejectedValueOnce(new Error("write failed"));

    await expect(
      createRuntimeOutputFromBytes(vfs, new Uint8Array([1]), "failed.bin", { cleanup, pathPrefix: "failed" }),
    ).rejects.toThrow("write failed");

    const outputPath = vi.mocked(vfs.truncate).mock.calls[0]?.[0];
    expect(outputPath).toMatch(/^\/work\/failed\/[0-9a-f-]+-failed\.bin$/);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(vfs.remove).toHaveBeenCalledWith(outputPath);
    expect(files.has(outputPath || "")).toBe(false);
  });

  it("keeps same-basename outputs in their path-prefix ownership scopes", async () => {
    const { files, vfs } = createVfs();
    const first = await createRuntimeOutputFromBytes(vfs, new Uint8Array([1]), "same.bin", { pathPrefix: "shared" });
    const second = await createRuntimeOutputFromBytes(vfs, new Uint8Array([2]), "same.bin", {
      pathPrefix: "shared",
    });

    expect(first.path).toMatch(/^\/work\/shared\/[0-9a-f-]+-same\.bin$/);
    expect(second.path).toMatch(/^\/work\/shared\/[0-9a-f-]+-same\.bin$/);
    expect(second.path).not.toBe(first.path);
    expect(files.get(first.path)).toEqual(new Uint8Array([1]));
    expect(files.get(second.path)).toEqual(new Uint8Array([2]));

    await first.dispose();
    expect(files.has(first.path)).toBe(false);
    expect(files.get(second.path)).toEqual(new Uint8Array([2]));
  });
});

it("cancels a large output snapshot between bounded chunks", async () => {
  const { vfs } = createVfs();
  const controller = new AbortController();
  const chunkSize = 8 * 1024 * 1024;
  const source = new Blob([new Uint8Array(chunkSize * 2)]);
  const slice = vi.fn((start: number, end: number) => {
    controller.abort();
    return source.slice(start, end);
  });
  vfs.getFile = vi.fn(async () => ({ type: "", slice }) as unknown as File);
  await expect(
    readRuntimeOutputBlob({ path: "/work/discs.zip", size: source.size, vfs }, controller.signal),
  ).rejects.toMatchObject({ code: "CANCELLED" });
  expect(slice).toHaveBeenCalledOnce();
});
