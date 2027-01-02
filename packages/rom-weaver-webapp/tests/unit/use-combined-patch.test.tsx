// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserCreateResult } from "../../src/platform/browser/browser-api.ts";
import { getEnabledPatchTargetSizes } from "../../src/public/react/apply-workflow-snapshot-store.ts";
import {
  addEntry,
  dismissClosedGameNotice,
  disposeEntry,
  getClosedGameName,
  getEmulatorSessionState,
} from "../../src/public/react/emulator-session-store.ts";
import { useCombinedPatch } from "../../src/public/react/use-combined-patch.tsx";
import { recordRunSteps } from "./run-steps.ts";

vi.mock("../../src/public/react/settings-context.tsx", () => ({
  useUiLocalizer: () => ({ message: (key: string) => key }),
}));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const createdPatch = () => {
  const bytes = new Uint8Array([66, 80, 83, 49, 7, 8]);
  const blob = new Blob([bytes]);
  const downloaded: number[][] = [];
  const result: BrowserCreateResult = {
    original: { id: "rom", fileName: "original.nes", kind: "rom", size: 16 },
    type: "bps",
    output: {
      id: "patch",
      fileName: "combined.bps",
      storage: "blob",
      size: bytes.length,
      getBlob: vi.fn(async () => blob),
      dispose: vi.fn(async () => undefined),
      prepareDownload: vi.fn(async () => undefined),
      saveAs: vi.fn(async () => {
        downloaded.push([...new Uint8Array(await blob.arrayBuffer())]);
      }),
    },
  };
  return { result, downloaded, bytes };
};

type Options = Parameters<typeof useCombinedPatch>[0];
const options = (run: Options["run"], overrides: Partial<Options> = {}): Options => ({
  run,
  revision: "patch-a,cheat-b",
  name: "game.nes",
  ready: true,
  disabled: false,
  ...overrides,
});

afterEach(cleanup);

describe("useCombinedPatch", () => {
  it("sanitizes the Apply name before deriving the combined patch name", async () => {
    const run = vi.fn<Options["run"]>(() => new Promise<BrowserCreateResult>(() => undefined));
    const { result, rerender } = renderHook((props: Partial<Options>) => useCombinedPatch(options(run, props)), {
      initialProps: { name: "Zelda: Hack" } as Partial<Options>,
    });
    await act(async () => {
      void result.current.run();
    });
    expect(run.mock.calls[0][0].settings).toMatchObject({ output: { outputName: "Zelda - Hack-combined.bps" } });
    rerender({ name: ":", revision: "patch-b" });
    await act(async () => {
      void result.current.run();
    });
    expect(run.mock.calls.at(-1)?.[0].settings).toMatchObject({ output: { outputName: "combined-combined.bps" } });
  });

  it("closes a paused disc-sized Test game before it builds the patch, but not to download a built one", async () => {
    const disc = { blob: new Blob(["disc"]), fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 };
    const patch = createdPatch();
    let gamesDuringRun: number | undefined;
    const run = vi.fn<Options["run"]>(async () => {
      gamesDuringRun = getEmulatorSessionState().entries.length;
      return patch.result;
    });
    addEntry({ ...disc, source: "local" });
    const { result } = renderHook(() => useCombinedPatch(options(run)));

    await act(async () => result.current.run());
    expect(gamesDuringRun).toBe(0);
    expect(getClosedGameName()).toBe("disc.chd");
    dismissClosedGameNotice();

    // A second click only downloads the patch it already built.
    addEntry({ ...disc, source: "local" });
    await act(async () => result.current.run());
    expect(run).toHaveBeenCalledOnce();
    expect(getEmulatorSessionState().entries).toHaveLength(1);
    disposeEntry("disc");
  });

  it.each([
    ["Zelda Hack v1.2", "Zelda Hack v1.2-combined.bps"],
    ["Zelda [Hack v1.2]", "Zelda [Hack v1.2]-combined.bps"],
    ["game.sfc", "game-combined.bps"],
  ])("keeps a dotted version in the Apply name %s", async (name, expected) => {
    const run = vi.fn<Options["run"]>(() => new Promise<BrowserCreateResult>(() => undefined));
    const { result } = renderHook(() => useCombinedPatch(options(run, { name })));
    await act(async () => {
      void result.current.run();
    });
    expect(run.mock.calls[0][0].settings).toMatchObject({ output: { outputName: expected } });
  });

  it("creates and downloads the patch bytes, guards duplicate clicks, and reports the result once", async () => {
    const pending = deferred<BrowserCreateResult>();
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>(() => pending.promise);
    const onComplete = vi.fn();
    const { result } = renderHook(() => useCombinedPatch(options(run, { onComplete })));
    let first!: Promise<void>;
    await act(async () => {
      first = result.current.run();
      await result.current.run();
    });
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0].settings).toMatchObject({
      format: "bps",
      output: { outputName: "game-combined.bps", compression: "none" },
    });
    await act(async () => {
      pending.resolve(patch.result);
      await first;
    });
    expect(patch.downloaded).toEqual([[...patch.bytes]]);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(patch.result);
    await act(async () => result.current.run());
    expect(run).toHaveBeenCalledOnce();
    expect(patch.result.output.saveAs).toHaveBeenLastCalledWith({ interactive: true });
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("disposes a late cancelled result and permits a fresh run", async () => {
    const pending = deferred<BrowserCreateResult>();
    const late = createdPatch();
    const fresh = createdPatch();
    const run = vi.fn<Options["run"]>().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(fresh.result);
    const onComplete = vi.fn();
    const { result } = renderHook(() => useCombinedPatch(options(run, { onComplete })));
    let running!: Promise<void>;
    await act(async () => {
      running = result.current.run();
    });
    act(() => result.current.cancel());
    expect(run.mock.calls[0][0].signal.aborted).toBe(true);
    await act(async () => {
      pending.resolve(late.result);
      await running;
    });
    expect(late.result.output.dispose).toHaveBeenCalledOnce();
    expect(late.result.output.saveAs).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    await act(async () => result.current.run());
    expect(fresh.result.output.saveAs).toHaveBeenCalledOnce();
  });

  it.each(["revision", "name", "settings"] as const)("invalidates cached output when %s changes", async (field) => {
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>().mockResolvedValue(patch.result);
    const initial = options(run);
    const { result, rerender } = renderHook((props: Options) => useCombinedPatch(props), { initialProps: initial });
    await act(async () => result.current.run());
    const next = {
      ...initial,
      [field]: field === "settings" ? { patch: { metadata: { description: "changed" } } } : "changed",
    };
    rerender(next);
    expect(patch.result.output.dispose).toHaveBeenCalledOnce();
    await act(async () => result.current.run());
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("finishes a run when the default name changes while it prepares", async () => {
    const pending = deferred<BrowserCreateResult>();
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>().mockReturnValue(pending.promise);
    const initial = options(run);
    const { result, rerender } = renderHook((props: Options) => useCombinedPatch(props), { initialProps: initial });
    let running!: Promise<void>;
    await act(async () => {
      running = result.current.run();
    });
    rerender({ ...initial, name: "game [patch].nes" });
    expect(run.mock.calls[0][0].signal.aborted).toBe(false);
    await act(async () => {
      pending.resolve(patch.result);
      await running;
    });
    expect(patch.downloaded).toEqual([[...patch.bytes]]);
  });

  it("logs a failed download as a failed run", async () => {
    const patch = createdPatch();
    vi.mocked(patch.result.output.saveAs).mockRejectedValueOnce(new Error("download failed"));
    const created = deferred<BrowserCreateResult>();
    const run = vi.fn<Options["run"]>(() => created.promise);
    const log = recordRunSteps();
    const { result } = renderHook(() => useCombinedPatch(options(run)));
    let running = Promise.resolve();
    await act(async () => {
      running = result.current.run();
    });
    await act(async () => {
      created.resolve(patch.result);
      await running;
    });
    expect(log.steps).toEqual(["combined patch: running", "combined patch: failed"]);
    log.stop();
  });

  it("keeps a created patch after download failure and retries without creating it again", async () => {
    const patch = createdPatch();
    vi.mocked(patch.result.output.saveAs).mockRejectedValueOnce(new Error("download failed"));
    const run = vi.fn<Options["run"]>().mockResolvedValue(patch.result);
    const onComplete = vi.fn();
    const onError = vi.fn();
    const { result } = renderHook(() => useCombinedPatch(options(run, { onComplete, onError })));
    await act(async () => result.current.run());
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "download failed" }));
    expect(onComplete).not.toHaveBeenCalled();
    expect(patch.result.output.dispose).not.toHaveBeenCalled();
    await act(async () => result.current.run());
    expect(run).toHaveBeenCalledOnce();
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(patch.result);
    expect(patch.downloaded).toEqual([[...patch.bytes]]);
  });

  it("cleans a stale result after revision changes and after unmount", async () => {
    const pending = deferred<BrowserCreateResult>();
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>().mockReturnValue(pending.promise);
    const { result, rerender, unmount } = renderHook(
      (revision: string) => useCombinedPatch(options(run, { revision })),
      { initialProps: "first" },
    );
    let running!: Promise<void>;
    await act(async () => {
      running = result.current.run();
    });
    rerender("second");
    expect(run.mock.calls[0][0].signal.aborted).toBe(true);
    unmount();
    await act(async () => {
      pending.resolve(patch.result);
      await running;
    });
    expect(patch.result.output.dispose).toHaveBeenCalledOnce();
    expect(patch.result.output.saveAs).not.toHaveBeenCalled();
  });

  it("retries a failed creation and disposes its cached result on unmount", async () => {
    const patch = createdPatch();
    const run = vi
      .fn<Options["run"]>()
      .mockRejectedValueOnce(new Error("create failed"))
      .mockResolvedValueOnce(patch.result);
    const onError = vi.fn();
    const { result, unmount } = renderHook(() => useCombinedPatch(options(run, { onError })));
    await act(async () => result.current.run());
    expect(result.current.busy).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
    const failed = render(<>{result.current.outputProps.action}</>);
    expect(failed.getByRole("button", { name: "ui.common.copyDetails" })).toBeTruthy();
    failed.unmount();
    await act(async () => result.current.run());
    expect(run).toHaveBeenCalledTimes(2);
    unmount();
    expect(patch.result.output.dispose).toHaveBeenCalledOnce();
  });

  it("offers only formats that fit the ROM and patch output sizes", async () => {
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>().mockResolvedValue(patch.result);
    const formatValues = (current: ReturnType<typeof useCombinedPatch>) =>
      current.outputProps.formatOptions?.map((option) => option.value);
    const { result, rerender } = renderHook((sizes: Partial<Options>) => useCombinedPatch(options(run, sizes)), {
      initialProps: { patchType: "ips" },
    });
    expect(formatValues(result.current)).toContain("ips");
    expect(result.current.outputProps.format).toBe("ips");

    // IPS stops at 16 MiB, so a larger declared patch output drops it and the choice falls back to BPS.
    rerender({ patchType: "ips", romSize: 1024, patchTargetSize: 20 * 1024 * 1024 });
    expect(formatValues(result.current)).not.toContain("ips");
    expect(result.current.outputProps.format).toBe("bps");
    await act(async () => result.current.run());
    expect(run.mock.calls[0][0].settings).toMatchObject({
      format: "bps",
      output: { outputName: "game-combined.bps" },
    });

    rerender({ patchType: "bps", romSize: 300 * 1024 * 1024 });
    expect(formatValues(result.current)).toEqual(["xdelta", "ppf"]);
    expect(result.current.outputProps.format).toBe("xdelta");
  });

  it("keeps known growth limits when another enabled target size is unknown", () => {
    const run = vi.fn<Options["run"]>();
    const summary = getEnabledPatchTargetSizes([20 * 1024 * 1024, undefined], ["bps", "ips"], new Set(), [
      "BPS",
      "IPS",
    ]);
    const { result, rerender } = renderHook((sizes: Partial<Options>) => useCombinedPatch(options(run, sizes)), {
      initialProps: { romSize: 4096, ...summary },
    });
    const formats = () => result.current.outputProps.formatOptions?.map((option) => option.value);
    expect(formats()).not.toContain("ips");
    expect(formats()).toContain("ppf");
    rerender({
      romSize: 4096,
      ...getEnabledPatchTargetSizes([0, undefined], ["empty", "ips"], new Set(), ["BPS", "IPS"]),
    });
    expect(formats()).toEqual(expect.arrayContaining(["ebp", "ppf"]));
    rerender({
      romSize: 4096,
      ...getEnabledPatchTargetSizes([0, undefined], ["empty", "ips"], new Set(["ips"]), ["BPS", "IPS"]),
    });
    expect(formats()).not.toContain("ebp");
    expect(formats()).not.toContain("ppf");
    rerender({
      romSize: 4096,
      ...getEnabledPatchTargetSizes([20 * 1024 * 1024, undefined], ["bps", "ips"], new Set(["bps"]), ["BPS", "IPS"]),
    });
    expect(formats()).toEqual(expect.arrayContaining(["ips", "ebp", "ppf"]));
  });

  it("orders formats by the largest known target when the final size is unknown", () => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(
        options(run, {
          patchType: "ips",
          romSize: 20 * 1024 * 1024,
          ...getEnabledPatchTargetSizes([200 * 1024 * 1024, undefined], ["bps", "ips"], new Set(), ["BPS", "IPS"]),
        }),
      ),
    );
    expect(result.current.outputProps.formatOptions?.[0]?.value).toBe("xdelta");
    expect(result.current.outputProps.format).toBe("xdelta");
  });

  it("uses the final declared target after an unknown intermediate size", () => {
    const run = vi.fn<Options["run"]>();
    const { result, rerender } = renderHook((sizes: Partial<Options>) => useCombinedPatch(options(run, sizes)), {
      initialProps: {
        romSize: 4096,
        ...getEnabledPatchTargetSizes([undefined, 2048], ["ips", "bps"], new Set(), ["IPS", "BPS"]),
      },
    });
    const formats = () => result.current.outputProps.formatOptions?.map((option) => option.value);
    expect(formats()).not.toContain("ebp");
    expect(formats()).not.toContain("ppf");
    rerender({
      romSize: 4096,
      ...getEnabledPatchTargetSizes([undefined, 0], ["ips", "bps"], new Set(), ["IPS", "BPS"]),
    });
    expect(formats()).not.toContain("ebp");
    expect(formats()).not.toContain("ppf");
    rerender({
      romSize: 4096,
      ...getEnabledPatchTargetSizes([2048, undefined], ["bps", "ips"], new Set(), ["BPS", "IPS"]),
    });
    expect(formats()).toEqual(expect.arrayContaining(["ebp", "ppf"]));
  });

  it.each([
    ["an undeclared-target patch", 120, getEnabledPatchTargetSizes([undefined], ["ppf"], new Set(), ["PPF"])],
    ["cheats only", 120, getEnabledPatchTargetSizes([], [], new Set(), [])],
    [
      "an unknown final patch after a large target",
      20,
      getEnabledPatchTargetSizes([200 * 1024 * 1024, undefined], ["bps", "ips"], new Set(), ["BPS", "IPS"]),
    ],
  ])("drops and no longer defaults to BPS over the pair cap for %s", (_name, romMiB, sizes) => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(options(run, { defaultPatchType: "bps", romSize: romMiB * 1024 * 1024, ...sizes })),
    );
    expect(result.current.outputProps.formatOptions?.map((option) => option.value)).not.toContain("bps");
    expect(result.current.outputProps.format).not.toBe("bps");
  });

  it("keeps BPS when the unknown final size stays under the pair cap", () => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(
        options(run, {
          defaultPatchType: "bps",
          romSize: 100 * 1024 * 1024,
          ...getEnabledPatchTargetSizes([undefined], ["ppf"], new Set(), ["PPF"]),
        }),
      ),
    );
    expect(result.current.outputProps.formatOptions?.map((option) => option.value)).toContain("bps");
    expect(result.current.outputProps.format).toBe("bps");
  });

  it("keeps BPS and its default when an undeclared tail follows a smaller declared target", () => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(
        options(run, {
          defaultPatchType: "bps",
          romSize: 120 * 1024 * 1024,
          ...getEnabledPatchTargetSizes([60 * 1024 * 1024, undefined], ["bps", "ips"], new Set(), ["BPS", "IPS"]),
        }),
      ),
    );
    expect(result.current.outputProps.formatOptions?.map((option) => option.value)).toContain("bps");
    expect(result.current.outputProps.format).toBe("bps");
  });

  it("drops BPS when an undeclared tail follows a large declared target", () => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(
        options(run, {
          defaultPatchType: "bps",
          romSize: 120 * 1024 * 1024,
          ...getEnabledPatchTargetSizes([100 * 1024 * 1024, undefined], ["bps", "ips"], new Set(), ["BPS", "IPS"]),
        }),
      ),
    );
    expect(result.current.outputProps.formatOptions?.map((option) => option.value)).not.toContain("bps");
    expect(result.current.outputProps.format).not.toBe("bps");
  });

  const MIB = 1024 * 1024;
  const bpsOffered = (romMiB: number, sizes: ReturnType<typeof getEnabledPatchTargetSizes>) => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(options(run, { defaultPatchType: "bps", romSize: romMiB * MIB, ...sizes })),
    );
    const offered = !!result.current.outputProps.formatOptions?.some((option) => option.value === "bps");
    expect(result.current.outputProps.format === "bps").toBe(offered);
    return offered;
  };

  it.each(["BDF/BSDIFF40", "PPF", "IPS32", "APSGBA", "RUP"])(
    "drops BPS when a growing %s tail follows a shrinking declared patch",
    (format) => {
      // 120 MiB ROM, a patch shrinking to 60 MiB, then a patch that can grow it to 100 MiB without declaring so.
      expect(
        bpsOffered(120, getEnabledPatchTargetSizes([60 * MIB, undefined], ["a", "b"], new Set(), ["BPS", format])),
      ).toBe(false);
    },
  );

  it("drops BPS when any patch in a two-patch undeclared tail can grow", () => {
    const grows = getEnabledPatchTargetSizes([60 * MIB, undefined, undefined], ["a", "b", "c"], new Set(), [
      "BPS",
      "PPF",
      "IPS",
    ]);
    expect(bpsOffered(120, grows)).toBe(false);
    const growsLast = getEnabledPatchTargetSizes([60 * MIB, undefined, undefined], ["a", "b", "c"], new Set(), [
      "BPS",
      "IPS",
      "BDF/BSDIFF40",
    ]);
    expect(bpsOffered(120, growsLast)).toBe(false);
  });

  it("keeps BPS for a bounded IPS and EBP tail after a shrinking declared patch", () => {
    const bounded = getEnabledPatchTargetSizes([60 * MIB, undefined, undefined], ["a", "b", "c"], new Set(), [
      "BPS",
      "IPS",
      "EBP",
    ]);
    expect(bpsOffered(120, bounded)).toBe(true);
  });

  it("starts a bounded tail from its 16 MiB write ceiling when the declared size is smaller", () => {
    // 190 MiB ROM + 10 MiB declared fits the cap, but an IPS tail can write up to 16 MiB + 64 KiB.
    const tail = getEnabledPatchTargetSizes([10 * MIB, undefined], ["a", "b"], new Set(), ["BPS", "IPS"]);
    expect(bpsOffered(190, tail)).toBe(false);
    expect(bpsOffered(180, tail)).toBe(true);
  });

  it("treats a tail patch of unknown format as able to grow", () => {
    expect(
      bpsOffered(120, getEnabledPatchTargetSizes([60 * MIB, undefined], ["a", "b"], new Set(), ["BPS", undefined])),
    ).toBe(false);
  });

  it("keeps BPS when the declared final target shrinks below a larger intermediate", () => {
    const run = vi.fn<Options["run"]>();
    const { result } = renderHook(() =>
      useCombinedPatch(
        options(run, {
          defaultPatchType: "bps",
          romSize: 20 * 1024 * 1024,
          ...getEnabledPatchTargetSizes([210 * 1024 * 1024, 40 * 1024 * 1024], ["bps", "bps"], new Set(), [
            "BPS",
            "BPS",
          ]),
        }),
      ),
    );
    expect(result.current.outputProps.formatOptions?.map((option) => option.value)).toContain("bps");
    expect(result.current.outputProps.format).toBe("bps");
  });

  it("keeps a running job's sizes while preparing the run clears them", async () => {
    const pending = deferred<BrowserCreateResult>();
    const patch = createdPatch();
    const run = vi.fn<Options["run"]>(() => pending.promise);
    const onError = vi.fn();
    const large = { patchType: "ips", romSize: 8 * 1024 * 1024, patchTargetSize: 64 * 1024 * 1024 };
    const { result, rerender } = renderHook((sizes: Partial<Options>) => useCombinedPatch(options(run, sizes)), {
      initialProps: large,
    });
    expect(result.current.outputProps.format).toBe("bps");
    let running!: Promise<void>;
    await act(async () => {
      running = result.current.run();
    });
    // Re-staging the enabled patches drops their declared sizes until they parse again.
    rerender({ ...large, patchTargetSize: 0 });
    expect(run.mock.calls[0][0].signal.aborted).toBe(false);
    expect(result.current.outputProps.format).toBe("bps");
    rerender(large);
    await act(async () => {
      pending.resolve(patch.result);
      await running;
    });
    expect(patch.result.output.saveAs).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    expect(patch.result.output.dispose).not.toHaveBeenCalled();
  });

  it("shows the indexing clock while the engine sorts the BPS index", async () => {
    const run = vi.fn<Options["run"]>((input) => {
      input.onProgress?.({ label: "indexing BPS copy candidates", percent: 3, stage: "create" } as never);
      return new Promise<BrowserCreateResult>(() => undefined);
    });
    const { result } = renderHook(() => useCombinedPatch(options(run)));
    await act(async () => {
      void result.current.run();
    });
    const view = render(<>{result.current.outputProps.action}</>);
    expect(view.container.textContent).toContain("ui.create.indexingPatchData");
    expect(view.container.textContent).toContain("0:00");
  });
});
