// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { LocalApplyPatchFormSessionOptions } from "../../../src/public/react/apply-session-types.ts";
import {
  addEntry,
  disposeEntry,
  getApplyEntry,
  getEmulatorSessionState,
  offerApplyEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { startOpenRequest } from "../../../src/public/react/emulator-open-request.ts";
import { getBinarySourceListStableIds } from "../../../src/public/react/input-session-helpers.ts";
import type { BinarySource } from "../../../src/public/react/patcher-form.ts";
import { useLocalApplyPatchFormSession } from "../../../src/public/react/patcher-form-session.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { ApplyWorkflowResult } from "../../../src/types/workflow-runtime-types.ts";

const source = (name: string, size = 1024): BinarySource => ({ name, size }) as unknown as BinarySource;

const applyResult = (): ApplyWorkflowResult =>
  ({
    output: { cleanup: () => undefined, fileName: "rom.patched.zip", size: 512 },
    outputs: [{ cleanup: () => undefined, fileName: "rom.patched.zip", size: 512 }],
    rom: { fileName: "rom.bin", size: 1024 },
    sizeSummary: undefined,
  }) as unknown as ApplyWorkflowResult;

// Drive the real orchestration hook without staging stubs to check its observable controller contract.
const renderSession = (
  overrides: Partial<LocalApplyPatchFormSessionOptions> = {},
  settings: Record<string, unknown> = {},
) => {
  const applyPatches = vi.fn(async () => applyResult());
  const downloadOutput = vi.fn();
  const onSettingsChange = vi.fn();
  const options: LocalApplyPatchFormSessionOptions = {
    applyPatches,
    applyReady: true,
    downloadOutput,
    inputs: [source("rom.bin")],
    onSettingsChange,
    patches: [source("a.ips"), source("b.ips")],
    settings: {},
    ...overrides,
  } as LocalApplyPatchFormSessionOptions;
  const wrapper = ({ children }: { children?: ReactNode }) =>
    createElement(
      RomWeaverSettingsProvider,
      { settings: { postApplyDownloadBehavior: "auto-show", postApplyTestBehavior: "show", ...settings } },
      children,
    );
  const utils = renderHook((props: LocalApplyPatchFormSessionOptions) => useLocalApplyPatchFormSession(props), {
    initialProps: options,
    wrapper,
  });
  return { applyPatches, downloadOutput, onSettingsChange, options, ...utils };
};

describe("useLocalApplyPatchFormSession derived controllers", () => {
  it("projects only live UI fields and the patch stack", () => {
    const { result } = renderSession();
    const ui = result.current.localUiController.getState();
    expect(ui.patchInput).toEqual({ loading: false });
    expect(ui).not.toHaveProperty("romInput");
    expect(ui).not.toHaveProperty("romInfo");
    expect(ui).not.toHaveProperty("sectionTimings");
    expect(result.current.localStackController.getState().items).toHaveLength(2);
  });

  it("exposes an actionable apply button before any run", () => {
    const { result } = renderSession();
    const output = result.current.localOutputController.getState();
    expect(output.applyButton.label).toBe("Apply & download");
    expect(output.applyButton.disabled).toBe(false);
    expect(output.pendingDownloadFileName).toBeNull();
  });

  it("updates the automatic output name when a patch is disabled", () => {
    const patches = [source("a.ips"), source("b.ips")];
    const disabledPatchIds = new Set([getBinarySourceListStableIds(patches)[1]]);
    const { result } = renderSession({ disabledPatchIds, patches });
    expect(result.current.localOutputController.getState().displayFileName).toBe("rom [a]");
    expect(result.current.localStackController.getState().items).toHaveLength(2);
  });

  it("keeps a user-edited output name when a patch is disabled", () => {
    const inputs = [source("rom.bin")];
    const patches = [source("a.ips"), source("b.ips")];
    const { result, rerender } = renderSession({ inputs, patches });
    act(() => result.current.localOutputController.setDisplayFileName("custom"));
    rerender({
      applyPatches: vi.fn(async () => applyResult()),
      applyReady: true,
      disabledPatchIds: new Set([getBinarySourceListStableIds(patches)[1]]),
      downloadOutput: vi.fn(),
      inputs,
      patches,
      settings: { output: { outputName: "custom" } },
    } as LocalApplyPatchFormSessionOptions);
    expect(result.current.localOutputController.getState().displayFileName).toBe("custom");
  });

  it("routes a compression change through onSettingsChange", () => {
    const { result, onSettingsChange } = renderSession();
    act(() => result.current.localOutputController.setOutputCompression("7z"));
    expect(onSettingsChange).toHaveBeenCalled();
    const lastCall = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(lastCall?.output?.compression).toBe("7z");
  });

  it("clears the top-level notice via the notice controller", () => {
    const { result } = renderSession();
    act(() => result.current.localNoticeController.dismiss?.());
    expect(result.current.localNoticeController.getState().visible).toBe(false);
  });
});

describe("useLocalApplyPatchFormSession apply flow", () => {
  it("replaces loose disc placeholders with grouped tracks before checksumming finishes", async () => {
    let finishStaging = () => undefined;
    const stagingBlocked = new Promise<void>((resolve) => {
      finishStaging = resolve;
    });
    const prepared = [
      {
        cueText: 'FILE "track-01.bin" BINARY',
        fileName: "track-01.bin",
        groupId: "disc-1",
        id: "disc-1-track-1",
        kind: "track",
        order: 0,
        size: 100,
      },
      {
        cueText: 'FILE "track-02.bin" BINARY',
        fileName: "track-02.bin",
        groupId: "disc-1",
        id: "disc-1-track-2",
        kind: "track",
        order: 1,
        size: 300,
      },
    ];
    const stageInput = vi.fn<NonNullable<LocalApplyPatchFormSessionOptions["stageInput"]>>(
      async (_snapshot, handlers) => {
        handlers.onPrepared?.(prepared);
        await stagingBlocked;
        return prepared;
      },
    );
    const { result } = renderSession({
      inputs: [source("disc.cue"), source("track-01.bin"), source("track-02.bin")],
      patches: [],
      stageInput,
    });

    await waitFor(() => expect(stageInput).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.localUiController.getState().romInputs).toHaveLength(2));
    const rows = result.current.localUiController.getState().romInputs;
    expect(rows.map((row) => row.groupId)).toEqual(["disc-1", "disc-1"]);
    expect(rows.every((row) => !!row.progress)).toBe(true);

    await act(async () => finishStaging());
  });

  it("validates once when input and patches finish staging together", async () => {
    const validatePatches = vi.fn(async () => []);
    const stageInput = vi.fn(async () => [{ fileName: "rom.bin", id: "rom", order: 0, size: 1024 }]);
    const stagePatches = vi.fn(async () => [{ fileName: "a.ips", id: "patch", order: 0, size: 1024 }]);
    renderSession({
      patches: [source("a.ips")],
      stageInput,
      stagePatches,
      validatePatches,
    } as Partial<LocalApplyPatchFormSessionOptions>);

    await waitFor(() => expect(stageInput).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(1));
  });

  it("validates the expanded patch leaves without restaging the archive", async () => {
    const archive = source("patches.zip");
    const leaves = [source("a.ips"), source("b.ips")];
    const validatePatches = vi.fn(async () => []);
    const stageInput = vi.fn(async () => [{ fileName: "rom.bin", id: "rom", order: 0, size: 1024 }]);
    const stagePatches = vi.fn(async (snapshot, handlers) => {
      if (snapshot.patches[0] === archive) {
        handlers.onImplicitPatches?.(leaves, [
          { fileName: "a.ips", id: "patch-a", order: 0, size: 1024 },
          { fileName: "b.ips", id: "patch-b", order: 1, size: 1024 },
        ]);
      }
      return snapshot.patches.map((_, index) => ({
        fileName: index ? "b.ips" : "a.ips",
        id: `patch-${index}`,
        order: index,
        size: 1024,
      }));
    });
    const { options, rerender } = renderSession({
      patches: [archive],
      stageInput,
      stagePatches,
      validatePatches,
    } as Partial<LocalApplyPatchFormSessionOptions>);

    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    expect(validatePatches).not.toHaveBeenCalled();
    rerender({ ...options, patches: leaves });
    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(1));
    expect(validatePatches.mock.calls[0]?.[0].patches).toEqual(leaves);
  });

  it("finishes patch staging after an optional patch changes enablement", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    let finishStage: (infos: Array<{ fileName: string }>) => void = () => undefined;
    const stagePatches = vi.fn(
      (_snapshot, handlers: Parameters<NonNullable<LocalApplyPatchFormSessionOptions["stagePatches"]>>[1]) =>
        new Promise<Array<{ fileName: string }>>((resolve) => {
          handlers.onProgress({ details: { order: 0 }, label: "Reading a.ips", stage: "input" });
          handlers.onProgress({ details: { order: 1 }, label: "Reading b.ips", stage: "input" });
          finishStage = resolve;
        }),
    );
    const validatePatches = vi.fn(async () => patches.map((patch) => ({ fileName: patch.name })));
    const { options, rerender, result } = renderSession({ patches, stagePatches, validatePatches });

    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    expect(result.current.localStackController.getState().items.every((item) => !!item.progress)).toBe(true);
    await act(async () => {
      rerender({ ...options, disabledPatchIds: new Set([getBinarySourceListStableIds(patches)[1]]) });
    });
    await act(async () => finishStage(patches.map((patch) => ({ fileName: patch.name }))));

    await waitFor(() => {
      expect(result.current.localStackController.getState().items.every((item) => item.progress === null)).toBe(true);
      expect(result.current.localOutputController.getState().applyButton.disabled).toBe(false);
    });
    expect(stagePatches).toHaveBeenCalledTimes(1);
    expect(validatePatches).toHaveBeenCalled();
  });

  it.each(["reorder", "remove"])("keeps a patch %s when input ingestion discovers sidecars", async (action) => {
    const patches = [source("a.ips"), source("b.ips")];
    const sidecar = source("sidecar.ips");
    let finishStage = () => undefined;
    const barrier = new Promise<void>((resolve) => {
      finishStage = resolve;
    });
    // Like the real controller, sidecars are only discovered by the first setInput pass.
    let discovered = false;
    const stageInput = vi.fn<NonNullable<LocalApplyPatchFormSessionOptions["stageInput"]>>(
      async (snapshot, handlers) => {
        await barrier;
        if (!discovered) {
          discovered = true;
          handlers.onImplicitPatches?.([...snapshot.patches, sidecar]);
        }
        return [{ fileName: "rom.bin", order: 0 }];
      },
    );
    const { result } = renderSession({ patches: undefined, defaultPatches: patches, stageInput });
    await waitFor(() => expect(stageInput).toHaveBeenCalledTimes(1));
    act(() => {
      if (action === "reorder") result.current.localStackController.reorder(1, 0);
      else result.current.localStackController.removeItem(0);
    });
    await act(async () => finishStage());
    const names = action === "reorder" ? ["b.ips", "a.ips", "sidecar.ips"] : ["b.ips", "sidecar.ips"];
    await waitFor(() =>
      expect(result.current.localStackController.getState().items.map((item) => item.fileName)).toEqual(names),
    );
  });

  it("finishes pending patch staging after the patch order changes", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    let finishStage: (infos: Array<{ fileName: string }>) => void = () => undefined;
    const stagePatches = vi.fn(
      () =>
        new Promise<Array<{ fileName: string }>>((resolve) => {
          finishStage = resolve;
        }),
    );
    const validatePatches = vi.fn(async (snapshot) => snapshot.patches.map((patch) => ({ fileName: patch.name })));
    const { options, rerender, result } = renderSession({ patches, stagePatches, validatePatches });

    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    await act(async () => rerender({ ...options, patches: [...patches].reverse() }));
    await act(async () => finishStage(patches.map((patch) => ({ fileName: patch.name }))));

    await waitFor(() => {
      const items = result.current.localStackController.getState().items;
      expect(items.map((item) => item.fileName)).toEqual(["b.ips", "a.ips"]);
      expect(items.every((item) => item.progress === null)).toBe(true);
      expect(result.current.localOutputController.getState().applyButton.disabled).toBe(false);
    });
    expect(stagePatches).toHaveBeenCalledTimes(1);
    expect(validatePatches.mock.calls.at(-1)?.[0].patches).toEqual([...patches].reverse());
  });

  it("does not restore a removed patch when pending staging finishes", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    let finishStage: (infos: Array<{ fileName: string }>) => void = () => undefined;
    const stagePatches = vi.fn(
      () =>
        new Promise<Array<{ fileName: string }>>((resolve) => {
          finishStage = resolve;
        }),
    );
    const validatePatches = vi.fn(async (snapshot) => snapshot.patches.map((patch) => ({ fileName: patch.name })));
    const { options, rerender, result } = renderSession({ patches, stagePatches, validatePatches });

    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    await act(async () => rerender({ ...options, patches: [patches[1]] }));
    await act(async () => finishStage(patches.map((patch) => ({ fileName: patch.name }))));

    await waitFor(() => {
      expect(result.current.localStackController.getState().items.map((item) => item.fileName)).toEqual(["b.ips"]);
      expect(result.current.localStackController.getState().items[0]?.progress).toBeNull();
      expect(result.current.localOutputController.getState().applyButton.disabled).toBe(false);
    });
    expect(stagePatches).toHaveBeenCalledTimes(1);
    expect(validatePatches.mock.calls.at(-1)?.[0].patches).toEqual([patches[1]]);
  });

  it("runs the workflow, then arms a pending download", async () => {
    const { result, applyPatches, downloadOutput } = renderSession();
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalled();
    await waitFor(() => {
      const output = result.current.localOutputController.getState();
      expect(output.applyButton.label).toBe("Download rom.patched.zip");
      expect(output.pendingDownloadFileName).toBe("rom.patched.zip");
    });
  });

  it("does not offer the download again when the save saved nothing", async () => {
    const downloadOutput = vi.fn(async () => false);
    const { result } = renderSession({ downloadOutput });
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(downloadOutput).toHaveBeenCalled();
    expect(result.current.localOutputController.getState().pendingDownloadSaved).toBe(false);
  });

  // Stands in for the workflow keeping the uncompressed ROM for Test before it compresses.
  const retainRom = () =>
    offerApplyEntry({ core: "snes9x", fileName: "rom.patched.sfc", platform: "snes", sizeBytes: 512 });

  it.each([
    ["before", true],
    ["after", false],
  ])("drops the Test ROM a stopped run kept %s the stop", async (_when, keptBeforeStop) => {
    let stopRun: () => void = () => undefined;
    const applyPatches = vi
      .fn<LocalApplyPatchFormSessionOptions["applyPatches"]>()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            if (keptBeforeStop) retainRom();
            stopRun = () => {
              if (!keptBeforeStop) retainRom();
              reject(Object.assign(new Error("cancelled"), { code: "CANCELLED" }));
            };
          }),
      )
      .mockImplementation(async () => applyResult());
    const { result } = renderSession({ applyPatches });
    let firstRun: Promise<unknown> = Promise.resolve();
    await act(async () => {
      firstRun = Promise.resolve(result.current.localOutputController.runPrimaryAction());
    });
    await act(async () => {
      result.current.localOutputController.cancelPrimaryAction();
      stopRun();
      await firstRun;
    });

    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(2);
    expect(getApplyEntry()).toBeUndefined();
  });

  it("invalidates a completed output without applying when patch enablement changes", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    const initialDisabledPatchIds = new Set<string>();
    const { result, applyPatches, downloadOutput, options, rerender } = renderSession({
      disabledPatchIds: initialDisabledPatchIds,
      patches,
    });

    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(result.current.localOutputController.getState().pendingDownloadFileName).toBe("rom.patched.zip");

    const disabledPatchIds = new Set([getBinarySourceListStableIds(patches)[1]]);
    await act(async () => {
      rerender({ ...options, disabledPatchIds });
    });

    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalledTimes(1);
    expect(result.current.localOutputController.getState().applyButton.label).toBe("Apply & download");

    await act(async () => {
      rerender({ ...options, disabledPatchIds: new Set(getBinarySourceListStableIds(patches)) });
    });
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalledTimes(1);

    await act(async () => {
      rerender({ ...options, disabledPatchIds: new Set<string>() });
    });
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(2);
    expect(downloadOutput).toHaveBeenCalledTimes(2);
  });

  it("queues apply until a patch enablement validation pass settles", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    const initialDisabledPatchIds = new Set<string>();
    let resolveValidation = () => undefined;
    let validationCall = 0;
    const validatePatches = vi.fn(async () => {
      validationCall += 1;
      if (validationCall === 1) return [];
      await new Promise<void>((resolve) => {
        resolveValidation = resolve;
      });
      return [];
    });
    const stagePatches = vi.fn(async (snapshot) =>
      snapshot.patches.map((patch, index) => ({
        fileName: patch.name || `patch-${index + 1}.ips`,
        id: `patch-${index + 1}`,
        order: index,
        size: 1024,
      })),
    );
    const { result, applyPatches, options, rerender } = renderSession({
      defaultSettings: { output: { outputName: "same-weave-output" } },
      disabledPatchIds: initialDisabledPatchIds,
      patches,
      stagePatches,
      validatePatches,
    } as Partial<LocalApplyPatchFormSessionOptions>);

    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(1));
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(1);

    const disabledPatchIds = new Set([getBinarySourceListStableIds(patches)[1]]);
    await act(async () => {
      rerender({ ...options, disabledPatchIds, stagePatches, validatePatches });
    });
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(2));

    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(1);

    await act(async () => resolveValidation());
    await waitFor(() => expect(applyPatches).toHaveBeenCalledTimes(2));
  });

  it("rechecks and retires output for patch reorder, add, remove, and enablement changes", async () => {
    const patches = [source("a.ips"), source("b.ips")];
    const addedPatch = source("c.ips");
    const stagePatches = vi.fn(async (snapshot) =>
      snapshot.patches.map((_, index) => ({
        fileName: `patch-${index + 1}.ips`,
        id: `patch-${index + 1}`,
        order: index,
        size: 1024,
      })),
    );
    const validatePatches = vi.fn(async (snapshot) =>
      snapshot.patches.map((_, index) => ({
        fileName: `patch-${index + 1}.ips`,
        id: `patch-${index + 1}`,
        order: index,
        size: 1024,
      })),
    );
    const { result, applyPatches, downloadOutput, options, rerender } = renderSession({
      patches,
      stagePatches,
      validatePatches,
    } as Partial<LocalApplyPatchFormSessionOptions>);

    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.localOutputController.getState().applyButton.disabled).toBe(false));
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalledTimes(1);

    const reordered = [patches[1], patches[0]];
    await act(async () => {
      rerender({ ...options, patches: reordered, stagePatches, validatePatches });
    });
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(2));
    expect(applyPatches).toHaveBeenCalledTimes(1);
    expect(downloadOutput).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(2);
    expect(downloadOutput).toHaveBeenCalledTimes(2);

    const withAddedPatch = [...reordered, addedPatch];
    await act(async () => {
      rerender({ ...options, patches: withAddedPatch, stagePatches, validatePatches });
    });
    await waitFor(() => expect(stagePatches).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(2);
    expect(downloadOutput).toHaveBeenCalledTimes(2);
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(3);
    expect(downloadOutput).toHaveBeenCalledTimes(3);

    await act(async () => {
      rerender({ ...options, patches: reordered, stagePatches, validatePatches });
    });
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(3);
    expect(downloadOutput).toHaveBeenCalledTimes(3);
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(4);
    expect(downloadOutput).toHaveBeenCalledTimes(4);

    const disabledPatchIds = new Set([getBinarySourceListStableIds(reordered)[0]]);
    await act(async () => {
      rerender({ ...options, disabledPatchIds, patches: reordered, stagePatches, validatePatches });
    });
    await waitFor(() => expect(validatePatches).toHaveBeenCalledTimes(5));
    await waitFor(() => expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull());
    expect(applyPatches).toHaveBeenCalledTimes(4);
    expect(downloadOutput).toHaveBeenCalledTimes(4);
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).toHaveBeenCalledTimes(5);
    expect(downloadOutput).toHaveBeenCalledTimes(5);
  });

  it("does not open Test or report the run when its output is discarded while the download waits", async () => {
    let finishDownload: () => void = () => undefined;
    const downloadOutput = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishDownload = resolve;
        }),
    );
    const onApplyComplete = vi.fn();
    const onSelectView = vi.fn();
    const patches = [source("a.sfc.ips"), source("b.ips")];
    const inputs = [source("rom.sfc")];
    const { result } = renderSession(
      { downloadOutput, inputs, onApplyComplete, onSelectView, patches },
      { postApplyTestBehavior: "auto-show" },
    );
    addEntry({
      artifact: { dispose: async () => undefined, getBlob: async () => new Blob(["x"]) },
      core: "snes9x",
      fileName: "rom.sfc",
      id: "apply-rom",
      sizeBytes: 1,
      source: "apply",
    } as never);

    let run: Promise<void> | undefined;
    act(() => {
      run = Promise.resolve(result.current.localOutputController.runPrimaryAction());
    });
    await waitFor(() => expect(downloadOutput).toHaveBeenCalledOnce());
    // The save dialog is open, and the patch list changes behind it.
    act(() => result.current.localUiController.providePatchInputFiles?.([source("c.ips")]));
    finishDownload();
    await act(async () => run);

    expect(getEmulatorSessionState().entries).toEqual([]);
    expect(onSelectView).not.toHaveBeenCalled();
    expect(onApplyComplete).not.toHaveBeenCalled();
    expect(result.current.localOutputController.getState().pendingDownloadFileName).toBeNull();
  });

  describe("the automatic open after a run", () => {
    /** The Emulator already holds this run's result, so opening it only takes a switch. */
    const renderRun = (overrides: Partial<LocalApplyPatchFormSessionOptions> = {}) => {
      let finishApply: () => void = () => undefined;
      const applyPatches = vi.fn(
        () =>
          new Promise<ApplyWorkflowResult>((resolve) => {
            const result = applyResult();
            finishApply = () => resolve({ ...result, output: { ...result.output, fileName: "rom.sfc" } });
          }),
      );
      const onSelectView = vi.fn();
      addEntry({ core: "snes9x", fileName: "rom.sfc", id: "result", sizeBytes: 1, source: "apply" } as never);
      onTestFinished(() => disposeEntry("result"));
      const { result } = renderSession(
        { applyPatches, inputs: [source("rom.sfc")], onSelectView, ...overrides },
        { postApplyDownloadBehavior: "show", postApplyTestBehavior: "auto-show" },
      );
      const press = () => act(async () => void result.current.localOutputController.runPrimaryAction());
      const finish = async () => {
        await waitFor(() => expect(applyPatches).toHaveBeenCalledOnce());
        await act(async () => finishApply());
        await waitFor(() =>
          expect(result.current.localOutputController.getState().pendingDownloadFileName).toBe("rom.sfc"),
        );
      };
      return { applyPatches, finish, onSelectView, press };
    };

    it("replaces a game asked for before the Apply click", async () => {
      startOpenRequest();
      const { finish, onSelectView, press } = renderRun();
      await press();
      await finish();
      expect(onSelectView).toHaveBeenCalledExactlyOnceWith("test");
    });

    it("leaves a game asked for while the run works", async () => {
      const { finish, onSelectView, press } = renderRun();
      await press();
      const isNewest = startOpenRequest();
      await finish();
      expect(onSelectView).not.toHaveBeenCalled();
      expect(isNewest()).toBe(true);
    });

    it("leaves a game asked for while the click waits for the patches", async () => {
      let finishCheck: () => void = () => undefined;
      const stagePatches = vi.fn(async (snapshot) =>
        snapshot.patches.map((patch: { name: string }, order: number) => ({
          fileName: patch.name,
          id: patch.name,
          order,
          size: 1024,
        })),
      );
      const validatePatches = vi.fn(() => new Promise<never[]>((resolve) => (finishCheck = () => resolve([]))));
      const { applyPatches, finish, onSelectView, press } = renderRun({
        patches: [source("a.ips"), source("b.ips")],
        stagePatches,
        validatePatches,
      } as Partial<LocalApplyPatchFormSessionOptions>);
      await waitFor(() => expect(validatePatches).toHaveBeenCalledOnce());
      await press();
      expect(applyPatches).not.toHaveBeenCalled();
      const isNewest = startOpenRequest();
      await act(async () => finishCheck());
      await finish();
      expect(onSelectView).not.toHaveBeenCalled();
      expect(isNewest()).toBe(true);
    });
  });

  it("starts only one workflow for concurrent run requests", async () => {
    let finishApply = (_result: ApplyWorkflowResult) => undefined;
    const applyPatches = vi.fn(
      () =>
        new Promise<ApplyWorkflowResult>((resolve) => {
          finishApply = resolve;
        }),
    );
    const { result } = renderSession({ applyPatches });
    let runs: Array<Promise<void>> = [];

    act(() => {
      runs = [
        result.current.localOutputController.runPrimaryAction(),
        result.current.localOutputController.runPrimaryAction(),
      ];
    });
    await waitFor(() => expect(applyPatches).toHaveBeenCalledTimes(1));

    await act(async () => {
      finishApply(applyResult());
      await Promise.all(runs);
    });
  });

  it("does not start a run when the form is not ready", async () => {
    const { result, applyPatches } = renderSession({ applyReady: false });
    await act(async () => {
      await result.current.localOutputController.runPrimaryAction();
    });
    expect(applyPatches).not.toHaveBeenCalled();
  });
});
