import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachPatchFileCleanup,
  attachPatchFileSourceRef,
  clonePatchFile,
  createBlobBackedPatchFile,
  createLazyExternalPatchFile,
  createLazyPatchFile,
  createOutputFile,
  createPatchFile,
  createSourceAccessFromSource,
  getDefaultCreatePatchOutputFileName,
  getPatchFileBlob,
  getPatchFileBytes,
  getPatchFileCleanup,
  getPatchFileExternalSource,
  getPatchFileHandle,
  getPatchFileSourceAccess,
  isBlobBackedPatchFile,
  isLazyExternalPatchFile,
  readPathSourcePrefix,
} from "../../src/lib/input/binary-service.ts";
import { shouldIdentifySource, skipSourceIdentification } from "../../src/lib/input/input-identification-policy.ts";

const { readPrefix } = vi.hoisted(() => ({ readPrefix: vi.fn() }));
vi.mock("../../src/workers/protocol/browser-opfs-worker-client.ts", () => ({ readBrowserOpfsPrefix: readPrefix }));

const BYTES = Uint8Array.of(1, 2, 3);
const OCTET_STREAM = "application/octet-stream";
const handle = { getFile: vi.fn(), kind: "file", name: "handle.bin" } as unknown as FileSystemFileHandle;

const outputFile = (fileName = "game.bin") => createOutputFile(BYTES, fileName);

/** A file whose details were set by hand, as a runtime adapter could leave them. */
const fileWith = (details: Record<string, unknown>) => Object.assign(outputFile(), details);

const accessOf = (source: unknown, fallback?: string) => createSourceAccessFromSource(source as never, fallback);

afterEach(() => {
  vi.unstubAllGlobals();
  readPrefix.mockReset();
});

describe("patch output names", () => {
  it.each([
    [undefined, "patch.ips"],
    ["  ", "patch.ips"],
    [" Game.sfc ", "Game.ips"],
  ])("names the patch for %j %s", (fileName, expected) => {
    expect(getDefaultCreatePatchOutputFileName(fileName, "ips")).toBe(expected);
  });
});

describe("createPatchFile", () => {
  it("keeps the choice not to identify a source", async () => {
    const source = { fileName: "game.bin", source: BYTES };
    expect(shouldIdentifySource(await createPatchFile(source as never, "x.bin"))).toBe(true);
    skipSourceIdentification(source);
    expect(shouldIdentifySource(await createPatchFile(source as never, "x.bin"))).toBe(false);
  });
});

describe("createSourceAccessFromSource", () => {
  it("opens a file handle", () => {
    const access = accessOf(handle);
    expect(access.getFileHandle()).toBe(handle);
    expect(access.getBlob()).toBeNull();
    expect(access.getExternalSource()).toStrictEqual({ fileName: "handle.bin", source: handle });
  });

  it.each([
    null,
    undefined,
    5,
    { getFile: vi.fn(), kind: "directory" },
    { kind: "file" },
    { getFile: vi.fn() },
    Object.assign(() => undefined, { getFile: vi.fn(), kind: "file" }),
  ])("finds nothing to read in %s", (source) => {
    const access = accessOf(source);
    expect(access.getFileHandle()).toBeNull();
    expect(access.getBlob()).toBeNull();
    expect(access.getFilePath()).toBeNull();
    expect(access.getExternalSource()).toBeNull();
    expect(access.fileName).toBe("source.bin");
    expect(access).not.toHaveProperty("size");
  });

  it("does not open a blank path", () => {
    expect(accessOf("  ").getFilePath()).toBeNull();
    expect(accessOf("  ").getExternalSource()).toBeNull();
  });

  it("reads a path", () => {
    const access = accessOf("/work/game.bin");
    expect(access.getFilePath()).toBe("/work/game.bin");
    expect(access.getExternalSource()).toStrictEqual({ fileName: "game.bin", source: "/work/game.bin" });
  });

  it("reads a path where the runtime has no Blob", () => {
    vi.stubGlobal("Blob", undefined);
    const access = accessOf(handle);
    expect(access.getBlob()).toBeNull();
    expect(access.getExternalSource()?.source).toBe(handle);
  });

  it("carries the size as a whole number", () => {
    const access = accessOf({ size: 12.7, source: "/work/game.bin" });
    expect(access.size).toBe(12);
    expect(access.getExternalSource()).toStrictEqual({ fileName: "game.bin", size: 12, source: "/work/game.bin" });
    expect(accessOf({ size: -5, source: "/work/game.bin" }).size).toBe(0);
  });

  it("names a source from the fallback when it has no usable name", () => {
    expect(accessOf({}, " game.bin ").fileName).toBe("game.bin");
    expect(accessOf({ fileName: "  " }, "game.bin").fileName).toBe("game.bin");
  });
});

describe("blob sources", () => {
  const external = (blob: Blob, fileName: string, options = {}) =>
    getPatchFileExternalSource(fileWith({ _file: blob, fileName }), undefined, options)?.source as File;

  it("gives an unnamed blob the file's name and keeps its contents", async () => {
    const named = external(new Blob([BYTES]), "game.bin");
    expect(named).toBeInstanceOf(File);
    expect(named.name).toBe("game.bin");
    expect(named.type).toBe(OCTET_STREAM);
    expect(new Uint8Array(await named.arrayBuffer())).toEqual(BYTES);
  });

  it("renames a file and keeps its type and date", () => {
    const file = new File([BYTES], "old.bin", { lastModified: 1234, type: "image/png" });
    const renamed = external(file, "game.bin");
    expect(renamed.name).toBe("game.bin");
    expect(renamed.type).toBe("image/png");
    expect(renamed.lastModified).toBe(1234);
  });

  it("keeps the size beside the named blob", () => {
    const file = fileWith({ _file: new Blob([BYTES]) });
    expect(getPatchFileExternalSource(file)).toMatchObject({ fileName: "game.bin", size: 3 });
  });

  it("hands a blob source on unchanged unless asked for the browser's own", () => {
    const blob = new Blob([BYTES]);
    const access = accessOf({ fileName: "game.bin", source: blob });
    expect(access.getExternalSource()).toStrictEqual({ fileName: "game.bin", size: 3, source: blob });
    expect(access.getExternalSource({ preferDirectBrowserSource: true })?.source).toBeInstanceOf(File);
  });

  it("passes a file that already has the name through", () => {
    const file = new File([BYTES], "game.bin");
    expect(external(file, "game.bin")).toBe(file);
  });

  it("makes a file of a plain blob that only claims the name", () => {
    expect(external(Object.assign(new Blob([BYTES]), { name: "game.bin" }), "game.bin")).toBeInstanceOf(File);
  });

  it("makes one file for each name of a blob", () => {
    const blob = new Blob([BYTES]);
    const first = external(blob, "one.bin");
    const second = external(blob, "two.bin");
    expect(second).not.toBe(first);
    expect(external(blob, "one.bin")).toBe(first);
    expect(external(blob, "two.bin")).toBe(second);
  });

  it("keeps the blob where the runtime has no File", () => {
    const blob = new Blob([BYTES]);
    vi.stubGlobal("File", undefined);
    expect(external(blob, "game.bin")).toBe(blob);
  });
});

describe("external sources of a file", () => {
  const blob = new File([BYTES], "game.bin");
  const sourceRef = { fileName: "stored.bin", source: "/work/stored.bin" };
  const sourceOf = (details: Record<string, unknown>, options?: { preferDirectBrowserSource?: boolean }) =>
    getPatchFileExternalSource(fileWith(details), undefined, options)?.source;

  it("prefers the attached source, then the blob, the handle, and the path", () => {
    const all = { _file: blob, _fileHandle: handle, _sourceRef: sourceRef, filePath: "/work/game.bin" };
    expect(sourceOf(all)).toBe("/work/stored.bin");
    expect(sourceOf({ ...all, _sourceRef: null })).toBe(blob);
    expect(sourceOf({ ...all, _file: undefined, _sourceRef: null })).toBe(handle);
    expect(sourceOf({ filePath: "/work/game.bin" })).toBe("/work/game.bin");
    expect(sourceOf({})).toBeUndefined();
  });

  it("prefers the browser's own source when asked to", () => {
    const direct = { preferDirectBrowserSource: true };
    expect(sourceOf({ _file: blob, _fileHandle: handle, _sourceRef: sourceRef }, direct)).toBe(handle);
    expect(sourceOf({ _file: blob, _sourceRef: sourceRef }, direct)).toBe(blob);
    expect(sourceOf({ _sourceRef: sourceRef }, direct)).toBe("/work/stored.bin");
  });

  it("leaves an unknown size out", () => {
    const file = fileWith({ fileSize: Number.NaN, filePath: "/work/game.bin" });
    expect(getPatchFileExternalSource(file)).toStrictEqual({ fileName: "game.bin", source: "/work/game.bin" });
    expect(getPatchFileSourceAccess(file)).not.toHaveProperty("size");
  });

  it("names the file from the fallback when it has none", () => {
    expect(getPatchFileSourceAccess(outputFile(), "fallback.bin").fileName).toBe("game.bin");
    expect(getPatchFileSourceAccess(outputFile(""), "fallback.bin").fileName).toBe("fallback.bin");
    expect(getPatchFileSourceAccess(outputFile("")).fileName).toBe("source.bin");
  });

  it.each([undefined, 5, " "])("has no path for %j", (filePath) => {
    expect(getPatchFileSourceAccess(fileWith({ filePath })).getFilePath()).toBeNull();
  });

  it("reads only real blobs as blobs", () => {
    expect(getPatchFileBlob(fileWith({ _file: blob }))).toBe(blob);
    expect(isBlobBackedPatchFile(fileWith({ _file: blob }))).toBe(true);
    expect(getPatchFileBlob(fileWith({ _file: { size: 3 } }))).toBeNull();
    expect(isBlobBackedPatchFile(outputFile())).toBe(false);
    vi.stubGlobal("Blob", undefined);
    expect(getPatchFileBlob(fileWith({ _file: blob }))).toBeNull();
  });
});

describe("attachPatchFileSourceRef", () => {
  const attached = (details: Record<string, unknown>, sourceRef: Record<string, unknown> | null) =>
    getPatchFileExternalSource(attachPatchFileSourceRef(fileWith(details), sourceRef as never));

  it("fills the name and size in from the file", () => {
    const expected = { fileName: "game.bin", size: 3, source: "/work/a" };
    expect(attached({}, { source: "/work/a" })).toStrictEqual(expected);
    expect(attached({}, { fileName: 5, size: "9", source: "/work/a" })).toStrictEqual(expected);
  });

  it("keeps the source's own name and size", () => {
    const own = { fileName: "own.bin", size: 9, source: "/work/a" };
    expect(attached({}, own)).toStrictEqual(own);
  });

  it("leaves the size out when neither knows it", () => {
    expect(attached({ fileSize: undefined }, { source: "/work/a" })).toStrictEqual({
      fileName: "game.bin",
      source: "/work/a",
    });
  });

  it.each(["", 5])("drops a source with no name when the file's name is %j", (fileName) => {
    expect(attached({ fileName }, { source: "/work/a" })).toBeNull();
  });

  it("removes the old source for one it cannot read", () => {
    const file = attachPatchFileSourceRef(outputFile(), { fileName: "a", source: "/work/a" });
    expect(
      getPatchFileExternalSource(attachPatchFileSourceRef(file, { fileName: "a", source: 5 } as never)),
    ).toBeNull();
  });
});

describe("cleanup", () => {
  it("does not add a cleanup when there is none to run", () => {
    expect(getPatchFileCleanup(attachPatchFileCleanup(outputFile(), undefined))).toBeUndefined();
  });

  it("runs the earlier cleanup first", async () => {
    const order: string[] = [];
    const file = attachPatchFileCleanup(outputFile(), () => void order.push("first"));
    attachPatchFileCleanup(file, () => void order.push("second"));
    await getPatchFileCleanup(file)?.();
    expect(order).toEqual(["first", "second"]);
  });
});

describe("clonePatchFile", () => {
  it("copies the sources and the cleanup under the new name", () => {
    const cleanup = vi.fn();
    const file = createLazyExternalPatchFile("game.bin", { fileHandle: handle, filePath: "/work/game.bin", size: 3 });
    Object.assign(file, { _cleanup: cleanup, _file: new Blob([BYTES]) });
    const clone = clonePatchFile(file, "renamed.bin");
    expect(clone.fileName).toBe("renamed.bin");
    expect(clonePatchFile(file).fileName).toBe("game.bin");
    expect(getPatchFileHandle(clone)).toBe(handle);
    expect(getPatchFileBlob(clone)).toBe(getPatchFileBlob(file));
    expect(getPatchFileCleanup(clone)).toBe(cleanup);
    expect(getPatchFileExternalSource(clone)).toStrictEqual({
      fileName: "game.bin",
      size: 3,
      source: "/work/game.bin",
    });
  });
});

describe("clones of lazy files", () => {
  const needsStaging = (file: object) => (file as { _browserFileBacked?: boolean })._browserFileBacked === true;

  it("still need staging, while clones of other files do not", () => {
    const lazy = clonePatchFile(createLazyExternalPatchFile("game.bin"));
    expect(isLazyExternalPatchFile(lazy)).toBe(true);
    expect(needsStaging(lazy)).toBe(true);
    const plain = clonePatchFile(outputFile());
    expect(isLazyExternalPatchFile(plain)).toBe(false);
    expect(needsStaging(plain)).toBe(false);
  });
});

describe("createLazyExternalPatchFile", () => {
  it("has defaults for everything but the name", () => {
    const file = createLazyExternalPatchFile("", { filePath: "" });
    expect(file.fileName).toBe("output.bin");
    expect(file.fileSize).toBe(0);
    expect(file.fileType).toBe(OCTET_STREAM);
    expect(file.filePath).toBeUndefined();
    expect(getPatchFileHandle(file)).toBeNull();
    expect(getPatchFileExternalSource(file)).toBeNull();
    expect(isLazyExternalPatchFile(file)).toBe(true);
  });

  it("describes the staged file", () => {
    const file = createLazyExternalPatchFile("game.bin", { filePath: "/work/a", fileType: "image/png", size: 3.5 });
    expect(file.fileType).toBe("image/png");
    expect(file.filePath).toBe("/work/a");
    expect(getPatchFileExternalSource(file)).toStrictEqual({ fileName: "game.bin", size: 3, source: "/work/a" });
  });

  it("opens the handle when it has no path", () => {
    const file = createLazyExternalPatchFile("game.bin", { fileHandle: handle, size: Number.NaN });
    expect(getPatchFileHandle(file)).toBe(handle);
    expect(getPatchFileExternalSource(file)).toStrictEqual({ fileName: "game.bin", size: 0, source: handle });
  });
});

describe("blob-backed files", () => {
  const namedBlob = Object.assign(new Blob([BYTES], { type: "image/png" }), { name: "blob.bin" });

  it.each([true, false])("keeps the blob, its handle, and its cleanup (read into memory: %j)", async (materialize) => {
    const cleanup = vi.fn();
    const file = await createBlobBackedPatchFile(namedBlob, "game.bin", cleanup, handle, { materialize });
    expect(isLazyExternalPatchFile(file)).toBe(!materialize);
    expect(file.fileName).toBe("game.bin");
    expect(file.fileType).toBe("image/png");
    expect(getPatchFileBlob(file)).toBe(namedBlob);
    expect(getPatchFileHandle(file)).toBe(handle);
    expect(getPatchFileExternalSource(file)).toStrictEqual({ fileName: "game.bin", size: 3, source: namedBlob });
    await getPatchFileCleanup(file)?.();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it.each([true, false])("names the file from the blob, or output.bin (read into memory: %j)", async (materialize) => {
    const nameOf = async (blob: Blob) =>
      (await createBlobBackedPatchFile(blob, "", undefined, null, { materialize })).fileName;
    await expect(nameOf(namedBlob)).resolves.toBe("blob.bin");
    await expect(nameOf(new Blob([BYTES]))).resolves.toBe("output.bin");
  });

  it("reads a blob into memory by default", async () => {
    const file = await createBlobBackedPatchFile(new Blob([BYTES]), "game.bin");
    expect(getPatchFileHandle(file)).toBeNull();
    expect(getPatchFileBytes(file)).toEqual(BYTES);
  });
});

describe("createLazyPatchFile", () => {
  it("reads bytes at once but leaves a blob unread", async () => {
    const fromBytes = await createLazyPatchFile(BYTES as never, "game.bin");
    expect(isLazyExternalPatchFile(fromBytes)).toBe(false);
    expect(getPatchFileBytes(fromBytes)).toEqual(BYTES);
    expect(isLazyExternalPatchFile(await createLazyPatchFile(new Blob([BYTES]) as never, "game.bin"))).toBe(true);
  });

  it("keeps the choice not to identify a blob", async () => {
    const blob = new Blob([BYTES]);
    skipSourceIdentification(blob);
    const file = await createBlobBackedPatchFile(blob, "game.bin", undefined, null, { materialize: false });
    expect(shouldIdentifySource(file)).toBe(false);
  });

  it("keeps the choice not to identify a named blob", async () => {
    const source = { fileName: "game.bin", source: new Blob([BYTES]) };
    skipSourceIdentification(source);
    expect(shouldIdentifySource(await createLazyPatchFile(source as never, "x.bin"))).toBe(false);
  });
});

describe("getPatchFileBytes", () => {
  it("copies the stored bytes", () => {
    const file = outputFile();
    const bytes = getPatchFileBytes(file);
    bytes[0] = 9;
    expect(getPatchFileBytes(file)).toEqual(BYTES);
  });

  it("needs no reader for stored bytes", () => {
    expect(getPatchFileBytes({ _u8array: BYTES, fileSize: 3 } as never)).toEqual(BYTES);
  });

  it("reads a file that stores none", () => {
    const readIntoAt = vi.fn((target: Uint8Array) => target.set(BYTES));
    expect(getPatchFileBytes({ fileSize: 3, readIntoAt } as never)).toEqual(BYTES);
    expect(readIntoAt).toHaveBeenCalledWith(expect.any(Uint8Array), 0, 3, 0);
  });

  it("reads nothing from an empty file or one it cannot read", () => {
    const readIntoAt = vi.fn();
    expect(getPatchFileBytes({ fileSize: -1, readIntoAt } as never)).toHaveLength(0);
    expect(getPatchFileBytes({ readIntoAt } as never)).toHaveLength(0);
    expect(readIntoAt).not.toHaveBeenCalled();
    expect(getPatchFileBytes({ fileSize: 2 } as never)).toEqual(new Uint8Array(2));
  });
});

describe("createOutputFile", () => {
  it("takes only the bytes of the view", () => {
    expect(getPatchFileBytes(createOutputFile(Uint8Array.of(0, 1, 2, 3, 4).subarray(1, 4), "a"))).toEqual(BYTES);
  });
});

describe("readPathSourcePrefix", () => {
  it("reads a virtual file through its own storage", async () => {
    const read = vi.fn(async (_path: string, target: Uint8Array) => {
      target.set([7, 8]);
      return 2;
    });
    const source = { path: "/vfs/a", vfs: { read } };
    await expect(readPathSourcePrefix("/work/a", 4, source as never)).resolves.toEqual(Uint8Array.of(7, 8));
    expect(read).toHaveBeenCalledWith("/vfs/a", expect.any(Uint8Array), { fileOffset: 0, length: 4 });
    expect(readPrefix).not.toHaveBeenCalled();
  });

  it("reads any other path from browser storage", async () => {
    readPrefix.mockResolvedValue(BYTES);
    await expect(readPathSourcePrefix("/work/a", 3)).resolves.toBe(BYTES);
    await expect(readPathSourcePrefix("/work/a", 3, "/work/a" as never)).resolves.toBe(BYTES);
    expect(readPrefix).toHaveBeenCalledWith("/work/a", 3);
  });
});
