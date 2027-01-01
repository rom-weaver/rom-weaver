// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSharedCompressionRuntime } from "../../src/lib/runtime/workflow-runtime-core.ts";
import { useWeaveExport } from "../../src/public/react/weave-export.tsx";
import { recordRunSteps } from "./run-steps.ts";

const { weaveCreate, compressionCreate, saveAs, cheatRun, applyPatch } = vi.hoisted(() => ({
  weaveCreate: vi.fn(),
  compressionCreate: vi.fn(),
  saveAs: vi.fn(),
  cheatRun: vi.fn(),
  applyPatch: vi.fn(),
}));

vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: {
    weave: { create: weaveCreate },
    compression: { create: compressionCreate },
    publicOutput: { saveAs },
    cheat: { run: cheatRun },
    patch: { applyPatch },
  },
}));

const output = (fileName: string) => ({
  fileName,
  path: `/output/${fileName}`,
  size: 42,
  vfs: { normalizePath: (path: string) => path },
  dispose: vi.fn().mockResolvedValue(undefined),
});

const rom = (overrides: Record<string, unknown> = {}) => ({
  fileName: "source.iso",
  originalSource: { name: "source.iso" },
  source: { name: "source.iso" },
  checksums: { crc32: "1234abcd" },
  size: 2048,
  ...overrides,
});

const patch = (fileName = "update.ips") => ({
  fileName,
  originalSource: { name: fileName },
  source: { name: fileName },
});

const hookOptions = (overrides: Record<string, unknown> = {}) => ({
  getSessionSources: () => ({ rom: rom(), patches: [patch()] }),
  getStackItems: () => [
    {
      fileName: "leaf.ips",
      archiveFileName: "patches.zip",
      headerChoice: "strip",
      validationValues: [],
    },
  ],
  getPatchIds: () => ["patch-1"],
  getName: () => "My Weave",
  getOutputHeader: () => "keep" as const,
  disabledPatchIds: new Set<string>(),
  weaveMetaById: new Map([
    [
      "patch-1",
      {
        id: "patch-1",
        name: "Update",
        version: " 1.2 ",
        author: "Author",
        label: "optional label",
        description: "  A patch  ",
        inputChecks: { checksums: { crc32: "1234abcd" } },
        outputChecks: { checksums: { md5: "0123456789abcdef0123456789abcdef" } },
        basis: "base",
      },
    ],
  ]),
  ready: true,
  ...overrides,
});

describe("useWeaveExport", () => {
  beforeEach(() => {
    weaveCreate.mockReset();
    compressionCreate.mockReset();
    saveAs.mockReset();
    cheatRun.mockReset();
    applyPatch.mockReset();
    cheatRun.mockResolvedValue({ patches: [{ bytes: [80, 65, 84, 67, 72, 69, 79, 70], format: "ips" }] });
    applyPatch.mockResolvedValue(output("prefix.nes"));
    saveAs.mockResolvedValue(undefined);
    weaveCreate.mockResolvedValue({
      result: { weaveFileName: "my-weave.7z" },
      weaveOutput: output("my-weave.7z"),
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("retains original patch metadata and inserts toggleable cheat snapshots in order", async () => {
    const prefixOutput = output("prefix.nes");
    applyPatch.mockResolvedValue(prefixOutput);
    const getCheats = vi.fn(() => [
      { record: { id: "greeting", description: "Greeting", rawCode: "AATOZA" }, position: 1 },
    ]);
    const { result, rerender } = renderHook(
      ({ revision }) => useWeaveExport(hookOptions({ getCheats, sourcesRevision: revision, patchBasis: "previous" })),
      { initialProps: { revision: "cheat-a" } },
    );
    await act(async () => result.current.runExport());
    expect(result.current.error).toBe("");
    expect(weaveCreate.mock.calls[0][0]).toMatchObject({
      patchBasis: "previous",
      patches: [
        { id: "patch-1", name: "Update", version: "1.2", author: "Author", header: "strip", basis: "base" },
        { name: "Greeting", fileName: "cheat-1-Greeting.ips", header: "keep", basis: "previous" },
      ],
    });
    expect(applyPatch.mock.calls[0][0].patches).toHaveLength(1);
    expect(cheatRun.mock.calls[0][0]).toMatchObject({ exportPatches: true, source: { path: "/output/prefix.nes" } });
    expect(prefixOutput.dispose).toHaveBeenCalledOnce();
    await act(async () => result.current.runExport());
    expect(cheatRun).toHaveBeenCalledOnce();
    rerender({ revision: "cheat-b" });
    await waitFor(() => expect(result.current.downloadable).toBe(false));
  });

  it("exports cheats alone and retains disabled original patches as optional entries", async () => {
    const getCheats = () => [{ record: { id: "greeting", description: "Greeting" }, position: 0 }];
    const { result } = renderHook(() =>
      useWeaveExport(hookOptions({ getCheats, disabledPatchIds: new Set(["patch-1"]) })),
    );
    await act(async () => result.current.runExport());
    expect(weaveCreate.mock.calls[0][0].patches).toMatchObject([
      { name: "Greeting", basis: "previous" },
      { id: "patch-1", name: "Update", optional: true, version: "1.2" },
    ]);
    expect(applyPatch).not.toHaveBeenCalled();
    const alone = renderHook(() =>
      useWeaveExport(
        hookOptions({
          getCheats,
          getSessionSources: () => ({ rom: rom(), patches: [] }),
          getStackItems: () => [],
          getPatchIds: () => [],
        }),
      ),
    );
    await act(async () => alone.result.current.runExport());
    expect(alone.result.current.error).toBe("");
    expect(weaveCreate.mock.calls[1][0].patches).toHaveLength(1);
  });

  it("releases prefix ROMs when cheat classification fails", async () => {
    const prefixOutput = output("prefix.nes");
    applyPatch.mockResolvedValue(prefixOutput);
    cheatRun.mockRejectedValue(new Error("compare byte no longer matches"));
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          getCheats: () => [{ record: { id: "compare", description: "Compare" }, position: 1 }],
        }),
      ),
    );
    await act(async () => result.current.runExport());
    expect(result.current.error).toBe("compare byte no longer matches");
    expect(prefixOutput.dispose).toHaveBeenCalledOnce();
    expect(weaveCreate).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });

  it("reports missing staged inputs before trying to create a weave", async () => {
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          getSessionSources: () => ({ rom: null, patches: [] }),
        }),
      ),
    );

    await act(async () => result.current.runExport());

    expect(result.current.error).toBe("A staged ROM is required to export a weave");
    expect(weaveCreate).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });

  it("logs a failed export and a failed second download as failed runs", async () => {
    const log = recordRunSteps();
    const { result, unmount } = renderHook(() => useWeaveExport(hookOptions()));
    // Each run fails in a later act, so the hook renders it as running first.
    const failRun = async (mock: typeof saveAs, reason: string) => {
      let fail: (cause: Error) => void = () => undefined;
      mock.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
      let running = Promise.resolve();
      await act(async () => {
        running = result.current.runExport();
      });
      await waitFor(() => expect(mock).toHaveBeenCalled());
      await act(async () => {
        fail(new Error(reason));
        await running;
      });
    };
    await failRun(weaveCreate, "The engine failed");
    expect(log.steps).toEqual(["weave: running", "weave: failed"]);
    await act(async () => result.current.runExport());
    saveAs.mockClear();
    log.steps.length = 0;
    await failRun(saveAs, "download failed");
    expect(log.steps).toEqual(["weave: saving the output", "weave: failed"]);
    unmount();
    log.stop();
  });

  it.each([
    ["My Hack", "My-Hack.zip"],
    ["Zelda: Two?", "Zelda-Two.zip"],
    ["a / b - c", "a-b-c.zip"],
    ["CON", "CON_.zip"],
    ["??", "rw-weave.zip"],
    [undefined, "rw-weave.zip"],
    ["n".repeat(300), `${"n".repeat(251)}.zip`],
  ])("names the weave of %j", async (name, expected) => {
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          getName: name === undefined ? undefined : () => name,
          initialFormat: "zip",
          patchBasis: "previous",
        }),
      ),
    );

    await act(async () => result.current.runExport());

    expect(weaveCreate.mock.calls[0]?.[0]).toMatchObject({ weaveFileName: expected });
  });

  it("builds, downloads, and then invalidates an export when its options change", async () => {
    const onComplete = vi.fn();
    const { result } = renderHook(() =>
      useWeaveExport(hookOptions({ onComplete, initialFormat: "7z", patchBasis: "previous" })),
    );

    await act(async () => result.current.runExport());

    expect(weaveCreate).toHaveBeenCalledOnce();
    expect(weaveCreate.mock.calls[0]?.[0]).toMatchObject({
      weaveFileName: "My-Weave.7z",
      patchBasis: "previous",
      noWeaveRom: true,
      outputHeader: "keep",
      outputName: "My Weave",
      rom: { fileName: "source.iso" },
      romChecksums: "crc32=1234abcd",
      romSize: 2048,
      patches: [
        {
          fileName: "update.ips",
          id: "patch-1",
          name: "Update",
          version: "1.2",
          author: "Author",
          label: "optional label",
          description: "A patch",
          inputChecks: "crc32=1234abcd",
          outputChecks: "md5=0123456789abcdef0123456789abcdef",
          basis: "base",
          header: "strip",
        },
      ],
    });
    expect(saveAs).toHaveBeenCalledWith(expect.objectContaining({ fileName: "my-weave.7z" }));
    expect(onComplete).toHaveBeenCalledWith({ weaveFileName: "my-weave.7z" });
    expect(result.current.downloadable).toBe(true);
    expect(result.current.progress).toBeNull();

    await act(async () => result.current.runExport());
    expect(saveAs).toHaveBeenCalledTimes(2);

    act(() => result.current.setFormat("zip"));
    await waitFor(() => expect(result.current.downloadable).toBe(false));
    expect(result.current.format).toBe("zip");
    expect(result.current.error).toBe("");
  });

  it("rejects a checksum that conflicts with checks embedded in a patch", async () => {
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          getStackItems: () => [
            {
              fileName: "leaf.ips",
              validationValues: ["in crc32=deadbeef"],
            },
          ],
        }),
      ),
    );

    await act(async () => result.current.runExport());

    expect(result.current.error).toBe("Patch 1 input CRC32 conflicts with the checksum built into the patch");
    expect(weaveCreate).not.toHaveBeenCalled();
    expect(result.current.progress).toBeNull();
  });

  it("compresses a bundled ROM and disposes the intermediate output", async () => {
    const compressed = output("source.rvz");
    compressionCreate.mockResolvedValue({
      output: { ...compressed, vfs: { normalizePath: (value: string) => value } },
    });
    weaveCreate.mockResolvedValue({ result: { ok: true }, weaveOutput: output("weave.zip") });
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          initialWeaveRom: true,
          getSessionSources: () => ({ rom: rom({ recommendedFormat: "rvz" }), patches: [patch()] }),
        }),
      ),
    );

    await act(async () => result.current.runExport());

    expect(compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "source.iso", format: "rvz", outputName: "source.rvz" }),
    );
    expect(weaveCreate.mock.calls[0]?.[0]).toMatchObject({
      weaveRom: { fileName: "source.rvz" },
    });
    expect(compressed.dispose).toHaveBeenCalledOnce();
    expect(result.current.downloadable).toBe(true);
  });

  it("does not surface an abort as an export error", async () => {
    let release: ((value: unknown) => void) | undefined;
    weaveCreate.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { result } = renderHook(() => useWeaveExport(hookOptions()));

    let running: Promise<void> | undefined;
    await act(async () => {
      running = result.current.runExport();
      await Promise.resolve();
    });
    act(() => result.current.cancelExport());
    release?.({ result: {}, weaveOutput: output("weave.zip") });
    await act(async () => running);

    expect(result.current.error).toBe("");
    expect(result.current.busy).toBe(false);
    expect(result.current.progress).toBeNull();
  });

  it("creates and saves one weave when the button is pressed twice", async () => {
    let settle: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const { result } = renderHook(() => useWeaveExport(hookOptions({ waitForPendingWork: () => pending })));

    let runs: Array<Promise<void>> = [];
    act(() => {
      runs = [result.current.runExport(), result.current.runExport()];
    });
    const busyWhileWaiting = result.current.busy;
    act(() => void runs.push(result.current.runExport()));
    settle();
    await act(async () => {
      await Promise.all(runs);
    });

    expect(weaveCreate).toHaveBeenCalledOnce();
    expect(saveAs).toHaveBeenCalledOnce();
    expect(busyWhileWaiting).toBe(true);
    expect(result.current.busy).toBe(false);

    // The finished weave stays on offer, and a double press downloads it once more, not twice.
    await act(async () => {
      await Promise.all([result.current.runExport(), result.current.runExport()]);
    });
    expect(saveAs).toHaveBeenCalledTimes(2);
  });

  it("stops at once when it is cancelled while earlier work is pending", async () => {
    const { result } = renderHook(() =>
      useWeaveExport(hookOptions({ waitForPendingWork: () => new Promise(() => undefined) })),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.runExport();
    });
    act(() => result.current.cancelExport());
    await act(async () => running);

    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBe("");
    expect(weaveCreate).not.toHaveBeenCalled();
  });

  it("does not keep a weave on offer when its sources changed while it was made", async () => {
    let finish: (value: unknown) => void = () => undefined;
    weaveCreate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result, rerender } = renderHook(
      ({ revision }) => useWeaveExport(hookOptions({ sourcesRevision: revision })),
      { initialProps: { revision: "one" } },
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.runExport();
    });
    await waitFor(() => expect(weaveCreate).toHaveBeenCalledOnce());
    rerender({ revision: "two" });
    const stale = output("old.zip");
    finish({ result: {}, weaveOutput: stale });
    await act(async () => running);

    expect(saveAs).toHaveBeenCalledWith(stale);
    // The browser reads the download after saveAs returns, so the file outlives the export.
    expect(stale.dispose).not.toHaveBeenCalled();
    expect(result.current.downloadable).toBe(false);

    await act(async () => result.current.runExport());
    expect(stale.dispose).toHaveBeenCalledOnce();
    expect(weaveCreate).toHaveBeenCalledTimes(2);
    expect(result.current.downloadable).toBe(true);
  });

  it("keeps the weave on offer when an edit made before the press arrives during it", async () => {
    let settle: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const { result, rerender } = renderHook(
      ({ disabled, revision }) =>
        useWeaveExport(
          hookOptions({ disabledPatchIds: disabled, sourcesRevision: revision, waitForPendingWork: () => pending }),
        ),
      { initialProps: { disabled: new Set<string>(), revision: "before the edit" } },
    );
    const exportWith = async (disabled: Set<string>, revision: string) => {
      let running: Promise<void> | undefined;
      act(() => {
        running = result.current.runExport();
      });
      rerender({ disabled, revision });
      settle();
      await act(async () => running);
    };

    await exportWith(new Set(), "after the edit");
    expect(result.current.downloadable).toBe(true);

    // A patch switched off after the press does not reach the weave. Switches are read at the press.
    rerender({ disabled: new Set(), revision: "next" });
    await exportWith(new Set(["one"]), "switched off");
    expect(saveAs).toHaveBeenCalledTimes(2);
    expect(result.current.downloadable).toBe(false);
  });

  it("keeps the weave on offer when an edit made before the press arrives while the files are read", async () => {
    // Like the form: reading the files first brings the session up to date with the edit.
    let finishRead: () => void = () => undefined;
    const files = { rom: rom(), patches: [patch()] };
    const getSessionSources = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishRead = () => resolve(files))))
      .mockImplementation(async () => files);
    const { result, rerender } = renderHook(
      ({ revision }) => useWeaveExport(hookOptions({ getSessionSources, sourcesRevision: revision })),
      { initialProps: { revision: "before the edit" } },
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.runExport();
    });
    await waitFor(() => expect(getSessionSources).toHaveBeenCalledOnce());
    rerender({ revision: "after the edit" });
    finishRead();
    await act(async () => running);

    expect(weaveCreate).toHaveBeenCalledOnce();
    expect(result.current.downloadable).toBe(true);
  });

  it.each(["chd", "rvz", "z3ds"])("stops compressing the ROM to %s when it is cancelled", async (format) => {
    // The real runtime over a worker that only ends when its signal aborts.
    const compress = vi.fn(
      ({ signal }: { signal?: AbortSignal }) =>
        new Promise<never>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
        }),
    );
    const compression = createSharedCompressionRuntime(
      {},
      { createChd: compress, createRvz: compress, createZ3ds: compress },
    );
    compressionCreate.mockImplementation((request) => compression.create?.(request));
    const { result } = renderHook(() =>
      useWeaveExport(
        hookOptions({
          initialWeaveRom: true,
          getSessionSources: () => ({ rom: rom({ recommendedFormat: format }), patches: [patch()] }),
        }),
      ),
    );
    act(() => void result.current.runExport());
    await waitFor(() => expect(compress).toHaveBeenCalledOnce());
    act(() => result.current.cancelExport());

    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.error).toBe("");
    expect(weaveCreate).not.toHaveBeenCalled();
  });

  describe("when the patch list changes after the press", () => {
    /** Like the form, the files come from the render. Patch IDs and cards are read live. */
    const renderPatchList = (names: string[], overrides: Record<string, unknown> = {}) => {
      let live = names;
      const view = renderHook(
        ({ list }) =>
          useWeaveExport(
            hookOptions({
              disabledPatchIds: new Set(["id-two"]),
              getPatchIds: () => live.map((name) => `id-${name}`),
              getSessionSources: async () => ({ rom: rom(), patches: list.map((name) => patch(`${name}.ips`)) }),
              getStackItems: () => live.map((name) => ({ fileName: `${name}.ips`, validationValues: [] })),
              sourcesRevision: list.join(),
              weaveMetaById: new Map(["one", "two", "three"].map((name) => [`id-${name}`, { name }])),
              ...overrides,
            }),
          ),
        { initialProps: { list: names } },
      );
      return {
        edit: (list: string[]) => {
          live = list;
          view.rerender({ list });
        },
        result: view.result,
      };
    };
    const packedPatches = () =>
      weaveCreate.mock.calls[0]?.[0].patches.map(
        ({ fileName, name, optional }: { fileName: string; name: string; optional?: boolean }) =>
          `${fileName} ${name} ${optional ? "off" : "on"}`,
      );

    it.each([
      {
        change: "moved",
        list: ["two", "one", "three"],
        packed: ["two.ips two off", "one.ips one on", "three.ips three on"],
      },
      { change: "removed", list: ["two", "three"], packed: ["two.ips two off", "three.ips three on"] },
    ])("packs the list as it is once earlier work ends, with a patch $change", async ({ list, packed }) => {
      let settle: () => void = () => undefined;
      const pending = new Promise<void>((resolve) => {
        settle = resolve;
      });
      const { edit, result } = renderPatchList(["one", "two", "three"], { waitForPendingWork: () => pending });
      let running: Promise<void> | undefined;
      act(() => {
        running = result.current.runExport();
      });
      edit(list);
      settle();
      await act(async () => running);

      expect(packedPatches()).toEqual(packed);
      expect(result.current.downloadable).toBe(true);
    });

    it("reads the files again when the list changes while they are read", async () => {
      let finishRead: () => void = () => undefined;
      const getSessionSources = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishRead = () => resolve({ rom: rom(), patches: [patch("one.ips"), patch("two.ips")] });
            }),
        )
        .mockImplementation(async () => ({ rom: rom(), patches: [patch("two.ips")] }));
      const { edit, result } = renderPatchList(["one", "two"], { getSessionSources });
      let running: Promise<void> | undefined;
      act(() => {
        running = result.current.runExport();
      });
      await waitFor(() => expect(getSessionSources).toHaveBeenCalledOnce());
      edit(["two"]);
      finishRead();
      await act(async () => running);

      expect(packedPatches()).toEqual(["two.ips two off"]);
      expect(result.current.downloadable).toBe(true);
    });
  });

  it("keeps a chosen format when the ROM-inclusion default changes", () => {
    const { result, rerender } = renderHook(
      ({ initialWeaveRom }) => useWeaveExport(hookOptions({ initialWeaveRom, initialFormat: "zip" })),
      { initialProps: { initialWeaveRom: false } },
    );

    act(() => result.current.setFormat("7z"));
    expect(result.current.format).toBe("7z");
    rerender({ initialWeaveRom: true });

    expect(result.current.weaveRom).toBe(true);
    expect(result.current.format).toBe("7z");
  });
});
