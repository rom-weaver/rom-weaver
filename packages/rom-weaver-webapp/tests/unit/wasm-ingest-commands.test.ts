import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invokeRomWeaverIdentifyHashWorker,
  invokeRomWeaverIdentifyNameWorker,
  invokeRomWeaverIdentifyTitlesWorker,
  invokeRomWeaverIngestWorker,
  runRomWeaverIngestSidecarsWorker,
} from "../../src/lib/runtime/wasm-ingest-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/rom-weaver/rom-weaver-runner.ts", () => ({ runRomWeaverJson: runJson }));

type Progress = { label?: string; percent?: number | null };
type Shared = { knownInputPaths?: string[]; logLevel?: string; signal?: AbortSignal };
type Run = (
  shared: Shared,
  onProgress?: (progress: Progress) => void,
  onLog?: (log: unknown) => void,
) => Promise<unknown>;

const succeeded = (details: unknown) => ({
  events: [{ details, elapsed_ms: 1500, status: "succeeded" }],
  exitCode: 0,
  ok: true,
  stderr: "",
});
const failed = (outcome: object, event: object = {}) => ({
  events: [{ details: {}, label: "", status: "failed", ...event }],
  exitCode: 1,
  ok: false,
  stderr: "",
  ...outcome,
});
const sentArgs = () => runJson.mock.calls.at(-1)?.[0].args;
const sentOptions = () => runJson.mock.calls.at(-1)?.[1];

const INGEST = { ingest: { assets: [], is_rom: true, kind: "rom", patches: [], source_file_name: "game.sfc" } };
const IDENTIFY = { identify: { checksums: {}, input: "abc", matches: [], status: "unknown" } };
const TITLES = { identifyTitles: { matches: [{ name: "Game", score: 1, slugs: ["snes"] }] } };

const commands: { details: unknown; fallback: string; malformed: string; name: string; operation: string; run: Run }[] =
  [
    {
      details: INGEST,
      fallback: "Ingest failed",
      malformed: "Ingest result was missing or malformed",
      name: "ingest",
      operation: "ingest `game.sfc`",
      run: (shared, onProgress, onLog) =>
        invokeRomWeaverIngestWorker({ ...shared, outDirPath: "/out", sourcePath: "/in/game.sfc" }, onProgress, onLog),
    },
    {
      details: IDENTIFY,
      fallback: "Identify failed",
      malformed: "Identify result was missing or malformed",
      name: "identify by hash",
      operation: "identify `abc def`",
      run: (shared, onProgress, onLog) =>
        invokeRomWeaverIdentifyHashWorker({ ...shared, hash: ["ABC", "DEF"] }, onProgress, onLog),
    },
    {
      details: IDENTIFY,
      fallback: "Identify failed",
      malformed: "Identify result was missing or malformed",
      name: "identify by name",
      operation: "identify `Game`",
      run: (shared, onProgress, onLog) =>
        invokeRomWeaverIdentifyNameWorker(
          { ...shared, databasePaths: ["/snes.pack"], name: " Game " },
          onProgress,
          onLog,
        ),
    },
    {
      details: TITLES,
      fallback: "Identify failed",
      malformed: "Identify title search result was missing or malformed",
      name: "title search",
      operation: "identify `Game`",
      run: (shared, onProgress, onLog) =>
        invokeRomWeaverIdentifyTitlesWorker(
          { ...shared, name: " Game ", titleIndexPath: "/titles" },
          onProgress,
          onLog,
        ),
    },
  ];

beforeEach(() => {
  runJson.mockReset();
});

describe.each(commands)("$name", ({ details, fallback, malformed, operation, run }) => {
  it("hands the run options to the engine and relays progress, logs and timing", async () => {
    runJson.mockImplementation(async (_command, options) => {
      options.onEvent({ details: {}, label: "Reading", percent: 40, status: "running" });
      options.onTraceNonJsonLine("[perf] took 3 ms");
      return succeeded(details);
    });
    const onProgress = vi.fn();
    const onLog = vi.fn();
    const { signal } = new AbortController();

    await expect(
      run({ knownInputPaths: ["/in/game.sfc"], logLevel: "debug", signal }, onProgress, onLog),
    ).resolves.toMatchObject({ timing: { elapsedMs: 1500, elapsedSeconds: 1.5 } });

    expect(sentOptions()).toMatchObject({ knownInputPaths: ["/in/game.sfc"], log_level: "debug" });
    expect(sentOptions().signal).toBe(signal);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ label: "Reading", percent: 40 }));
    expect(onLog).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ level: "info", message: "[perf] took 3 ms" }),
    );
  });

  it.each([
    { exitCode: 1, ok: false },
    { exitCode: 3, ok: true },
    { exitCode: 0, ok: false },
  ])("fails on %o even when the result reads well", async (outcome) => {
    runJson.mockResolvedValue({ ...succeeded(details), ...outcome });
    await expect(run({})).rejects.toThrow();
  });

  it("reports the engine's own failure message, or says which step failed", async () => {
    runJson.mockResolvedValueOnce(failed({}, { label: "the pack is damaged" }));
    await expect(run({})).rejects.toThrow("the pack is damaged");
    runJson.mockResolvedValueOnce(failed({}));
    await expect(run({})).rejects.toThrow(fallback);
  });

  it("names the operation when storage runs out", async () => {
    runJson.mockResolvedValue(failed({}, { error_code: "io.storage_full", label: "no space left" }));
    await expect(run({})).rejects.toMatchObject({ details: { operationLabel: operation } });
  });

  it("rejects a successful run that carried no result", async () => {
    runJson.mockResolvedValueOnce(succeeded({}));
    await expect(run({})).rejects.toThrow(malformed);
    runJson.mockResolvedValueOnce({ ...succeeded({}), events: [] });
    await expect(run({})).rejects.toThrow(malformed);
  });
});

describe("runRomWeaverIngestSidecarsWorker", () => {
  const run = (shared: Shared = {}) =>
    runRomWeaverIngestSidecarsWorker({ ...shared, patchNames: ["game.ips"], romName: "game.sfc" });

  it.each([[{}], [{ sidecar_matches: "game.ips" }], [undefined]])("finds no matches in %o", async (details) => {
    runJson.mockResolvedValue(succeeded(details));
    await expect(run()).resolves.toEqual([]);
  });

  it("finds no matches when the run reported no event", async () => {
    runJson.mockResolvedValue({ ...succeeded({}), events: [] });
    await expect(run()).resolves.toEqual([]);
  });

  it("passes the signal and log level, and reports a failure", async () => {
    const { signal } = new AbortController();
    runJson.mockResolvedValue(failed({}));
    await expect(run({ logLevel: "debug", signal })).rejects.toThrow("Sidecar match failed");
    expect(sentOptions().signal).toBe(signal);
    expect(sentOptions().log_level).toBe("debug");
  });
});

describe("ingest arguments", () => {
  it("sends only the paths when nothing else was asked for", async () => {
    runJson.mockResolvedValue(succeeded(INGEST));
    await invokeRomWeaverIngestWorker({ outDirPath: "/out", preserveNestedFormats: [], sourcePath: "/game.sfc" });
    expect(sentArgs()).toStrictEqual({ input: "/game.sfc", output: "/out" });
    expect(sentOptions()).not.toHaveProperty("interactiveSelectionEnabled");
  });

  it("sends the original file name and asks for a fresh mount", async () => {
    runJson.mockResolvedValue(succeeded(INGEST));
    await invokeRomWeaverIngestWorker({
      inputName: "game [crc32:1234].ips",
      invalidateMountCacheBeforeRun: true,
      outDirPath: "/out",
      sourcePath: "/game.ips",
    });
    expect(sentArgs()).toMatchObject({ input_name: "game [crc32:1234].ips" });
    expect(sentOptions()).toMatchObject({ invalidateMountCacheBeforeRun: true });
  });

  it("requires an output directory", async () => {
    await expect(invokeRomWeaverIngestWorker({ outDirPath: " ", sourcePath: "/game.sfc" })).rejects.toThrow(
      "Ingest output directory is required",
    );
    expect(runJson).not.toHaveBeenCalled();
  });
});

describe("hack link data", () => {
  it.each([
    [
      "ingest",
      INGEST,
      (hackLinksPath: string) =>
        invokeRomWeaverIngestWorker({ hackLinksPath, outDirPath: "/out", sourcePath: "/game.sfc" }),
    ],
    [
      "identify by hash",
      IDENTIFY,
      (hackLinksPath: string) => invokeRomWeaverIdentifyHashWorker({ hackLinksPath, hash: "abc" }),
    ],
    [
      "identify by name",
      IDENTIFY,
      (hackLinksPath: string) =>
        invokeRomWeaverIdentifyNameWorker({ databasePaths: ["/snes.pack"], hackLinksPath, name: "Game" }),
    ],
  ])("reaches the %s command", async (_name, details, run) => {
    runJson.mockResolvedValue(succeeded(details));
    await run("/links.json");
    expect(sentArgs()).toMatchObject({ hack_links: "/links.json" });
  });
});

describe("identify by hash arguments", () => {
  it.each([
    [undefined, {}],
    [Number.NaN, {}],
    ["512" as unknown as number, {}],
    [0, { size: 0n }],
    [512.9, { size: 512n }],
  ])("sends the size %o as %o", async (size, expected) => {
    runJson.mockResolvedValue(succeeded(IDENTIFY));
    await invokeRomWeaverIdentifyHashWorker({ hash: " ABC ", size });
    expect(sentArgs()).toStrictEqual({ hash: ["abc"], ...expected });
  });

  it("sends the packs, and requires a hash", async () => {
    runJson.mockResolvedValue(succeeded(IDENTIFY));
    await invokeRomWeaverIdentifyHashWorker({ databasePaths: [" /snes.pack ", ""], hash: ["abc"] });
    expect(sentArgs()).toEqual({ database: ["/snes.pack"], hash: ["abc"] });
    await expect(invokeRomWeaverIdentifyHashWorker({ hash: " " })).rejects.toThrow("Identify hash is required");
  });
});

describe("identify by name arguments", () => {
  const run = (input: object = {}) =>
    invokeRomWeaverIdentifyNameWorker({ databasePaths: [" /snes.pack "], name: " Game ", ...input });

  it.each([
    [undefined, {}],
    [Number.POSITIVE_INFINITY, {}],
    ["5", {}],
    [0, {}],
    [-1, {}],
    [5.9, { limit: 5 }],
  ])("sends the limit %o as %o", async (limit, expected) => {
    runJson.mockResolvedValue(succeeded(IDENTIFY));
    await expect(run({ limit })).resolves.toMatchObject({ input: "abc", status: "unknown" });
    expect(runJson.mock.calls[0]?.[0]).toStrictEqual({
      args: { database: ["/snes.pack"], name: "Game", ...expected },
      type: "identify",
    });
  });

  it("requires a name and a pack before it starts the engine", async () => {
    await expect(run({ name: "  " })).rejects.toThrow("Identify name is required");
    await expect(run({ databasePaths: [""] })).rejects.toThrow("Identify by name needs a database pack");
    expect(runJson).not.toHaveBeenCalled();
  });
});

describe("title search arguments", () => {
  const run = (input: object = {}) =>
    invokeRomWeaverIdentifyTitlesWorker({ name: " Game ", titleIndexPath: " /titles ", ...input });

  it.each([
    [undefined, {}],
    [Number.NaN, {}],
    ["5", {}],
    [-1, {}],
    [0, { limit: 0 }],
    [5.9, { limit: 5 }],
    [2 ** 40, { limit: 0xffff_ffff }],
    [Number.POSITIVE_INFINITY, { limit: 0xffff_ffff }],
  ])("sends the limit %o as %o", async (limit, expected) => {
    runJson.mockResolvedValue(succeeded(TITLES));
    await expect(run({ limit })).resolves.toMatchObject({ matches: [{ name: "Game", slugs: ["snes"] }] });
    expect(sentArgs()).toStrictEqual({ name: "Game", title_index: "/titles", ...expected });
  });

  it("requires a name and an index before it starts the engine", async () => {
    await expect(run({ name: " " })).rejects.toThrow("Identify name is required");
    await expect(run({ titleIndexPath: " " })).rejects.toThrow("Identify title index path is required");
    expect(runJson).not.toHaveBeenCalled();
  });
});
