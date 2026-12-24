import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { crc32 } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { inputDigest } from "../../scripts/emulator-7z/build.mjs";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { EMULATOR_7Z_WORKER_SOURCE } from "../../src/wasm/generated/emulator-7z-worker.ts";

type WorkerMessage = { current?: number; data?: Uint8Array; error?: string; file?: string; t: number; total?: number };

const readFixture = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../fixtures/emulator-7z/${name}.7z`, import.meta.url))));

const runWorker = (archive: Uint8Array): WorkerMessage[] => {
  const messages: WorkerMessage[] = [];
  const context: Record<string, unknown> = {
    atob,
    close: () => undefined,
    postMessage: (message: WorkerMessage) => messages.push(message),
    TextDecoder,
    Uint8Array,
    WebAssembly,
  };
  context.self = context;
  runInNewContext(EMULATOR_7Z_WORKER_SOURCE, context);
  (context.onmessage as (event: { data: Uint8Array }) => void)({ data: archive });
  return messages;
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const filesOf = (messages: WorkerMessage[]) =>
  Object.fromEntries(messages.filter(({ t }) => t === 2).map(({ data, file }) => [file, sha256(data as Uint8Array)]));

const EXPECTED_FILES = {
  "a.txt": "6876b800861070119c317f521b55d05b03d3c7db07112da7ca988c6fe7b68a44",
  "b.bin": "967f5e163318ac72ef679c34ab5fad0ede54aeacbe5a47ed72aecc6435be569f",
  "empty.txt": sha256(new Uint8Array(0)),
};

describe("emulator 7z worker", () => {
  it("is built from the current sources", () => {
    const generated = readFileSync(
      fileURLToPath(new URL("../../src/wasm/generated/emulator-7z-worker.ts", import.meta.url)),
      "utf8",
    );
    expect(generated).toContain(`// input-sha256: ${inputDigest()}\n`);
  });

  it.each(["lzma2", "lzma", "copy", "nonsolid"])("unpacks a %s archive", (name) => {
    const messages = runWorker(readFixture(name));
    expect(filesOf(messages)).toEqual(EXPECTED_FILES);
    expect(messages.at(-1)).toEqual({ t: 1 });
  });

  it("reports progress up to the unpacked size", () => {
    const progress = runWorker(readFixture("lzma2")).filter(({ t }) => t === 4);
    expect(progress.at(-1)?.total).toBeGreaterThan(0);
    expect(progress.at(-1)?.current).toBe(progress.at(-1)?.total);
  });

  it("rejects a coder chain it cannot read", () => {
    expect(runWorker(readFixture("bcj")).at(-1)).toMatchObject({ error: expect.stringContaining("7z:"), t: 0 });
  });

  /** An archive whose plain header is `header`, with `data` as its packed bytes. */
  const buildArchive = (header: number[], data: number[] = []) => {
    const archive = new Uint8Array(32 + data.length + header.length);
    archive.set(data, 32);
    archive.set(header, 32 + data.length);
    const view = new DataView(archive.buffer);
    view.setBigUint64(12, BigInt(data.length), true);
    view.setBigUint64(20, BigInt(header.length), true);
    view.setUint32(28, crc32(new Uint8Array(header)), true);
    return archive;
  };
  const NESTED_HEADER = [23, 6, 0, 1, 9, 18, 0, 7, 11, 1, 0, 1, 1, 0, 12, 18, 0, 0];
  /** A stored folder of `size` bytes, packed as 4 bytes, with `extra` between its size and its end. */
  const storedStreams = (size: number, extra: number[] = []) => [
    4,
    6,
    0,
    1,
    9,
    4,
    0,
    7,
    11,
    1,
    0,
    1,
    1,
    0,
    12,
    size,
    ...extra,
    0,
  ];
  const twoNames = [17, 9, 0, 97, 0, 0, 0, 98, 0, 0, 0];
  const oneName = [17, 5, 0, 97, 0, 0, 0];

  it("unpacks a hand-built stored archive", () => {
    const messages = runWorker(buildArchive([1, ...storedStreams(4), 0, 5, 1, ...oneName, 0, 0], [1, 2, 3, 4]));
    expect(filesOf(messages)).toEqual({ a: sha256(new Uint8Array([1, 2, 3, 4])) });
  });

  it.each([
    [
      "an encoded header inside an encoded header",
      "expected property 1",
      buildArchive([...NESTED_HEADER], [...NESTED_HEADER]),
    ],
    ["a file count larger than the header", "bad count", buildArchive([1, 5, 0xf0, 0xff, 0xff, 0xff, 0xff])],
    [
      "a pack count larger than the header",
      "bad count",
      buildArchive([1, 4, 6, 0, 0xf0, 0xff, 0xff, 0xff, 0xff, 10, 1]),
    ],
    [
      "a stored size that differs from its packed size",
      "bad stored size",
      buildArchive([1, ...storedStreams(8), 0, 5, 1, ...oneName, 0, 0], [1, 2, 3, 4]),
    ],
    [
      "more files than data streams",
      "bad file count",
      buildArchive([1, ...storedStreams(4), 0, 5, 2, ...twoNames, 0, 0], [1, 2, 3, 4]),
    ],
    [
      "a wrong folder checksum over two files",
      "checksum mismatch",
      buildArchive(
        [1, ...storedStreams(4, [10, 1, 9, 9, 9, 9]), 8, 13, 2, 9, 2, 0, 0, 5, 2, ...twoNames, 0, 0],
        [1, 2, 3, 4],
      ),
    ],
    [
      "an unpacked size over 4 GiB",
      "too large",
      buildArchive(
        [
          1,
          4,
          6,
          0,
          1,
          9,
          4,
          0,
          7,
          11,
          1,
          0,
          1,
          0x21,
          0x21,
          1,
          0,
          12,
          0xf8,
          4,
          0,
          0,
          0,
          1,
          0,
          0,
          5,
          1,
          ...oneName,
          0,
          0,
        ],
        [1, 2, 3, 4],
      ),
    ],
    [
      "a name list shorter than the file count",
      "missing names",
      buildArchive([1, ...storedStreams(4), 8, 13, 2, 9, 2, 0, 0, 5, 2, ...oneName, 0, 0], [1, 2, 3, 4]),
    ],
  ])("rejects %s", (_name, reason, archive) => {
    expect(runWorker(archive)).toEqual([{ error: `7z: ${reason}`, t: 0 }]);
  });

  it("never delivers files from a damaged or truncated archive", () => {
    const archive = readFixture("lzma2");
    // Bytes 0-7 hold the signature and version, which the worker does not read.
    for (let offset = 8; offset < archive.length; offset += 7) {
      const damaged = archive.slice();
      damaged[offset] = (damaged[offset] ?? 0) ^ 0x55;
      const messages = runWorker(damaged);
      if (messages.at(-1)?.t === 1) expect(filesOf(messages)).toEqual(EXPECTED_FILES);
      else expect(messages.filter(({ t }) => t !== 4)).toEqual([{ error: expect.any(String), t: 0 }]);
    }
    for (let length = 0; length < archive.length; length += 13)
      expect(runWorker(archive.slice(0, length)).at(-1)?.t).toBe(0);
  });
});

describe("emulator 7z hook", () => {
  type Decompress = (
    type: string,
    data: Uint8Array,
    onStatus: (text: string, progress: boolean) => void,
    onFile?: (name: string, data: Uint8Array) => void,
  ) => Promise<unknown>;

  const install = (reply: (worker: FakeWorker) => void) => {
    const stock = vi.fn<Decompress>(async () => "stock");
    const window: Record<string, unknown> = {};
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes");
    const script = html
      .split("<script>")
      .map((part) => part.slice(0, part.indexOf("</script>")))
      .find((part) => part.includes("'EJS_COMPRESSION'"));
    class HookWorker extends FakeWorker {
      override postMessage() {
        reply(this);
      }
    }
    runInNewContext(script ?? "", {
      Blob,
      console: { warn: vi.fn() },
      URL: { createObjectURL: () => "blob:worker", revokeObjectURL: vi.fn() },
      window,
      Worker: HookWorker,
    });
    class Compression {}
    Object.assign(Compression.prototype, { decompressFile: stock });
    window.EJS_COMPRESSION = Compression;
    const Patched = window.EJS_COMPRESSION as new () => { decompressFile: Decompress };
    return { compression: new Patched(), stock };
  };

  class FakeWorker {
    onerror?: (event: { message: string; preventDefault: () => void }) => void;
    onmessage?: (event: { data: WorkerMessage }) => void;
    postMessage() {
      // Each case replies from its own override.
    }
    terminate() {
      // Nothing runs, so there is nothing to stop.
    }
  }

  const archive = new Uint8Array([1]);

  it("resolves with the unpacked files and shows progress", async () => {
    const data = new Uint8Array([7]);
    const { compression, stock } = install((worker) => {
      worker.onmessage?.({ data: { current: 1, t: 4, total: 4 } });
      worker.onmessage?.({ data: { data, file: "core.wasm", t: 2 } });
      worker.onmessage?.({ data: { t: 1 } });
    });
    const onStatus = vi.fn();
    expect(await compression.decompressFile("7z", archive, onStatus)).toEqual({ "core.wasm": data });
    expect(onStatus).toHaveBeenCalledWith(" 25%", true);
    expect(stock).not.toHaveBeenCalled();
  });

  it("hands each file to the per-file callback", async () => {
    const data = new Uint8Array([7]);
    const { compression } = install((worker) => {
      worker.onmessage?.({ data: { data, file: "core.wasm", t: 2 } });
      worker.onmessage?.({ data: { t: 1 } });
    });
    const onFile = vi.fn();
    expect(await compression.decompressFile("7z", archive, vi.fn(), onFile)).toEqual({ "core.wasm": true });
    expect(onFile).toHaveBeenCalledWith("core.wasm", data);
  });

  it.each([
    ["rejects the archive", (worker: FakeWorker) => worker.onmessage?.({ data: { error: "7z: no", t: 0 } })],
    ["crashes", (worker: FakeWorker) => worker.onerror?.({ message: "boom", preventDefault: () => undefined })],
  ])("uses the stock extractor when the worker %s", async (_name, reply) => {
    const { compression, stock } = install(reply);
    const onStatus = vi.fn();
    expect(await compression.decompressFile("7z", archive, onStatus)).toBe("stock");
    expect(stock).toHaveBeenCalledExactlyOnceWith("7z", archive, onStatus, undefined);
  });

  it("leaves other archive types to EmulatorJS", async () => {
    const { compression, stock } = install(() => undefined);
    expect(await compression.decompressFile("zip", archive, vi.fn())).toBe("stock");
    expect(stock).toHaveBeenCalledOnce();
  });
});
