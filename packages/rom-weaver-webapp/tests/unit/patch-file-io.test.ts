// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryByteSource } from "../../src/workers/shared/binary/byte-sources.ts";
import type { SyncByteSource } from "../../src/workers/shared/binary/types.ts";
import PatchFile from "../../src/workers/shared/file-io/patch-file.ts";

type RawPatchFile = PatchFile & {
  readBytesAt?: PatchFile["readBytesAt"];
  readU8At?: PatchFile["readU8At"];
};

const fromBytes = (values: number[]) => new PatchFile(Uint8Array.from(values).buffer);

/** A writable byte source that is not a MemoryByteSource, so PatchFile cannot mirror `_u8array`. */
const createExternalSource = (initial: number[], metadata?: { fileName?: string; filePath?: string }) => {
  const storage = new MemoryByteSource(Uint8Array.from(initial));
  const source: SyncByteSource & { writeBytesAt: (offset: number, bytes: Uint8Array) => void } = {
    fileName: metadata?.fileName ?? "external.bin",
    filePath: metadata?.filePath,
    fileSize: storage.fileSize,
    fileType: "application/octet-stream",
    readBytesAt: (offset, len) => storage.readBytesAt(offset, len),
    readIntoAt: (buffer, bufferOffset, len, fileOffset) => storage.readIntoAt(buffer, bufferOffset, len, fileOffset),
    slice: (offset, len, doNotClone) => storage.slice(offset, len, doNotClone),
    writeBytesAt: (offset, bytes) => {
      storage.writeBytesAt(offset, bytes);
      source.fileSize = storage.fileSize;
    },
  };
  return { source, storage };
};

/** Strips every built-in backing store so `readIntoAt` has to fall through to its override branches. */
const createBackinglessFile = (fileSize: number) => {
  const file = new PatchFile(0) as RawPatchFile;
  delete file._byteSource;
  delete file._u8array;
  file.fileSize = fileSize;
  return file;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PatchFile static environment", () => {
  it("detects the browser runtime from window.document", () => {
    expect(PatchFile.RUNTIME_ENVIROMENT).toBe("browser");
    expect(PatchFile.DEFAULT_CHUNK_SIZE).toBe(1024 * 1024);
    expect(PatchFile.DEVICE_LITTLE_ENDIAN).toBe(new Uint8Array(Uint16Array.of(256).buffer)[1] === 1);
  });

  it("detects a dedicated worker runtime when importScripts exists without a document", async () => {
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("self", { importScripts: () => undefined });
    vi.stubGlobal("importScripts", () => undefined);

    const workerModule = await import("../../src/workers/shared/file-io/patch-file.ts");

    expect(workerModule.default.RUNTIME_ENVIROMENT).toBe("webworker");
    vi.resetModules();
  });

  it("reports no runtime outside a browser and outside a worker", async () => {
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("self", undefined);

    const bareModule = await import("../../src/workers/shared/file-io/patch-file.ts");

    expect(bareModule.default.RUNTIME_ENVIROMENT).toBeNull();
    vi.resetModules();
  });

  it.each([
    ["a window without a document", { importScripts: undefined, self: {}, window: {} }],
    ["no importScripts", { importScripts: undefined, self: {}, window: undefined }],
    ["a document on self", { importScripts: () => undefined, self: { document: {} }, window: undefined }],
    ["a null self", { importScripts: () => undefined, self: null, window: undefined }],
    ["no self", { importScripts: () => undefined, self: undefined, window: undefined }],
  ])("reports no runtime with %s", async (_name, globals) => {
    vi.resetModules();
    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);

    const bareModule = await import("../../src/workers/shared/file-io/patch-file.ts");

    expect(bareModule.default.RUNTIME_ENVIROMENT).toBeNull();
    vi.resetModules();
  });

  it("reports a big-endian device", async () => {
    vi.resetModules();
    // A big-endian device reads the bytes 00 01 as 1, where a little-endian one reads 256.
    vi.stubGlobal(
      "Int16Array",
      class {
        0: number;
        constructor(buffer: ArrayBuffer) {
          this[0] = new DataView(buffer).getInt16(0, false);
        }
      },
    );

    const bigEndianModule = await import("../../src/workers/shared/file-io/patch-file.ts");

    expect(bigEndianModule.default.DEVICE_LITTLE_ENDIAN).toBe(false);
    vi.resetModules();
  });

  it("does not look for browser files outside a browser", async () => {
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    const workerModule = await import("../../src/workers/shared/file-io/patch-file.ts");
    const PatchFileOutsideBrowser = workerModule.default;

    expect(() => new PatchFileOutsideBrowser(new File([], "rom.sfc"))).toThrow("invalid PatchFile source");
    vi.resetModules();
  });
});

describe("PatchFile construction", () => {
  it("allocates a zero-filled file from a byte count and reports it loaded", () => {
    const onLoad = vi.fn();
    const file = new PatchFile(4, onLoad);

    expect(file.fileSize).toBe(4);
    expect(Array.from(file.readBytesAt(0, 4))).toEqual([0, 0, 0, 0]);
    expect(onLoad).toHaveBeenCalledWith(file);
  });

  it("accepts ArrayBuffer and typed-array sources", () => {
    expect(Array.from(fromBytes([1, 2, 3]).readBytesAt(0, 3))).toEqual([1, 2, 3]);
    expect(Array.from(new PatchFile(Uint8Array.from([4, 5])).readBytesAt(0, 2))).toEqual([4, 5]);
  });

  it("adopts a sync byte source and mirrors its metadata", () => {
    const { source } = createExternalSource([9, 8], { fileName: "rom.sfc", filePath: "/roms/rom.sfc" });
    const file = new PatchFile(source);

    expect(file.fileName).toBe("rom.sfc");
    expect(file.filePath).toBe("/roms/rom.sfc");
    expect(file.fileSize).toBe(2);
    expect(file._u8array).toBeUndefined();
  });

  it("drops the file path when the byte source has none", () => {
    const file = new PatchFile(new MemoryByteSource(Uint8Array.from([1]), { fileName: "a.bin" }));

    expect(file.filePath).toBeUndefined();
    expect(file._u8array).toBeInstanceOf(Uint8Array);
  });

  it("treats an empty file path as no path", () => {
    expect(new PatchFile(createExternalSource([1], { filePath: "" }).source).filePath).toBeUndefined();
  });

  it("copies the byte source's path when the file itself has none", () => {
    const file = new PatchFile(createExternalSource([1], { filePath: "/roms/rom.sfc" }).source);
    file.filePath = undefined;

    expect(new PatchFile(file).filePath).toBe("/roms/rom.sfc");
  });

  it("rejects a file input without a file list as an invalid source", () => {
    const input = document.createElement("input");
    input.type = "file";
    Object.defineProperty(input, "files", { value: null });

    expect(() => new PatchFile(input)).toThrow("invalid PatchFile source");
  });

  it("rejects a live browser File", () => {
    expect(
      () => new PatchFile(new File([new Uint8Array([1])], "rom.sfc", { type: "application/octet-stream" })),
    ).toThrow(/does not accept browser File sources directly/);
  });

  it("rejects a FileList by reading its first entry", () => {
    const input = document.createElement("input");
    input.type = "file";
    // Use happy-dom's array-backed FileList to supply a real instance to the type guard.
    (input.files as unknown as File[]).push(new File([new Uint8Array([1, 2])], "patch.ips"));

    expect(() => new PatchFile(input.files as FileList)).toThrow(/does not accept browser File sources directly/);
  });

  it("rejects an empty file input as an invalid source", () => {
    const input = document.createElement("input");
    input.type = "file";

    expect(() => new PatchFile(input)).toThrow("invalid PatchFile source");
  });

  it("reports a copied file and an adopted byte source as loaded", () => {
    const onLoad = vi.fn();
    const adopted = new PatchFile(createExternalSource([1]).source, onLoad);
    expect(onLoad.mock.lastCall?.[0]).toBe(adopted);
    const copy = new PatchFile(adopted, onLoad);
    expect(onLoad.mock.lastCall?.[0]).toBe(copy);
  });

  it("takes the byte source's type, or the binary type when it has none", () => {
    const { source } = createExternalSource([1]);
    expect(new PatchFile({ ...source, fileType: "application/x-rom" }).fileType).toBe("application/x-rom");
    expect(new PatchFile({ ...source, fileType: undefined }).fileType).toBe("application/octet-stream");
  });

  it("keeps the browser file that its byte source reads", () => {
    const blob = new Blob(["rom"]);
    expect(new PatchFile(Object.assign(createExternalSource([1]).source, { _file: blob }))._file).toBe(blob);
  });

  it("rejects a file input that holds a file", () => {
    const input = document.createElement("input");
    input.type = "file";
    (input.files as unknown as File[]).push(new File([new Uint8Array([1])], "patch.ips"));

    expect(() => new PatchFile(input)).toThrow(/does not accept browser File sources directly/);
  });

  it("rejects an empty FileList as an invalid source", () => {
    const input = document.createElement("input");
    input.type = "file";

    expect(() => new PatchFile(input.files as FileList)).toThrow("invalid PatchFile source");
  });

  it("does not mistake other inputs and look-alike records for a file input", () => {
    const input = document.createElement("input");
    input.type = "text";
    Object.defineProperty(input, "files", { value: [new File([], "patch.ips")] });

    expect(() => new PatchFile(input)).toThrow("invalid PatchFile source");
    for (const lookAlike of [{ type: "file" }, { tagName: "INPUT", type: "file" }])
      expect(() => new PatchFile(lookAlike as never)).toThrow("invalid PatchFile source");
  });

  it("works where the browser file classes are missing", () => {
    const file = new File([], "rom.sfc");
    vi.stubGlobal("FileList", undefined);
    vi.stubGlobal("HTMLInputElement", undefined);
    expect(() => new PatchFile(file)).toThrow(/does not accept browser File sources directly/);

    vi.stubGlobal("File", undefined);
    expect(new PatchFile(Uint8Array.from([1, 2]).buffer).fileSize).toBe(2);
  });

  it("rejects sources it cannot read", () => {
    expect(() => new PatchFile({} as never)).toThrow("invalid PatchFile source");
    expect(() => new PatchFile("/roms/rom.sfc")).toThrow("invalid PatchFile source");
  });
});

describe("PatchFile cursor", () => {
  it("saves and restores the offset with push/pop", () => {
    const file = fromBytes([1, 2, 3, 4]);
    file.seek(3);
    file.push();
    file.seek(0);
    file.pop();

    expect(file.offset).toBe(3);
  });

  it("pops to zero when the stack is empty", () => {
    const file = fromBytes([1, 2]);
    file.seek(2);
    file.pop();

    expect(file.offset).toBe(0);
  });

  it("skips forward and reports EOF at or past the end", () => {
    const file = fromBytes([1, 2, 3]);
    file.skip(2);
    expect(file.isEOF()).toBe(false);
    file.skip(1);
    expect(file.isEOF()).toBe(true);
  });
});

describe("PatchFile read scratch", () => {
  it("reuses one buffer and grows it on demand", () => {
    const file = fromBytes([1, 2, 3, 4]);
    const small = file._getReadScratch(1);

    expect(file._getReadScratch(1)).toBe(small);
    const large = file._getReadScratch(8);
    expect(large.byteLength).toBe(8);
    expect(large).not.toBe(small);
    expect(file._getReadScratch(0).byteLength).toBe(8);
  });
});

describe("PatchFile readIntoAt fallbacks", () => {
  // Keep this one first: a wrong pick here reads zeros from the stub, and a loop that runs the wrong way
  // hits the bounds check. In the tests below, both would run without end.
  it("reads each byte in the range with an overridden readU8At", () => {
    const file = createBackinglessFile(4);
    const values = [5, 6, 7, 8];
    file.readU8At = (offset) => {
      const value = values[offset];
      if (value === undefined) throw new RangeError(`read outside the file at ${offset}`);
      return value;
    };
    // The inherited readBytesAt reads through this method, so it must not be the primitive used here.
    file.readIntoAt = () => 0;
    const target = new Uint8Array(3);

    expect(PatchFile.prototype.readIntoAt.call(file, target, 0, 3, 1)).toBe(3);
    expect(Array.from(target)).toEqual([6, 7, 8]);
  });

  // Keep these two next: they fail with a plain wrong value when the wrong read primitive is picked.
  // With only one primitive overridden, a wrong pick calls itself until the stack overflows.
  it("prefers an overridden readBytesAt over readU8At", () => {
    const file = createBackinglessFile(4);
    file.readBytesAt = (_offset, len) => new Uint8Array(len).fill(7);
    file.readU8At = () => 1;
    const target = new Uint8Array(4);

    expect(file.readIntoAt(target, 0, 4, 0)).toBe(4);
    expect(Array.from(target)).toEqual([7, 7, 7, 7]);
  });

  it("uses readU8At when there is no readBytesAt", () => {
    const file = createBackinglessFile(2);
    file.readBytesAt = undefined;
    file.readU8At = (offset) => offset + 5;
    const target = new Uint8Array(2);

    expect(file.readIntoAt(target, 0, 2, 0)).toBe(2);
    expect(Array.from(target)).toEqual([5, 6]);
  });

  it("reads a range with one call to the byte source", () => {
    const { source } = createExternalSource([1, 2, 3, 4]);
    const readIntoAt = vi.spyOn(source, "readIntoAt");
    const target = new Uint8Array(3);

    expect(new PatchFile(source).readIntoAt(target, 0, 3, 1)).toBe(3);
    expect(Array.from(target)).toEqual([2, 3, 4]);
    expect(readIntoAt).toHaveBeenCalledOnce();
  });

  it("copies a range from a bare _u8array at once", () => {
    const file = fromBytes([1, 2, 3, 4]) as RawPatchFile;
    delete file._byteSource;
    const readU8At = vi.spyOn(file, "readU8At");
    const target = new Uint8Array(1);

    expect(file.readIntoAt(target, 0, 1, 2)).toBe(1);
    expect(Array.from(target)).toEqual([3]);
    expect(readU8At).not.toHaveBeenCalled();
  });

  it("needs no read primitive for an empty read", () => {
    const file = createBackinglessFile(4);
    file.readU8At = undefined;
    expect(file.readIntoAt(new Uint8Array(4), 0, 0, 0)).toBe(0);
  });

  it("reads through the byte source", () => {
    const file = fromBytes([1, 2, 3, 4]);
    const target = new Uint8Array(4);

    expect(file.readIntoAt(target, 1, 2, 1)).toBe(2);
    expect(Array.from(target)).toEqual([0, 2, 3, 0]);
  });

  it("returns zero when the clamped read length is empty", () => {
    const file = fromBytes([1, 2]);
    expect(file.readIntoAt(new Uint8Array(2), 0, 0, 0)).toBe(0);
    expect(file.readIntoAt(new Uint8Array(2), 0, 4, 2)).toBe(0);
  });

  it("reads from a bare _u8array when there is no byte source", () => {
    const file = fromBytes([1, 2, 3, 4]) as RawPatchFile;
    file._u8array = Uint8Array.from([9, 8, 7, 6]);
    delete file._byteSource;
    const target = new Uint8Array(2);

    expect(file.readIntoAt(target, 0, 2, 1)).toBe(2);
    expect(Array.from(target)).toEqual([8, 7]);
  });

  it("delegates to an overridden readBytesAt and clamps to the bytes it returns", () => {
    const file = createBackinglessFile(4);
    file.readBytesAt = (offset, len) => Uint8Array.from([offset, len]);
    const target = new Uint8Array(4);

    expect(file.readIntoAt(target, 1, 4, 0)).toBe(2);
    expect(Array.from(target)).toEqual([0, 0, 3, 0]);
  });

  it("treats an empty readBytesAt result as a zero-byte read", () => {
    const file = createBackinglessFile(4);
    file.readBytesAt = () => undefined as unknown as Uint8Array;

    expect(file.readIntoAt(new Uint8Array(4), 0, 4, 0)).toBe(0);
  });

  it("falls back to a byte-at-a-time readU8At", () => {
    const file = createBackinglessFile(4);
    file.readU8At = (offset) => offset * 2;
    const target = new Uint8Array(4);

    expect(file.readIntoAt(target, 0, 3, 1)).toBe(3);
    expect(Array.from(target)).toEqual([2, 4, 6, 0]);
  });

  it("throws when no read primitive is available", () => {
    const file = createBackinglessFile(4);
    file.readU8At = undefined;

    expect(() => file.readIntoAt(new Uint8Array(4), 0, 4, 0)).toThrow(
      "readIntoAt is not implemented for this PatchFile",
    );
  });
});

describe("PatchFile materialize and slice", () => {
  it("copies the range and its metadata into a standalone file", () => {
    const file = fromBytes([1, 2, 3, 4]);
    file.fileName = "rom.sfc";
    file.fileType = "application/x-rom";
    file.filePath = "/roms/rom.sfc";
    file.littleEndian = true;

    const materialized = file.materialize(1, 2);

    expect(Array.from(materialized.readBytesAt(0, 2))).toEqual([2, 3]);
    expect(materialized.fileName).toBe("rom.sfc");
    expect(materialized.fileType).toBe("application/x-rom");
    expect(materialized.filePath).toBe("/roms/rom.sfc");
    expect(materialized.littleEndian).toBe(true);
  });

  it("materializes an empty range without copying bytes", () => {
    const materialized = fromBytes([1, 2]).materialize(2, 0);

    expect(materialized.fileSize).toBe(0);
  });

  it("returns itself for a whole-file slice that opts out of cloning", () => {
    const file = fromBytes([1, 2, 3]);

    expect(file.slice(0, 3, true)).toBe(file);
  });

  it("returns a byte-source view for a partial slice that opts out of cloning", () => {
    const file = fromBytes([1, 2, 3, 4]);
    file.fileName = "rom.sfc";
    file.littleEndian = true;

    const view = file.slice(1, 2, true);

    expect(view).not.toBe(file);
    expect(view.fileSize).toBe(2);
    expect(view.fileName).toBe("rom.sfc");
    expect(view.littleEndian).toBe(true);
    expect(Array.from(view.readBytesAt(0, 2))).toEqual([2, 3]);
  });

  it("shares bytes with its view, but not with a clone", () => {
    const file = fromBytes([1, 2, 3, 4]);
    const view = file.slice(1, 2, true);
    const clone = file.slice(0, 4);
    expect(clone).not.toBe(file);
    file.writeU8At(1, 9);

    expect(Array.from(view.readBytesAt(0, 2))).toEqual([9, 3]);
    expect(Array.from(clone.readBytesAt(0, 4))).toEqual([1, 2, 3, 4]);
  });

  it("asks the byte source for a view, not a clone", () => {
    const { source } = createExternalSource([1, 2, 3, 4]);
    const slice = vi.spyOn(source, "slice");
    new PatchFile(source).slice(1, 2, true);

    expect(slice).toHaveBeenCalledExactlyOnceWith(1, 2, true);
  });

  it("returns a shorter view for a slice that starts at zero", () => {
    const view = fromBytes([1, 2, 3, 4]).slice(0, 2, true);

    expect(view.fileSize).toBe(2);
    expect(Array.from(view.readBytesAt(0, 2))).toEqual([1, 2]);
  });

  it("rejects a slice that starts at the end of the file", () => {
    expect(() => fromBytes([1, 2]).slice(2, 0)).toThrow("out of bounds slicing");
  });

  it("clones by default", () => {
    const file = fromBytes([1, 2, 3, 4]);
    const clone = file.slice(1, 2);

    expect(Array.from(clone.readBytesAt(0, 2))).toEqual([2, 3]);
    file.writeU8At(1, 0x7f);
    expect(Array.from(clone.readBytesAt(0, 2))).toEqual([2, 3]);
  });

  it("rejects an out-of-bounds slice", () => {
    expect(() => fromBytes([1, 2]).slice(5, 1)).toThrow("out of bounds slicing");
  });
});

describe("PatchFile byte access", () => {
  it("reads single bytes from each backing store", () => {
    expect(fromBytes([7, 8]).readU8At(1)).toBe(8);

    const arrayBacked = fromBytes([7, 8]) as RawPatchFile;
    arrayBacked._u8array = Uint8Array.from([5, 6]);
    delete arrayBacked._byteSource;
    expect(arrayBacked.readU8At(0)).toBe(5);
    expect(arrayBacked.readU8At(9)).toBe(0);

    const overridden = createBackinglessFile(2);
    overridden.readBytesAt = (offset) => Uint8Array.from([offset + 100]);
    expect(overridden.readU8At(1)).toBe(101);
  });

  it("reads a single byte straight from its storage", () => {
    const sourceBacked = new PatchFile(createExternalSource([7, 8]).source);
    const arrayBacked = fromBytes([5, 6]) as RawPatchFile;
    delete arrayBacked._byteSource;

    for (const [file, expected] of [
      [sourceBacked, 8],
      [arrayBacked, 6],
    ] as const) {
      const readIntoAt = vi.spyOn(file, "readIntoAt");
      expect(file.readU8At(1)).toBe(expected);
      expect(readIntoAt).not.toHaveBeenCalled();
    }
  });

  it("reads zero when the byte source has nothing at the offset", () => {
    expect(fromBytes([7, 8]).readU8At(5)).toBe(0);
  });

  it("reads ranges from each backing store", () => {
    expect(Array.from(fromBytes([1, 2, 3]).readBytesAt(1, 2))).toEqual([2, 3]);

    const arrayBacked = fromBytes([1, 2, 3]) as RawPatchFile;
    arrayBacked._u8array = Uint8Array.from([4, 5, 6]);
    delete arrayBacked._byteSource;
    expect(Array.from(arrayBacked.readBytesAt(1, 2))).toEqual([5, 6]);

    const fallback = createBackinglessFile(3);
    fallback.readU8At = (offset) => offset + 1;
    expect(Array.from(fallback.readBytesAt(0, 3))).toEqual([1, 2, 3]);
    expect(Array.from(fallback.readBytesAt(3, 0))).toEqual([]);
  });
});

describe("PatchFile reads without a copy", () => {
  it("hands over the byte source's own view", () => {
    const { source, storage } = createExternalSource([1, 2, 3]);
    expect(new PatchFile(source).readBytesAt(1, 2).buffer).toBe(storage._u8array.buffer);
  });

  it("hands over a view of a bare _u8array", () => {
    const file = fromBytes([1, 2, 3]) as RawPatchFile;
    delete file._byteSource;
    expect(file.readBytesAt(1, 2).buffer).toBe(file._u8array?.buffer);
  });
});

describe("PatchFile writes", () => {
  it("grows the file when a single byte is written at the end", () => {
    const file = fromBytes([1, 2]);
    file.writeU8At(2, 3);

    expect(file.fileSize).toBe(3);
    expect(Array.from(file.readBytesAt(0, 3))).toEqual([1, 2, 3]);
  });

  it("writes a byte through a writable byte source and refreshes the mirrored storage", () => {
    const file = fromBytes([1, 2, 3]);
    file.writeU8At(1, 0x1ff);

    expect(Array.from(file.readBytesAt(0, 3))).toEqual([1, 0xff, 3]);
    expect(file._u8array?.[1]).toBe(0xff);
  });

  it("grows the file when a write runs past the end", () => {
    const file = fromBytes([1]);
    file.writeBytesAt(1, Uint8Array.from([2, 3]));

    expect(file.fileSize).toBe(3);
    expect(Array.from(file.readBytesAt(0, 3))).toEqual([1, 2, 3]);
  });

  it("does not mirror storage for a byte source that is not memory backed", () => {
    const { source, storage } = createExternalSource([1, 2]);
    const file = new PatchFile(source);

    file.writeBytesAt(0, Uint8Array.from([9]));

    expect(file._u8array).toBeUndefined();
    expect(file.fileSize).toBe(2);
    expect(Array.from(storage.readBytesAt(0, 2))).toEqual([9, 2]);
  });

  it("does not mistake a byte source's own array for its memory", () => {
    const { source } = createExternalSource([1, 2]);
    const file = new PatchFile(Object.assign(source, { _u8array: Uint8Array.of(0) }));
    expect(file._u8array).toBeUndefined();

    file.writeU8At(0, 9);
    expect(file._u8array).toBeUndefined();
  });

  it("writes into a bare _u8array when there is no byte source", () => {
    const file = fromBytes([1, 2, 3]) as RawPatchFile;
    const storage = Uint8Array.from([1, 2, 3]);
    file._u8array = storage;
    delete file._byteSource;

    file.writeU8At(0, 9);
    file.writeBytesAt(1, [8, 7]);

    expect(Array.from(storage)).toEqual([9, 8, 7]);
  });

  it("refuses to write when there is no writable storage", () => {
    const file = createBackinglessFile(2);

    expect(() => file.writeU8At(0, 1)).toThrow("PatchFile is not writable");
    expect(() => file.writeBytesAt(0, [1])).toThrow("PatchFile is not writable");
  });
});

describe("PatchFile name helpers", () => {
  it("splits the extension off the file name", () => {
    const file = fromBytes([1]);
    file.fileName = "Super Game.SFC";

    expect(file.getExtension()).toBe("sfc");
    expect(file.getName()).toBe("Super Game");
    expect(file.setExtension("smc")).toBe("Super Game.smc");
    expect(file.setName("Другая")).toBe("Другая.smc");
  });

  it("handles a name with no extension", () => {
    const file = fromBytes([1]);
    file.fileName = "rom";

    expect(file.getExtension()).toBe("");
    expect(file.getName()).toBe("rom");
  });
});

describe("PatchFile sequential reads", () => {
  it("reads unsigned integers big-endian by default", () => {
    const file = fromBytes([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);

    expect(file.readU8()).toBe(0x01);
    expect(file.readU16()).toBe(0x0203);
    expect(file.readU24()).toBe(0x040506);
    expect(file.offset).toBe(6);
  });

  it("reads unsigned integers little-endian when the flag is set", () => {
    const file = fromBytes([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
    file.littleEndian = true;

    expect(file.readU16()).toBe(0x0201);
    expect(file.readU24()).toBe(0x050403);
  });

  it("reads 32-bit values in both byte orders", () => {
    const bigEndian = fromBytes([0x80, 0x00, 0x00, 0x01]);
    expect(bigEndian.readU32()).toBe(0x80000001);

    const littleEndian = fromBytes([0x01, 0x00, 0x00, 0x80]);
    littleEndian.littleEndian = true;
    expect(littleEndian.readU32()).toBe(0x80000001);
    expect(littleEndian.offset).toBe(4);
  });

  it("reads 64-bit values in both byte orders", () => {
    const bigEndian = fromBytes([0, 0, 0, 0, 0, 0, 0, 0x2a]);
    expect(bigEndian.readU64()).toBe(42);

    const littleEndian = fromBytes([0x2a, 0, 0, 0, 0, 0, 0, 0]);
    littleEndian.littleEndian = true;
    expect(littleEndian.readU64()).toBe(42);
    expect(littleEndian.offset).toBe(8);
  });

  it("puts every byte of a wide value in its place", () => {
    const bytes = [0x81, 0x02, 0x03, 0x04];
    expect(fromBytes(bytes).readU32()).toBe(0x81020304);
    const littleEndian32 = fromBytes(bytes);
    littleEndian32.littleEndian = true;
    expect(littleEndian32.readU32()).toBe(0x04030281);

    const wide = [0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77];
    expect(fromBytes(wide).readU64()).toBe(0x11223344556677);
    const littleEndian64 = fromBytes([...wide].reverse());
    littleEndian64.littleEndian = true;
    expect(littleEndian64.readU64()).toBe(0x11223344556677);
  });

  it("reads eight bytes from a longer scratch buffer and leaves it as it was", () => {
    const file = fromBytes([0x2a, 0, 0, 0, 0, 0, 0, 0]);
    file.littleEndian = true;
    const scratch = file._getReadScratch(16).fill(0xff);

    expect(file.readU64()).toBe(42);
    expect(Array.from(scratch.subarray(0, 9))).toEqual([0x2a, 0, 0, 0, 0, 0, 0, 0, 0xff]);
  });

  it("reads a string and stops at the first NUL", () => {
    const file = fromBytes([0x50, 0x41, 0x54, 0x00, 0x43, 0x48]);

    expect(file.readString(6)).toBe("PAT");
    expect(file.offset).toBe(6);
  });
});

describe("PatchFile sequential writes", () => {
  it("writes unsigned integers big-endian by default", () => {
    const file = new PatchFile(10);

    file.writeU8(0x1ff);
    file.writeU16(0x0203);
    file.writeU24(0x040506);
    file.writeU32(0x0708090a);

    expect(file.offset).toBe(10);
    expect(Array.from(file.readBytesAt(0, 10))).toEqual([0xff, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a]);
  });

  it("writes only the low byte of a value that is too large", () => {
    const file = new PatchFile(1);
    file.writeU8(0x112);
    expect(file.readU8At(0)).toBe(0x12);
  });

  it("writes unsigned integers little-endian when the flag is set", () => {
    const file = new PatchFile(9);
    file.littleEndian = true;

    file.writeU16(0x0102);
    file.writeU24(0x030405);
    file.writeU32(0x06070809);

    expect(Array.from(file.readBytesAt(0, 9))).toEqual([0x02, 0x01, 0x05, 0x04, 0x03, 0x09, 0x08, 0x07, 0x06]);
  });

  it("writes raw byte arrays at the cursor", () => {
    const file = new PatchFile(4);
    file.seek(1);
    file.writeBytes([1, 2, 3]);

    expect(file.offset).toBe(4);
    expect(Array.from(file.readBytesAt(0, 4))).toEqual([0, 1, 2, 3]);
  });

  it("pads a short string and truncates a long one", () => {
    const padded = new PatchFile(4);
    padded.writeString("AB", 4);
    expect(Array.from(padded.readBytesAt(0, 4))).toEqual([0x41, 0x42, 0, 0]);

    const truncated = new PatchFile(2);
    truncated.writeString("ABCD", 2);
    expect(Array.from(truncated.readBytesAt(0, 2))).toEqual([0x41, 0x42]);
    expect(truncated.offset).toBe(2);
  });

  it("uses the string length when no length is given", () => {
    const file = new PatchFile(3);
    file.writeString("ABC");

    expect(file.offset).toBe(3);
    expect(Array.from(file.readBytesAt(0, 3))).toEqual([0x41, 0x42, 0x43]);
  });
});
