// @vitest-environment happy-dom
/** Replacing or removing the ROM on Apply: the real form over the real workflow, with fake file preparation. */
import { act, fireEvent, getByRole, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyIdentifyDeployment } from "./empty-identify-deployment.ts";

const mocks = vi.hoisted(() => ({
  prepareInputAssets: vi.fn(),
  prepareInputFile: vi.fn(),
  runApplyWorkflow: vi.fn(),
  saveOutput: vi.fn(async (_output: { fileName: string }) => undefined),
}));
vi.mock("../../src/platform/browser/identify-packs.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/platform/browser/identify-packs.ts")>()),
  loadIdentifyIndexAndCatalog: vi.fn(async () => emptyIdentifyDeployment),
}));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: async () => undefined,
}));
vi.mock("../../src/lib/apply/workflow.ts", () => ({ runApplyWorkflow: mocks.runApplyWorkflow }));
vi.mock("../../src/lib/input/input-preparation-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/input/input-preparation-service.ts")>()),
  prepareInputAssets: mocks.prepareInputAssets,
  prepareInputFile: mocks.prepareInputFile,
}));
vi.mock("../../src/lib/apply/patch-apply-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/apply/patch-apply-service.ts")>()),
  getPatchProbeRequirements: () => ({ format: "IPS" }),
  parsePatchForApply: async () => ({ format: "IPS" }),
}));
const validatePatch = vi.fn(async ({ patches }: { patches: unknown[] }) => ({
  message: "ok",
  perPatch: patches.map((_, index) => ({ index, status: "valid" })),
  status: "valid",
}));
const workflows: unknown[] = [];
vi.mock("../../src/platform/browser/browser-api.ts", async () => {
  const { ApplyWorkflowController } = await import("../../src/lib/workflow/apply-workflow-controller.ts");
  return {
    ApplyWorkflow: class extends ApplyWorkflowController<File, unknown> {
      constructor(options: never) {
        super(
          {
            name: "browser",
            patch: { validatePatch },
            publicOutput: { getSize: () => 8, getStorage: () => "memory", saveAs: mocks.saveOutput },
            workerIo: {},
          } as never,
          options,
        );
        workflows.push(this);
      }
    },
  };
});

const { RomWeaverError } = await import("../../src/lib/errors.ts");
const { ApplyPatchForm } = await import("../../src/public/react/apply-patch-form.tsx");
const { RomWeaverSettingsProvider } = await import("../../src/public/react/settings-context.tsx");

const file = (name: string, body = name) => new File([body], name, { lastModified: 1_700_000_000_000 });
/** A busy machine can take longer than the 1 s default of `vi.waitFor`. */
const WAIT = { timeout: 10_000 };
const settleForm = () =>
  act(async () => {
    await vi.runAllTimersAsync();
  });
const prepared = (fileName: string) => ({
  _sourceRef: { fileName, size: 8, source: `/work/${fileName}` },
  checksums: { crc32: "00000000", md5: "0".repeat(32), sha1: "0".repeat(40) },
  fileName,
  fileSize: 8,
});
const drop = async (container: HTMLElement, files: File[]) => {
  const picker = container.querySelector("#rom-weaver-input-file-unified") as HTMLInputElement;
  await act(async () => {
    Object.defineProperty(picker, "files", { configurable: true, value: files });
    fireEvent.change(picker);
  });
};
const applyButton = (container: HTMLElement) =>
  container.querySelector("#rom-weaver-button-apply") as HTMLButtonElement;
const romList = (container: HTMLElement) => container.querySelector("#rom-weaver-list-input-stack")?.textContent ?? "";
const removeRom = async (container: HTMLElement) => {
  const button = container.querySelector('button[aria-label="Remove ROM"]') as HTMLButtonElement;
  await act(async () => fireEvent.click(button));
};
/** Never settles on its own, like an engine run that hung; only the signal ends it. */
const untilAborted = (signal: AbortSignal | undefined) =>
  new Promise<never>((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new RomWeaverError("CANCELLED", "cancelled")), { once: true });
  });

const renderForm = (props: Parameters<typeof ApplyPatchForm>[0] = {}) =>
  render(
    <RomWeaverSettingsProvider settings={{ postApplyDownloadBehavior: "auto-show", postApplyTestBehavior: "hide" }}>
      <ApplyPatchForm {...props} />
    </RomWeaverSettingsProvider>,
  );

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  mocks.runApplyWorkflow.mockReset();
  mocks.runApplyWorkflow.mockResolvedValue({
    inputs: [{ fileName: "rom.sfc", size: 8 }],
    outputs: [{ dispose: async () => undefined, fileName: "patched.sfc", size: 8 }],
    patches: [],
  });
  mocks.prepareInputAssets.mockImplementation(async (input: File | File[]) => {
    const name = (Array.isArray(input) ? input[0] : input)?.name ?? "rom.sfc";
    return [{ file: prepared(name), fileName: name, id: `asset-${name}`, kind: "rom", patchable: true, size: 8 }];
  });
  mocks.prepareInputFile.mockImplementation(async (patch: File) => ({
    file: prepared(patch.name),
    parentCompressions: [],
    sourceSize: 8,
    wasDecompressed: false,
  }));
});

const outputOf = (name: string) => ({
  inputs: [{ fileName: name, size: 8 }],
  outputs: [{ dispose: async () => undefined, fileName: `patched-${name}`, size: 8 }],
  patches: [],
});
const { saveOutput } = mocks;

/** Drop a ROM and a patch, press Apply, and leave the run open until its signal aborts. */
const startRun = async (container: HTMLElement) => {
  await drop(container, [file("old.sfc")]);
  await drop(container, [file("one.ips")]);
  await vi.waitFor(() => expect(applyButton(container)?.disabled).toBe(false), WAIT);
  await settleForm();
  let finish!: () => void;
  mocks.runApplyWorkflow.mockImplementationOnce(
    (request: { options?: { signal?: AbortSignal } }) =>
      new Promise((resolve, reject) => {
        finish = () => resolve(outputOf("old.sfc"));
        void untilAborted(request.options?.signal).catch(reject);
      }),
  );
  await act(async () => fireEvent.click(applyButton(container)));
  await vi.waitFor(() => expect(mocks.runApplyWorkflow).toHaveBeenCalledTimes(1), WAIT);
  return { finish: () => act(async () => finish()), signal: mocks.runApplyWorkflow.mock.calls[0]?.[0].options.signal };
};

describe("cancelling Apply while it prepares its files", () => {
  beforeEach(() => saveOutput.mockClear());

  /** Switch the second patch off and press Apply. That stages the first one again. Leave that load open. */
  const startPreparing = async (container: HTMLElement) => {
    await drop(container, [file("rom.sfc"), file("one.ips"), file("two.ips")]);
    await vi.waitFor(() => expect(applyButton(container)?.disabled).toBe(false), WAIT);
    await settleForm();
    const toggles = () =>
      container.querySelectorAll<HTMLInputElement>("#rom-weaver-row-patch-stack .patch-enable input");
    expect(toggles()).toHaveLength(2);
    validatePatch.mockClear();
    await act(async () => fireEvent.click(toggles()[1] as HTMLElement));
    await vi.waitFor(() => expect(validatePatch).toHaveBeenCalled(), WAIT);
    await settleForm();
    const signals: Array<AbortSignal | undefined> = [];
    mocks.prepareInputFile.mockClear();
    mocks.prepareInputFile.mockImplementationOnce((_patch: File, _role: string, options: { signal?: AbortSignal }) => {
      signals.push(options.signal);
      return untilAborted(options.signal);
    });
    await act(async () => fireEvent.click(applyButton(container)));
    await vi.waitFor(() => expect(signals).toHaveLength(1), WAIT);
    return { signals, toggles };
  };
  const cancel = async (container: HTMLElement) => {
    await act(async () => fireEvent.click(getByRole(container, "button", { name: /cancel/i })));
    await settleForm();
  };

  it.each([1, 2])("stops at once, and the next Apply runs with %s patches", async (patchCount) => {
    const { container } = renderForm();
    const { signals, toggles } = await startPreparing(container);
    await cancel(container);
    expect(signals[0]?.aborted).toBe(true);
    expect(mocks.runApplyWorkflow).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/cancelled/i);
    if (patchCount === 2) await act(async () => fireEvent.click(toggles()[1] as HTMLElement));
    await settleForm();
    expect(applyButton(container).disabled).toBe(false);
    await act(async () => fireEvent.click(applyButton(container)));
    await vi.waitFor(() => expect(saveOutput).toHaveBeenCalledTimes(1), WAIT);
    expect(mocks.runApplyWorkflow.mock.calls[0]?.[0].patches).toHaveLength(patchCount);
    expect(container.textContent).not.toContain("Waiting for other actions");
  });
});

describe("switching a patch on and off", () => {
  it("runs one more check after quick clicks, not one for each click", async () => {
    const { container } = renderForm();
    const check = validatePatch.getMockImplementation() as NonNullable<
      ReturnType<typeof validatePatch.getMockImplementation>
    >;
    const checked: number[] = [];
    let release!: () => void;
    let released = Promise.resolve();
    // An IPS patch has no ROM checksum. Its check gets no verdict and is never reused.
    validatePatch.mockImplementation(async ({ patches }) => {
      checked.push(patches.length);
      await released;
      return { message: "not provable", perPatch: [], status: "mixed" };
    });
    await drop(container, [file("rom.sfc"), file("one.ips"), file("two.ips")]);
    await vi.waitFor(() => expect(applyButton(container)?.disabled).toBe(false), WAIT);
    await settleForm();
    checked.length = 0;
    released = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Off, On, Off, On. The first click's check is still running when the others arrive.
    for (let click = 0; click < 4; click += 1) {
      const toggle = container.querySelectorAll("#rom-weaver-row-patch-stack .patch-enable input")[1];
      await act(async () => fireEvent.click(toggle as HTMLElement));
      await settleForm();
    }
    expect(checked).toEqual([1]);
    release();
    await settleForm();
    validatePatch.mockImplementation(check);
    expect(checked).toEqual([1, 2]);
    expect(applyButton(container).disabled).toBe(false);
    expect(container.textContent).not.toContain("Verifying");
  });
});

describe("replacing or removing the ROM on Apply", () => {
  beforeEach(() => saveOutput.mockClear());

  it("cancels the run when the ROM is removed, so its output never downloads", async () => {
    const { container } = renderForm();
    const run = await startRun(container);
    await removeRom(container);
    await settleForm();
    expect(run.signal.aborted).toBe(true);
    await run.finish();
    await settleForm();
    expect(saveOutput).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/cancelled/i);
  });

  it("cancels the run when another ROM is dropped, and the new ROM can be applied", async () => {
    const { container } = renderForm();
    const run = await startRun(container);
    await drop(container, [file("new.sfc", "different")]);
    await settleForm();
    expect(run.signal.aborted).toBe(true);
    expect(saveOutput).not.toHaveBeenCalled();
    expect(romList(container)).toContain("new.sfc");
    mocks.runApplyWorkflow.mockResolvedValueOnce(outputOf("new.sfc"));
    await vi.waitFor(() => expect(applyButton(container).disabled).toBe(false), WAIT);
    await act(async () => fireEvent.click(applyButton(container)));
    await vi.waitFor(
      () => expect(saveOutput.mock.calls.map(([output]) => output.fileName)).toEqual(["patched-new.sfc"]),
      WAIT,
    );
  });

  it.each(["replaced", "removed"])(
    "stops loading a %s ROM that never finishes, and loads the next one",
    async (how) => {
      const { container } = renderForm();
      const load = mocks.prepareInputAssets.getMockImplementation();
      const signals: Array<AbortSignal | undefined> = [];
      mocks.prepareInputAssets.mockImplementation(
        (input: File, options: { signal?: AbortSignal }, ...rest: unknown[]) => {
          if (input.name !== "stuck.zip") return load?.(input, options, ...rest);
          signals.push(options.signal);
          options.signal?.throwIfAborted();
          return untilAborted(options.signal);
        },
      );
      await drop(container, [file("stuck.zip"), file("one.ips")]);
      await vi.waitFor(() => expect(signals).toHaveLength(1), WAIT);
      if (how === "removed") {
        await removeRom(container);
        await settleForm();
      }
      await drop(container, [file("good.sfc", "different")]);
      await vi.waitFor(() => expect(applyButton(container)?.disabled).toBe(false), WAIT);
      await settleForm();
      expect(signals[0]?.aborted).toBe(true);
      expect(romList(container)).toContain("good.sfc");
      // The patch dropped with the stuck ROM stays loaded and shows no error of its own.
      expect(container.querySelectorAll("#rom-weaver-row-patch-stack .patch-enable input")).toHaveLength(1);
      expect(container.textContent).not.toMatch(/cancelled/i);
      mocks.runApplyWorkflow.mockResolvedValueOnce(outputOf("good.sfc"));
      await act(async () => fireEvent.click(applyButton(container)));
      await vi.waitFor(() => expect(saveOutput).toHaveBeenCalledTimes(1), WAIT);
    },
  );

  it("loads a ROM that is added back before its cancelled load has stopped", async () => {
    const { container } = renderForm();
    const load = mocks.prepareInputAssets.getMockImplementation();
    const signals: Array<AbortSignal | undefined> = [];
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    mocks.prepareInputAssets.mockImplementation(
      (input: File, options: { signal?: AbortSignal }, ...rest: unknown[]) => {
        signals.push(options.signal);
        if (signals.length > 1) return load?.(input, options, ...rest);
        // The engine takes a moment to stop, so the cancel arrives after the ROM is back.
        return untilAborted(options.signal).catch(async (error) => {
          await stopped;
          throw error;
        });
      },
    );
    await drop(container, [file("same.sfc"), file("one.ips")]);
    await vi.waitFor(() => expect(signals).toHaveLength(1), WAIT);
    await removeRom(container);
    await vi.waitFor(() => expect(signals[0]?.aborted).toBe(true), WAIT);
    await drop(container, [file("same.sfc")]);
    stop();
    await settleForm();
    await vi.waitFor(() => expect(applyButton(container)?.disabled).toBe(false), WAIT);
    expect(romList(container)).toContain("same.sfc");
    expect(container.textContent).not.toMatch(/cancelled/i);
  });
});

describe("adding the same ROM again on Apply", () => {
  beforeEach(() => saveOutput.mockClear());

  it.each(["after it has loaded", "while it still loads"])(
    "keeps the first load when Apply is pressed %s",
    async (when) => {
      const { container } = renderForm();
      const load = mocks.prepareInputAssets.getMockImplementation();
      let finishLoad!: () => void;
      const loading = new Promise<void>((resolve) => {
        finishLoad = resolve;
      });
      mocks.prepareInputAssets.mockClear();
      mocks.prepareInputAssets.mockImplementation(async (...args: unknown[]) => {
        await loading;
        return load?.(...args);
      });
      const pressApply = () => act(async () => fireEvent.click(applyButton(container)));
      await drop(container, [file("rom.sfc"), file("one.ips")]);
      await vi.waitFor(() => expect(mocks.prepareInputAssets).toHaveBeenCalledTimes(1), WAIT);
      await drop(container, [file("rom.sfc")]);
      await settleForm();
      if (when === "while it still loads") await pressApply();
      expect(saveOutput).not.toHaveBeenCalled();
      await act(async () => finishLoad());
      await settleForm();
      if (when === "after it has loaded") await pressApply();
      await vi.waitFor(() => expect(saveOutput).toHaveBeenCalledTimes(1), WAIT);
      expect(mocks.prepareInputAssets).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain("Waiting for other actions");
    },
  );

  it("keeps the failed check of a patch made for another ROM", async () => {
    validatePatch.mockImplementation(async () => ({
      message: "checked",
      perPatch: [{ index: 0, status: "failed" }],
      status: "mixed",
    }));
    const { container } = renderForm();
    const patchList = () => container.querySelector("#rom-weaver-list-patch-stack")?.textContent;
    await drop(container, [file("rom.sfc"), file("one.ips")]);
    await vi.waitFor(() => expect(patchList()).toContain("Checks failed"), WAIT);
    await drop(container, [file("rom.sfc")]);
    await settleForm();
    expect(patchList()).toContain("Checks failed");
  });
});

describe("leaving Apply while a load is queued", () => {
  it("does not load the queued files, or make a workflow that nothing disposes", async () => {
    const { container, unmount } = renderForm();
    const load = mocks.prepareInputAssets.getMockImplementation();
    const roms: string[] = [];
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    mocks.prepareInputAssets.mockImplementation(
      (input: File, options: { signal?: AbortSignal }, ...rest: unknown[]) => {
        roms.push(input.name);
        options.signal?.throwIfAborted();
        if (input.name !== "slow.zip") return load?.(input, options, ...rest);
        // The engine takes a moment to stop. The next files are still queued when the form goes away.
        return untilAborted(options.signal).catch(async (error) => {
          await stopped;
          throw error;
        });
      },
    );
    mocks.prepareInputFile.mockClear();
    workflows.length = 0;
    await drop(container, [file("slow.zip")]);
    await vi.waitFor(() => expect(roms).toContain("slow.zip"), WAIT);
    await drop(container, [file("next.sfc", "different"), file("next.ips")]);
    await settleForm();
    unmount();
    stop();
    await settleForm();
    expect(roms).not.toContain("next.sfc");
    expect(mocks.prepareInputFile).not.toHaveBeenCalled();
    expect(workflows).toHaveLength(1);
  });
});
