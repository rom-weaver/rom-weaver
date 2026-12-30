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
  type Download = (path: string, ...rest: unknown[]) => Promise<unknown>;
  type WorkerMessage7z = { data: WorkerMessage };

  class FakeWorker {
    static created: FakeWorker[] = [];
    onerror?: (event: { message: string; preventDefault: () => void }) => void;
    onmessage?: (event: WorkerMessage7z) => void;
    posted: unknown[] = [];
    terminated = false;
    constructor(readonly url: string) {
      FakeWorker.created.push(this);
    }
    postMessage(data: unknown) {
      this.posted.push(data);
    }
    terminate() {
      this.terminated = true;
    }
  }

  const stockBytes = new TextEncoder().encode("stock extractor");

  /** Run the hook with a fake player, then start a worker the way EmulatorJS's extractor does. */
  const install = () => {
    FakeWorker.created = [];
    const blobs: unknown[] = [];
    const window: Record<string, unknown> = { Worker: FakeWorker };
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game", "nes");
    const script = html
      .split("<script>")
      .map((part) => part.slice(0, part.indexOf("</script>")))
      .find((part) => part.includes("'compression/extract7z.js'"));
    runInNewContext(script ?? "", {
      Blob: class {
        constructor(readonly parts: unknown[]) {
          blobs.push(this);
        }
      },
      console: { error: vi.fn(), warn: vi.fn() },
      Promise,
      URL: { createObjectURL: (blob: unknown) => `blob:${blobs.indexOf(blob)}` },
      window,
    });
    const stock = vi.fn<Download>(async () => ({ data: { files: [{ bytes: stockBytes }] } }));
    const startGameError = vi.fn();
    window.EJS_emulator = { downloadFile: stock, startGameError };
    const player = window.EJS_emulator as { downloadFile: Download };
    const start = async (path = "compression/extract7z.js") => {
      const response = (await player.downloadFile(path, "Support")) as { data: { files: [{ bytes: unknown }] } };
      const Worker = window.Worker as new (url: string) => FakeWorker;
      const worker = new Worker(`worker:${path}`);
      const received: WorkerMessage[] = [];
      worker.onmessage = ({ data }) => received.push(data);
      worker.postMessage(archive);
      return { received, response, worker };
    };
    return { blobs, start, startGameError, stock };
  };

  const archive = new Uint8Array([1]);
  const reply = (worker: FakeWorker, data: WorkerMessage) => worker.onmessage?.({ data });

  it("hands the decoder to EmulatorJS and passes its messages through", async () => {
    const { start, stock } = install();
    const { received, response } = await start();
    const [fast] = FakeWorker.created;
    expect(stock).not.toHaveBeenCalled();
    expect(response.data.files[0].bytes).toMatchObject({ parts: [EMULATOR_7Z_WORKER_SOURCE] });
    expect(fast?.posted).toEqual([archive]);
    const data = new Uint8Array([7]);
    if (fast) {
      reply(fast, { current: 1, t: 4, total: 4 });
      reply(fast, { data, file: "core.wasm", t: 2 });
      reply(fast, { t: 1 });
    }
    expect(received).toEqual([{ current: 1, t: 4, total: 4 }, { data, file: "core.wasm", t: 2 }, { t: 1 }]);
  });

  it.each([
    ["rejects the archive", (worker: FakeWorker) => reply(worker, { error: "7z: no", t: 0 })],
    ["crashes", (worker: FakeWorker) => worker.onerror?.({ message: "boom", preventDefault: () => undefined })],
  ])("hands the archive to the stock extractor when the decoder %s", async (_name, fail) => {
    const { start, stock } = install();
    const { received } = await start();
    const [fast] = FakeWorker.created;
    if (fast) fail(fast);
    await vi.waitFor(() => expect(FakeWorker.created).toHaveLength(2));
    const stockWorker = FakeWorker.created[1];
    expect(fast?.terminated).toBe(true);
    expect(stock).toHaveBeenCalledExactlyOnceWith("compression/extract7z.js", "Support");
    expect(stockWorker?.posted).toEqual([archive]);
    if (stockWorker) reply(stockWorker, { t: 1 });
    expect(received).toEqual([{ t: 1 }]);
  });

  it.each([
    ["is not there", async () => -1],
    ["cannot be read", async () => Promise.reject(new Error("offline"))],
  ])("ends the load with the start error when the stock extractor %s", async (_name, download) => {
    const { start, startGameError, stock } = install();
    await start();
    stock.mockImplementation(download as unknown as Download);
    const [fast] = FakeWorker.created;
    if (fast) reply(fast, { error: "7z: no", t: 0 });
    await vi.waitFor(() => expect(startGameError).toHaveBeenCalledExactlyOnceWith("Network Error"));
    expect(FakeWorker.created).toHaveLength(1);
  });

  it("leaves other downloads and workers to EmulatorJS", async () => {
    const { start, stock } = install();
    const { response, worker } = await start("compression/extractzip.js");
    expect(stock).toHaveBeenCalledExactlyOnceWith("compression/extractzip.js", "Support");
    expect(response.data.files[0].bytes).toBe(stockBytes);
    expect(worker).toBeInstanceOf(FakeWorker);
  });
});

describe("unpacking a disc bundle", () => {
  const gameUrl = "blob:app/id#/Game.zip";

  /** Run the hook with a fake player whose game download answers with one packed file. */
  const download = async (url: string, keepPacked: boolean) => {
    const script = createEmulatorDocument("/emulatorjs/data/", "blob:app/id", "Game.zip", "psx")
      .split("<script>")
      .map((part) => part.slice(0, part.indexOf("</script>")))
      .find((part) => part.includes("this.compression.decompress"));
    const window: Record<string, unknown> = { EJS_gameUrl: gameUrl };
    runInNewContext(script ?? "", { window });
    const packed = new Uint8Array([1]);
    const player = {
      compression: {
        decompress: async (_bytes: unknown, _progress: unknown, file: (name: string, bytes: unknown) => void) => {
          file("game.m3u", packed);
          file("game.cue", packed);
        },
      },
      downloadFile: async (..._args: unknown[]) => ({ data: { files: [{ filename: "Game.zip", bytes: packed }] } }),
      selectRomFile: (_names: string[], core: string) => core,
    };
    window.EJS_emulator = player;
    const response = await player.downloadFile(url, "ROM", null, true, {}, false, false, keepPacked);
    return { core: player.selectRomFile([], "pcsx_rearmed"), names: response.data.files.map((file) => file.filename) };
  };

  it("unpacks the game and has the playlist picked as for PlayStation", async () => {
    await expect(download(gameUrl, false)).resolves.toEqual({ core: "psx", names: ["game.m3u", "game.cue"] });
  });

  it.each([
    ["a core that takes its game packed", gameUrl, true],
    ["another download", "blob:app/bios#/bios.zip", false],
  ])("leaves %s as it came", async (_name, url, keepPacked) => {
    await expect(download(url, keepPacked)).resolves.toMatchObject({ names: ["Game.zip"] });
  });
});
