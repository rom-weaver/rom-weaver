// @vitest-environment happy-dom
import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverError } from "../../src/lib/errors.ts";
import { CreateWorkflowController } from "../../src/lib/workflow/create-workflow-controller.ts";
import { TrimWorkflowController } from "../../src/lib/workflow/trim-workflow-controller.ts";
import { CreatePatchForm } from "../../src/public/react/create-patch-form.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { TrimPatchForm } from "../../src/public/react/trim-form.tsx";

vi.mock("../../src/public/react/apply-patch-form.tsx", () => ({ ApplyPatchForm: () => null }));

// The real forms over the real controllers. Only the engine calls are fakes: staging answers at once, and
// each run stays open until the test finishes it or its signal aborts. With `slowStop`, an aborted run goes on
// until the test fails it. A ROM named "bad" never loads.
type EngineProgress = (progress: { label: string; percent: number }) => void;
type EngineRun = {
  fail: (error: Error) => void;
  finish: () => void;
  onProgress?: EngineProgress;
  signal?: AbortSignal;
};
type EngineRunInput = { onProgress?: EngineProgress; outputName: string; signal?: AbortSignal };

const cancelled = () => new RomWeaverError("CANCELLED", "Workflow was cancelled");

const createEngine = ({ slowStop = false } = {}) => {
  const runs: EngineRun[] = [];
  const saved: string[] = [];
  const stagedNames: string[] = [];
  const startRun = async ({ onProgress, outputName: fileName, signal }: EngineRunInput) => {
    await new Promise<void>((resolve, reject) => {
      runs.push({ fail: reject, finish: resolve, onProgress, signal });
      if (!slowStop) signal?.addEventListener("abort", () => reject(cancelled()));
    });
    const output = {
      dispose: async () => undefined,
      fileName,
      path: `/work/${fileName}`,
      saveAs: async () => void saved.push(fileName),
      size: 3,
      vfs: { getFile: async () => new File(["out"], fileName) },
    };
    return { output, sizeSummary: { outputSize: 3, rawSize: 3 } };
  };
  const runtime = {
    ingest: {
      run: async ({ fileName }: { fileName: string }) => {
        stagedNames.push(fileName);
        if (fileName.startsWith("bad")) throw new RomWeaverError("ARCHIVE_READ_FAILED", "The ROM is damaged");
        const asset = {
          checksums: { crc32: "c6fb1252", md5: "0".repeat(32), sha1: "0".repeat(40) },
          copiedInPlace: true,
          fileName,
          identification: { matches: [], status: "unknown" },
          sizeBytes: 3,
        };
        return { outputs: [], patchOutputs: [], result: { assets: [asset], isRom: true, patches: [] } };
      },
    },
    patch: {
      createPatch: async (input: EngineRunInput & { format: string }) => ({
        format: input.format,
        ...(await startRun(input)),
      }),
    },
    publicOutput: {
      getBlob: async () => new Blob(["out"]),
      getSize: () => 3,
      getStorage: () => "opfs",
      saveAs: async (output: { fileName: string }) => void saved.push(output.fileName),
    },
    trim: {
      plan: async () => ({ trim: { wouldChange: true } }),
      trim: startRun,
    },
    vfs: {},
    workerIo: { releaseSources: async () => undefined },
  };
  return { runs, runtime, saved, stagedNames };
};

let engine = createEngine();

class EngineTrimWorkflow extends TrimWorkflowController<never, never> {
  constructor(options: never) {
    super(engine.runtime as never, options);
  }
}
class EngineCreateWorkflow extends CreateWorkflowController<never, never> {
  constructor(options: never) {
    super(engine.runtime as never, options);
  }
}

type Settings = { language?: string; logging?: { level: string }; workers?: { threads: number } };

const rom = (name: string) => new File([name.slice(0, 3)], name);
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
const drop = (id: number, ...names: string[]) => ({ files: names.map(rom), id });
const trimForm = (pageDrop: ReturnType<typeof drop>, settings: Settings = {}) => (
  <RomWeaverSettingsProvider settings={{ defaultCompression: "none", ...settings } as never}>
    <TrimPatchForm {...({ pageDrop, trimWorkflow: EngineTrimWorkflow } as never)} />
  </RomWeaverSettingsProvider>
);
const getCreatePatchFormatCandidates = async () => ({ defaultFormat: "bps", formats: ["bps", "ips"] });
const createForm = (pageDrop: ReturnType<typeof drop>, settings: Settings = {}) => (
  <RomWeaverSettingsProvider settings={{ defaultCompression: "none", ...settings } as never}>
    <CreatePatchForm
      {...({ createWorkflow: EngineCreateWorkflow, getCreatePatchFormatCandidates, pageDrop } as never)}
    />
  </RomWeaverSettingsProvider>
);

const FORMS = {
  Create: { drop: drop(1, "one.gba", "two.gba"), element: createForm, runButton: "#patch-builder-button-create" },
  Trim: { drop: drop(1, "one.gba"), element: trimForm, runButton: "#trim-builder-button-run" },
};

const startRun = async (form: (typeof FORMS)[keyof typeof FORMS]) => {
  const view = render(form.element(form.drop));
  const text = () => view.container.textContent?.toLowerCase() || "";
  const pressRun = async () => {
    const button = () => view.container.querySelector<HTMLButtonElement>(form.runButton);
    await vi.waitFor(() => expect(button()?.textContent).toContain("& download"));
    await act(async () => fireEvent.click(button() as HTMLButtonElement));
  };
  await vi.waitFor(() => expect(engine.stagedNames).toHaveLength(form.drop.files.length));
  await vi.waitFor(() => expect(text().match(/bytes 3/g)).toHaveLength(form.drop.files.length));
  await pressRun();
  await vi.waitFor(() => expect(engine.runs).toHaveLength(1));
  return { pressRun, text, view };
};

beforeEach(() => {
  engine = createEngine();
});

describe.each(["Create", "Trim"] as const)("%s: a setting changed during a run", (name) => {
  const form = FORMS[name];

  it("keeps the run and the loaded ROM when the thread count or the log level changes", async () => {
    const { view } = await startRun(form);
    view.rerender(form.element(form.drop, { workers: { threads: 2 } }));
    view.rerender(form.element(form.drop, { logging: { level: "trace" }, workers: { threads: 2 } }));
    await act(async () => undefined);
    expect(engine.runs[0]?.signal?.aborted).toBe(false);
    await act(async () => engine.runs[0]?.finish());
    await vi.waitFor(() => expect(engine.saved).toHaveLength(1));
    expect(engine.stagedNames).toHaveLength(form.drop.files.length);
  });
});

it("Create: loads the ROMs again for a new language only after the run ends", async () => {
  const { view } = await startRun(FORMS.Create);
  view.rerender(createForm(FORMS.Create.drop, { language: "es" }));
  await act(async () => undefined);
  expect(engine.runs[0]?.signal?.aborted).toBe(false);
  expect(engine.stagedNames).toHaveLength(2);
  await act(async () => engine.runs[0]?.finish());
  await vi.waitFor(() => expect(engine.saved).toHaveLength(1));
  await vi.waitFor(() => expect(engine.stagedNames).toHaveLength(4));
});

/** A drop is refused while a run is on, so take the ROM out first. */
const replaceTrimRom = async (view: ReturnType<typeof render>, name: string) => {
  await act(async () => fireEvent.click(view.container.querySelector('[aria-label="Clear ROM"]') as HTMLElement));
  view.rerender(trimForm(drop(2, name)));
};

describe("a ROM replaced or removed during a run", () => {
  it("Trim: a dropped file does not stop the run, and says to add it again", async () => {
    const waitToAdd = "wait for this to finish, then add the files again.";
    const { text, view } = await startRun(FORMS.Trim);
    view.rerender(trimForm(drop(2, "six.gba")));
    await vi.waitFor(() => expect(text()).toContain(waitToAdd));
    expect(engine.runs[0]?.signal?.aborted).toBe(false);
    expect(text()).not.toContain("six.gba");
    await act(async () => engine.runs[0]?.finish());
    await vi.waitFor(() => expect(engine.saved).toHaveLength(1));
    expect(engine.saved[0]).toContain("one");
    await vi.waitFor(() => expect(text()).not.toContain(waitToAdd));
    view.rerender(trimForm(drop(3, "six.gba")));
    await vi.waitFor(() => expect(text()).toContain("six.gba"));
  });

  it("Trim: a new ROM stops the old run without an error, and can be trimmed", async () => {
    const { pressRun, text, view } = await startRun(FORMS.Trim);
    await replaceTrimRom(view, "six.gba");
    await vi.waitFor(() => expect(text()).toContain("six.gba"));
    expect(engine.runs[0]?.signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(text()).toContain("bytes 3"));
    await pressRun();
    await vi.waitFor(() => expect(engine.runs).toHaveLength(2));
    expect(text()).not.toContain("cancelled");
    await act(async () => engine.runs[1]?.finish());
    await vi.waitFor(() => expect(engine.saved).toHaveLength(1));
    expect(engine.saved[0]).toContain("six");
  });

  it("Trim: the old run does not save its file when it finishes as the ROM changes", async () => {
    const { text, view } = await startRun(FORMS.Trim);
    engine.runs[0]?.finish();
    await replaceTrimRom(view, "six.gba");
    await vi.waitFor(() => expect(text()).toContain("six.gba"));
    await vi.waitFor(() => expect(text()).toContain("bytes 3"));
    expect(engine.saved).toEqual([]);
  });

  it.each([
    ["is cancelled", cancelled()],
    ["fails", new Error("The engine failed")],
  ])("Trim: a new ROM that fails to load keeps its error when the old run %s late", async (_end, error) => {
    engine = createEngine({ slowStop: true });
    const { text, view } = await startRun(FORMS.Trim);
    await replaceTrimRom(view, "bad.gba");
    await vi.waitFor(() => expect(text()).toContain("the rom is damaged"));
    await act(async () => engine.runs[0]?.fail(error));
    await settle();
    expect(text()).toContain("the rom is damaged");
    expect(text()).not.toContain("the engine failed");
  });

  it("Trim: the old run's late progress does not show on the new ROM", async () => {
    engine = createEngine({ slowStop: true });
    const { pressRun, text, view } = await startRun(FORMS.Trim);
    await replaceTrimRom(view, "six.gba");
    await vi.waitFor(() => expect(text()).toContain("bytes 3"));
    await act(async () => engine.runs[0]?.onProgress?.({ label: "Old run", percent: 40 }));
    expect(text()).not.toContain("old run");
    await act(async () => engine.runs[0]?.fail(cancelled()));
    await settle();
    expect(text()).not.toContain("old run");
    await pressRun();
    await vi.waitFor(() => expect(engine.runs).toHaveLength(2));
  });

  it.each([
    ["Create", "Clear original ROM"],
    ["Create", "Clear modified ROM"],
    ["Trim", "Clear ROM"],
  ] as const)("%s: %s stops the run without an error", async (name, label) => {
    const { text, view } = await startRun(FORMS[name]);
    await act(async () => fireEvent.click(view.container.querySelector(`[aria-label="${label}"]`) as HTMLElement));
    expect(engine.runs[0]?.signal?.aborted).toBe(true);
    await settle();
    expect(text()).not.toContain("cancelled");
    expect(engine.saved).toEqual([]);
  });
});

describe("Cancel while a ROM is hashed again because its first pass gave no checksums", () => {
  it.each([
    ["Create", () => new CreateWorkflowController<never, never>(engine.runtime as never, {})],
    ["Trim", () => new TrimWorkflowController<never, never>(engine.runtime as never, {})],
  ] as const)("%s: reaches the engine", async (_name, createController) => {
    const signals: (AbortSignal | undefined)[] = [];
    engine.runtime.ingest.run = async ({ signal }: { fileName: string; signal?: AbortSignal }) => {
      signals.push(signal);
      if (signals.length === 1) throw new Error("probe failed");
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(cancelled()));
      });
    };
    const controller = createController();
    const file = rom("one.gba") as never;
    const staging = "setInput" in controller ? controller.setInput(file) : controller.setOriginal(file);
    const result = staging.catch((error: unknown) => error);
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[1]).toBeInstanceOf(AbortSignal);
    controller.abort();
    expect(await result).toMatchObject({ code: "CANCELLED" });
  });
});

it("Create: deletes the finished file of a run that still finishes after a cancel", async () => {
  engine = createEngine({ slowStop: true });
  const dispose = vi.fn(async () => undefined);
  const { createPatch } = engine.runtime.patch;
  engine.runtime.patch.createPatch = async (input) => {
    const result = await createPatch(input);
    return { ...result, output: { ...result.output, dispose } };
  };
  const { text, view } = await startRun(FORMS.Create);
  await act(async () =>
    fireEvent.click(view.container.querySelector('[aria-label="Cancel patch creation"]') as HTMLElement),
  );
  expect(engine.runs[0]?.signal?.aborted).toBe(true);
  expect(dispose).not.toHaveBeenCalled();
  await act(async () => engine.runs[0]?.finish());
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  await settle();
  expect(text()).not.toContain("cancelled");
  expect(engine.saved).toEqual([]);
});
