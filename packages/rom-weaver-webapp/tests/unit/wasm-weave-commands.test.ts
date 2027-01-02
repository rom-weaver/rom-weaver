import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invokeRomWeaverWeaveCreateWorker,
  invokeRomWeaverWeaveParseWorker,
} from "../../src/lib/runtime/wasm-weave-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/rom-weaver/rom-weaver-runner.ts", () => ({ runRomWeaverJson: runJson }));

const WEAVE = { patches: [], version: 1 };
const succeeded = (details?: unknown) => ({
  events: [{ details, status: "succeeded" }],
  exitCode: 0,
  ok: true,
  stderr: "",
});
const failedSilently = { events: [], exitCode: 1, ok: false, stderr: "" };

const hooks = () => ({
  knownInputPaths: ["/in.bin"],
  logLevel: "trace",
  signal: new AbortController().signal,
});

const sentCommand = () => runJson.mock.calls.at(-1)?.[0].args;
const sentOptions = () => runJson.mock.calls.at(-1)?.[1];

beforeEach(() => runJson.mockReset());

describe("weave parse", () => {
  const parsed = succeeded({ weave: { patch_sources: [], source_kind: "json", weave: WEAVE } });

  it.each([undefined, "", "  "])("needs a source path, not %j", async (sourcePath) => {
    await expect(invokeRomWeaverWeaveParseWorker({ sourcePath: sourcePath as string })).rejects.toThrow(
      "Weave parse source path is required",
    );
    expect(runJson).not.toHaveBeenCalled();
  });

  it("leaves extraction out when the caller names no directory", async () => {
    runJson.mockResolvedValue(parsed);
    await invokeRomWeaverWeaveParseWorker({ sourcePath: "/weave.json" });
    expect(sentCommand()).toStrictEqual({ args: { input: "/weave.json" }, type: "parse" });
  });

  it("passes the run options on and traces the command", async () => {
    runJson.mockResolvedValue(parsed);
    const options = hooks();
    const onLog = vi.fn();
    const onProgress = vi.fn();
    await invokeRomWeaverWeaveParseWorker(
      { ...options, extractDirPath: "/out", sourcePath: "/weave.json" },
      onProgress,
      onLog,
    );
    expect(sentOptions()).toMatchObject({
      knownInputPaths: options.knownInputPaths,
      log_level: "trace",
      signal: options.signal,
    });
    sentOptions().onEvent({ percent: 50, status: "running" });
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ percent: 50 }));
    expect(onLog).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { command: runJson.mock.calls[0]?.[0], extractDirPath: "/out", sourcePath: "/weave.json" },
        level: "trace",
        message: "runJson weave-parse dispatch",
      }),
    );
  });

  it("reports a failed run and a result it cannot read", async () => {
    runJson.mockResolvedValue(failedSilently);
    await expect(invokeRomWeaverWeaveParseWorker({ sourcePath: "/weave.json" })).rejects.toThrow("Weave parse failed");
    runJson.mockResolvedValue(succeeded({}));
    await expect(invokeRomWeaverWeaveParseWorker({ sourcePath: "/weave.json" })).rejects.toThrow(
      "Weave parse result was missing or malformed",
    );
  });
});

describe("weave create", () => {
  const created = succeeded({ weave_create: { warnings: [], weave: WEAVE, weave_path: "/out/weave.json" } });
  const required = { outputPath: "/out/weave.json", patchPaths: ["/a.ips", "/b.ips"] };
  const minimal = { output: "/out/weave.json", patch: ["/a.ips", "/b.ips"] };

  const createArgs = async (input: Partial<Parameters<typeof invokeRomWeaverWeaveCreateWorker>[0]>) => {
    runJson.mockResolvedValue(created);
    await invokeRomWeaverWeaveCreateWorker({ ...required, ...input });
    expect(sentCommand().type).toBe("create");
    return sentCommand().args;
  };

  it.each([undefined, " "])("needs an output path, not %j", async (outputPath) => {
    await expect(invokeRomWeaverWeaveCreateWorker({ ...required, outputPath: outputPath as string })).rejects.toThrow(
      "Weave create output path is required",
    );
    expect(runJson).not.toHaveBeenCalled();
  });

  it("needs a patch", async () => {
    await expect(invokeRomWeaverWeaveCreateWorker({ ...required, patchPaths: [" "] })).rejects.toThrow(
      "Weave create requires at least one patch path",
    );
    expect(runJson).not.toHaveBeenCalled();
  });

  it("sends nothing the caller left out or that is the CLI's default", async () => {
    await expect(createArgs({})).resolves.toStrictEqual(minimal);
    await expect(
      createArgs({
        msu1Paths: [],
        outputHeader: "auto",
        patchAuthors: [" ", null as unknown as string],
        patchBases: ["auto", "auto"],
        patchHeaders: ["auto", "auto"],
        patchInputs: [null, null],
        patchOptionals: [false, false],
        patchTargets: [null, null],
      }),
    ).resolves.toStrictEqual(minimal);
  });

  it("sends the optional sources and the default patch basis", async () => {
    await expect(
      createArgs({ msu1Paths: ["/msu.pcm"], patchBasis: "previous", romMember: "game.sfc", romSize: 0 }),
    ).resolves.toStrictEqual({
      ...minimal,
      assume_in: ["size=0"],
      default_patch_basis: "previous",
      msu1: ["/msu.pcm"],
      rom_member: "game.sfc",
    });
  });

  it("drops blank checksum tokens", async () => {
    await expect(createArgs({ romChecksums: "crc32=1, ,sha1=2," })).resolves.toMatchObject({
      assume_in: ["crc32=1", "sha1=2"],
    });
  });

  it("fits every metadata list to the patches", async () => {
    await expect(
      createArgs({
        patchAuthors: [null as unknown as string, " Ann "],
        patchBases: ["base"],
        patchHeaders: ["keep"],
        patchIds: ["one", "two", "three"],
        patchInputs: [null, { rom: true }],
        patchTargets: [{ rom: true }, null],
      }),
    ).resolves.toStrictEqual({
      ...minimal,
      patch_author: ["", "Ann"],
      patch_basis: ["base", "auto"],
      patch_header: ["keep", "auto"],
      patch_id: ["one", "two"],
      patch_input: [null, { rom: true }],
      patch_target: [{ rom: true }, null],
    });
  });

  it("leaves out inputs, targets, and optional flags that do not match the patches", async () => {
    await expect(
      createArgs({ patchInputs: [{ rom: true }], patchOptionals: [true], patchTargets: [{ rom: true }] }),
    ).resolves.toStrictEqual(minimal);
  });

  it("runs on fresh mounts with the caller's options and traces the command", async () => {
    const options = hooks();
    const onLog = vi.fn();
    const onProgress = vi.fn();
    runJson.mockResolvedValue(created);
    await invokeRomWeaverWeaveCreateWorker(
      { ...required, ...options, romPath: "/rom.sfc", weavePath: "/weave.zip" },
      onProgress,
      onLog,
    );
    expect(sentOptions()).toMatchObject({
      invalidateMountCacheBeforeRun: true,
      knownInputPaths: options.knownInputPaths,
      log_level: "trace",
      signal: options.signal,
    });
    sentOptions().onEvent({ percent: 50, status: "running" });
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ percent: 50 }));
    expect(onLog).toHaveBeenCalledWith(
      expect.objectContaining({
        details: {
          command: runJson.mock.calls[0]?.[0],
          outputPath: "/out/weave.json",
          patchCount: 2,
          romPath: "/rom.sfc",
          weavePath: "/weave.zip",
        },
        level: "trace",
        message: "runJson weave-create dispatch",
      }),
    );
  });

  it("reports a failed run and a result it cannot read", async () => {
    runJson.mockResolvedValue(failedSilently);
    await expect(invokeRomWeaverWeaveCreateWorker(required)).rejects.toThrow("Weave create failed");
    runJson.mockResolvedValue(succeeded({}));
    await expect(invokeRomWeaverWeaveCreateWorker(required)).rejects.toThrow(
      "Weave create result was missing or malformed",
    );
  });
});
