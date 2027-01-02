// @vitest-environment happy-dom
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreatePatchForm } from "../../src/public/react/create-patch-form.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { TrimPatchForm } from "../../src/public/react/trim-form.tsx";
import { PpfUndoForm } from "../../src/webapp/components/ppf-undo-form.tsx";
import { recordRunSteps } from "./run-steps.ts";

const mocks = vi.hoisted(() => ({
  ingest: vi.fn(),
  keptBytes: 0,
  progress: undefined as ((event: object) => void) | undefined,
  loading: undefined as Promise<void> | undefined,
  run: vi.fn(),
  saveAs: vi.fn(),
}));
vi.mock("../../src/public/react/apply-patch-form.tsx", () => ({ ApplyPatchForm: () => null }));
vi.mock("../../src/storage/browser/kept-roms.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listKeptRoms: async () => (mocks.keptBytes ? [{ size: mocks.keptBytes, status: "ready" }] : []),
}));
vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { ingest: { run: mocks.ingest } },
}));
vi.mock("../../src/platform/browser/browser-api.ts", () => ({ undoPpf: mocks.run }));

const STORAGE_FULL = "No space left on device";
const readySource = (file: File) => ({
  candidates: [],
  fileName: file.name,
  id: file.name,
  parentCompressions: [],
  selectedCandidateId: "rom",
  size: 3,
  status: "ready",
  warnings: [],
});

/** A fake create or trim workflow. ROMs load when `mocks.loading` ends, and runs use `mocks.run`. */
class FakeWorkflow {
  id = "fake-workflow";
  private readonly sources = new Map<string, ReturnType<typeof readySource>>();
  private readonly stage = async (role: string, source: File | File[]) => {
    const file = Array.isArray(source) ? source[0] : source;
    await mocks.loading;
    if (file) this.sources.set(role, readySource(file));
  };
  abort = () => undefined;
  dispose = async () => undefined;
  getInput = () => this.sources.get("input") ?? null;
  getModified = () => this.sources.get("modified") ?? null;
  getOriginal = () => this.sources.get("original") ?? null;
  off = () => undefined;
  on = (_type: string, listener: (event: object) => void) => {
    mocks.progress = listener;
  };
  run = async () => ({ output: await mocks.run() });
  setInput = (source: File) => this.stage("input", source);
  setMode = async () => undefined;
  setModified = (source: File) => this.stage("modified", source);
  setOriginal = (source: File) => this.stage("original", source);
  setOutputFormat = async () => undefined;
  setOutputName = async () => undefined;
  setPatchType = async () => undefined;
  setSettings = async () => undefined;
}

const drop = (...names: string[]) => ({ files: names.map((name) => new File([name], name)), id: 1 });
const getCreatePatchFormatCandidates = async () => ({ defaultFormat: "bps", formats: ["bps"] });
const FORMS: [name: string, runLabel: RegExp, form: ReactElement][] = [
  [
    "Create",
    /Create & download/,
    <CreatePatchForm
      key="create"
      {...({
        createWorkflow: FakeWorkflow,
        getCreatePatchFormatCandidates,
        pageDrop: drop("one.gba", "two.gba"),
      } as never)}
    />,
  ],
  [
    "Trim",
    /Trim & download/,
    <TrimPatchForm key="trim" {...({ pageDrop: drop("one.gba"), trimWorkflow: FakeWorkflow } as never)} />,
  ],
  [
    "PPF Undo",
    /Restore original ROM/,
    <PpfUndoForm key="ppf-undo" onSessionChange={() => undefined} pageDrop={drop("a.bin", "fix.ppf")} />,
  ],
];

const makeOutput = () => ({ dispose: async () => undefined, fileName: "result.bin", saveAs: mocks.saveAs, size: 3 });

const renderReady = async (runLabel: RegExp, form: ReactElement) => {
  const view = render(
    <RomWeaverSettingsProvider settings={{ defaultCompression: "none" } as never}>{form}</RomWeaverSettingsProvider>,
  );
  const button = async (name: RegExp) => {
    const found = (await view.findByRole("button", { name })) as HTMLButtonElement;
    await waitFor(() => expect(found.disabled).toBe(false));
    return found;
  };
  const press = async (name: RegExp) => {
    const found = await button(name);
    await act(async () => fireEvent.click(found));
  };
  await button(runLabel);
  await waitFor(() => expect(view.queryByRole("progressbar")).toBeNull());
  return { alert: () => view.queryByRole("alert"), press, view };
};

/** Delete the kept ROMs, as the error suggests, which is what offers "Try again". */
const freeStorage = async (alert: HTMLElement) => {
  await within(alert).findByRole("button", { name: /storage/i });
  mocks.keptBytes = 0;
  await act(async () => window.dispatchEvent(new Event("rom-weaver-kept-roms-changed")));
  return within(alert).findByRole("button", { name: "Try again" });
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.keptBytes = 100;
  mocks.loading = undefined;
  mocks.saveAs.mockResolvedValue(undefined);
  mocks.ingest.mockImplementation(async ({ fileName }: { fileName: string }) => ({
    outputs: [],
    patchOutputs: [],
    result: fileName.endsWith(".ppf")
      ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
      : { assets: [{ fileName }], patches: [] },
  }));
});

describe.each(FORMS)("%s after a failed run", (_name, runLabel, form) => {
  it("runs again from Try again once storage is freed", async () => {
    mocks.run.mockRejectedValueOnce(new Error(STORAGE_FULL)).mockResolvedValueOnce(makeOutput());
    const { alert, press } = await renderReady(runLabel, form);
    await press(runLabel);
    await waitFor(() => expect(alert()?.textContent).toContain(STORAGE_FULL));
    const tryAgain = await freeStorage(alert() as HTMLElement);
    await act(async () => fireEvent.click(tryAgain));
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledOnce());
    expect(mocks.run).toHaveBeenCalledTimes(2);
    expect(alert()).toBeNull();
  });

  it("logs the run as failed", async () => {
    mocks.run.mockRejectedValueOnce(new Error("The engine failed"));
    const { alert, press } = await renderReady(runLabel, form);
    const log = recordRunSteps();
    await press(runLabel);
    await waitFor(() => expect(alert()?.textContent).toContain("The engine failed"));
    await waitFor(() => expect(log.steps.at(-1)).toMatch(/: failed$/));
    log.stop();
  });

  it("runs again from its own button without dismissing the error first", async () => {
    mocks.run.mockRejectedValueOnce(new Error("The engine failed")).mockResolvedValueOnce(makeOutput());
    const { alert, press } = await renderReady(runLabel, form);
    await press(runLabel);
    await waitFor(() => expect(alert()?.textContent).toContain("The engine failed"));
    await press(runLabel);
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledOnce());
    expect(alert()).toBeNull();
  });

  it("downloads the finished file from Try again when only a later download failed", async () => {
    mocks.run.mockResolvedValueOnce(makeOutput());
    const { alert, press } = await renderReady(runLabel, form);
    await press(runLabel);
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledOnce());
    mocks.saveAs.mockRejectedValueOnce(new Error(STORAGE_FULL));
    await press(/^Download/);
    await waitFor(() => expect(alert()?.textContent).toContain(STORAGE_FULL));
    const tryAgain = await freeStorage(alert() as HTMLElement);
    await act(async () => fireEvent.click(tryAgain));
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledTimes(3));
    expect(mocks.run).toHaveBeenCalledOnce();
    expect(alert()).toBeNull();
  });
});

it.each(FORMS.slice(0, 2))(
  "%s runs once when a run queued during loading fails at once",
  async (_name, runLabel, form) => {
    let finishLoading!: () => void;
    mocks.loading = new Promise((resolve) => {
      finishLoading = resolve;
    });
    mocks.run.mockRejectedValue(new Error("The engine failed"));
    const onError = vi.fn();
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" } as never}>
        {cloneElement(form, { onError } as never)}
      </RomWeaverSettingsProvider>,
    );
    const button = await view.findByRole("button", { name: runLabel });
    await act(async () => fireEvent.click(button));
    expect(mocks.run).not.toHaveBeenCalled();
    // Outside act, so React paints on its own schedule, after the run has already failed.
    finishLoading();
    await waitFor(() => expect(view.queryByRole("alert")?.textContent).toContain("The engine failed"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(mocks.run).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
  },
);

describe("Create while the engine sorts the BPS index", () => {
  it("swaps the stalled percentage for an indexing meter and a running clock", async () => {
    mocks.run.mockReturnValue(new Promise(() => undefined));
    const [, runLabel, form] = FORMS[0];
    const { press, view } = await renderReady(runLabel, form);
    await press(runLabel);
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    const report = (label: string, percent: number) =>
      act(async () => mocks.progress?.({ label, percent, role: "worker", stage: "create", workflow: "create" }));
    const panel = () => view.container.querySelector(".runprog") as HTMLElement;
    const meter = () => panel().querySelector(".meter")?.className;
    vi.useFakeTimers();
    try {
      await report("indexing BPS copy candidates", 3);
      expect(panel().textContent).toContain("Indexing patch data");
      expect(panel().textContent).toContain("0:00");
      expect(meter()).toContain("indet");
      await act(async () => vi.advanceTimersByTime(65_000));
      // A later indexing event is the same step, so the clock keeps counting.
      await report("indexing BPS copy candidates", 40);
      expect(panel().textContent).toContain("1:05");
      await report("creating BPS patch", 41);
      expect(panel().textContent).toContain("41%");
      expect(panel().textContent).not.toContain("1:05");
      expect(meter()).not.toContain("indet");
    } finally {
      vi.useRealTimers();
    }
  });
});
