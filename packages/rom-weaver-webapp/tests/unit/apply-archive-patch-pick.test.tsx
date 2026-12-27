// @vitest-environment happy-dom
/** Changing the patch list after picking from a patch archive: the real form over the real workflow, with fake file preparation. */
import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyIdentifyDeployment } from "./empty-identify-deployment.ts";

const mocks = vi.hoisted(() => ({
  prepareInputAssets: vi.fn(),
  prepareInputFile: vi.fn(),
  runApplyWorkflow: vi.fn(),
}));
const parentCompressions = [{ fileName: "pack.zip", kind: "zip" }];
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
  // The engine extracts every patch of the archive before it asks which ones to use.
  getPatchLeafFileForSelection: (_request: unknown, candidateId: string) => prepared(candidateId),
  getPatchLeafParentCompressionsForSelection: () => parentCompressions,
  prepareInputAssets: mocks.prepareInputAssets,
  prepareInputFile: mocks.prepareInputFile,
}));
vi.mock("../../src/lib/input/input-preparation-archive.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/input/input-preparation-archive.ts")>()),
  listDroppedArchiveEntryNames: async () => ["one.ips", "two.ips"],
}));
vi.mock("../../src/lib/apply/patch-apply-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/apply/patch-apply-service.ts")>()),
  getPatchProbeRequirements: () => ({ format: "IPS" }),
  parsePatchForApply: async () => ({ format: "IPS" }),
}));
const validatePatch = vi.fn(async () => ({ message: "ok", status: "passed" }));
vi.mock("../../src/platform/browser/browser-api.ts", async () => {
  const { ApplyWorkflowController } = await import("../../src/lib/workflow/apply-workflow-controller.ts");
  return {
    ApplyWorkflow: class extends ApplyWorkflowController<File, unknown> {
      constructor(options: never) {
        super(
          {
            name: "browser",
            patch: { validatePatch },
            publicOutput: { getSize: () => 8, getStorage: () => "memory" },
            workerIo: {},
          } as never,
          options,
        );
      }
    },
  };
});

const { ApplyPatchForm } = await import("../../src/public/react/apply-patch-form.tsx");
const { RomWeaverSettingsProvider } = await import("../../src/public/react/settings-context.tsx");

const file = (name: string) => new File([name], name, { lastModified: 1_700_000_000_000 });
const pause = (ms: number) => act(async () => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const prepared = (fileName: string) => ({
  _file: file(fileName),
  _sourceRef: { fileName, size: 8, source: `/work/${fileName}` },
  checksums: { crc32: "00000000", md5: "0".repeat(32), sha1: "0".repeat(40) },
  fileName,
  fileSize: 8,
});
const drop = async (container: HTMLElement, ...dropped: (string | File)[]) => {
  const picker = container.querySelector('input[id^="rom-weaver-input-file-unified"]') as HTMLInputElement;
  await act(async () => {
    Object.defineProperty(picker, "files", {
      configurable: true,
      value: dropped.map((entry) => (typeof entry === "string" ? file(entry) : entry)),
    });
    fireEvent.change(picker);
  });
};
const press = (container: HTMLElement, id: string) =>
  act(async () => fireEvent.click(container.querySelector(`#rom-weaver-${id}`) as HTMLElement));
const patchNames = (container: HTMLElement) =>
  [...container.querySelectorAll("#rom-weaver-list-patch-stack .nmline[data-file-name]")].map((entry) =>
    entry.getAttribute("data-file-name"),
  );
const waitForPatches = async (container: HTMLElement, names: string[]) => {
  await vi.waitFor(() => expect(patchNames(container)).toEqual(names));
  await pause(400);
  expect(patchNames(container)).toEqual(names);
};
const pick = async (names: string[]) => {
  await vi.waitFor(() => expect(document.querySelector(".select-modal .selconfirm")).not.toBeNull());
  for (const row of document.querySelectorAll(".select-modal .selcheck")) {
    if (!names.some((name) => row.textContent?.includes(name))) continue;
    await act(async () => fireEvent.click(row.querySelector("input[type='checkbox']") as HTMLElement));
  }
  await act(async () => fireEvent.click(document.querySelector(".select-modal .selconfirm") as HTMLElement));
};
const appliedPatchNames = () =>
  mocks.runApplyWorkflow.mock.calls.map(([request]) =>
    request.preparedPatchFiles.map((patch: { fileName: string }) => patch.fileName),
  );
const archiveStagings = () => mocks.prepareInputFile.mock.calls.filter(([source]) => source.name === "pack.zip").length;

const renderForm = (props: Parameters<typeof ApplyPatchForm>[0] = {}) =>
  render(
    <RomWeaverSettingsProvider settings={{ postApplyDownloadBehavior: "show", postApplyTestBehavior: "hide" }}>
      <ApplyPatchForm {...props} />
    </RomWeaverSettingsProvider>,
  ).container;

/** Keep the next ROM loading until the returned function is called. */
const holdRom = async () => {
  const assets = await mocks.prepareInputAssets();
  let finish!: () => void;
  mocks.prepareInputAssets.mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve(assets);
    }),
  );
  return () => act(async () => finish());
};

/** Drop a ROM and `other.ips`, then pick `names` from `pack.zip`. */
const stagePick = async (names: string[]) => {
  const container = renderForm();
  await drop(container, "rom.sfc");
  await drop(container, "other.ips");
  await waitForPatches(container, ["other.ips"]);
  await drop(container, "pack.zip");
  await pick(names);
  await waitForPatches(container, ["other.ips", ...names]);
  return container;
};

beforeEach(() => {
  mocks.prepareInputFile.mockReset();
  mocks.runApplyWorkflow.mockReset();
  mocks.runApplyWorkflow.mockResolvedValue({
    inputs: [{ fileName: "rom.sfc", size: 8 }],
    outputs: [{ dispose: async () => undefined, fileName: "patched.sfc", size: 8 }],
    patches: [],
  });
  mocks.prepareInputAssets.mockImplementation(async () => [
    { file: prepared("rom.sfc"), fileName: "rom.sfc", id: "asset", kind: "rom", patchable: true, size: 8 },
  ]);
  mocks.prepareInputFile.mockImplementation(
    async (source: File, _role: string, options: { onCandidatesFound: (request: unknown) => void }) => {
      if (source.name === "pack.zip") {
        options.onCandidatesFound({
          candidates: ["one.ips", "two.ips"].map((fileName) => ({
            fileName,
            id: fileName,
            kind: "patch",
            patchable: true,
            selectable: true,
            type: "file",
          })),
          multiSelect: true,
          role: "patch",
          sourceName: "pack.zip",
          warnings: [],
        });
        throw Object.assign(new Error("Multiple candidates"), { code: "AMBIGUOUS_SELECTION" });
      }
      return { file: prepared(source.name), parentCompressions: [], sourceSize: 8, wasDecompressed: false };
    },
  );
});

describe.each([
  { names: ["one.ips"], picked: "one patch" },
  { names: ["one.ips", "two.ips"], picked: "two patches" },
])("after picking $picked from a patch archive", ({ names }) => {
  it.each([
    { button: "patch-menu-remove-0", change: "removing", expected: names },
    { button: "patch-move-up-1", change: "reordering", expected: ["one.ips", "other.ips", ...names.slice(1)] },
  ])("$change a patch keeps the picks, and Apply runs", async ({ button, expected }) => {
    const container = await stagePick(names);
    await press(container, button);
    await waitForPatches(container, expected);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([expected]));
    expect(container.textContent).not.toContain("Waiting for other actions");
    expect(container.textContent).not.toMatch(/checks? failed/i);
    // The archive is opened, and asked about, only once.
    expect(archiveStagings()).toBe(1);
  });

  it("adding a patch keeps the picks, and Apply runs", async () => {
    const container = await stagePick(names);
    await drop(container, "last.ips");
    await waitForPatches(container, ["other.ips", ...names, "last.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["other.ips", ...names, "last.ips"]]));
    expect(archiveStagings()).toBe(1);
  });
});

describe("one patch picked from an archive", () => {
  it("is not asked for again when a patch is added while the ROM still loads", async () => {
    const finishRom = await holdRom();
    const container = renderForm();
    // The ROM and the archive MUST load in the same pass, because a later pass waits for the ROM.
    await drop(container, "rom.sfc", "pack.zip");
    await pick(["one.ips"]);
    await drop(container, "last.ips");
    await pause(200);
    await finishRom();
    await waitForPatches(container, ["one.ips", "last.ips"]);
    expect(archiveStagings()).toBe(1);
    await press(container, "patch-move-up-1");
    await waitForPatches(container, ["last.ips", "one.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["last.ips", "one.ips"]]));
  });

  it("is asked for while the ROM still loads, however late the archive is added", async () => {
    const finishRom = await holdRom();
    const container = renderForm();
    await drop(container, "rom.sfc");
    // The ROM's staging pass is running by now, so later patches cannot join it.
    await pause(500);
    await drop(container, "other.ips");
    await pause(300);
    await drop(container, "pack.zip");
    await pick(["one.ips"]);
    await drop(container, "last.ips");
    await pause(300);
    await finishRom();
    await waitForPatches(container, ["other.ips", "one.ips", "last.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["other.ips", "one.ips", "last.ips"]]));
    // Each file is read once, although it was read before its own pass started.
    const read = mocks.prepareInputFile.mock.calls.map(([source]) => source.name);
    expect(read).toEqual(["other.ips", "pack.zip", "last.ips"]);
  });

  it("is dropped when the archive is removed while the ROM still loads", async () => {
    const finishRom = await holdRom();
    const container = renderForm();
    await drop(container, "rom.sfc");
    await pause(500);
    await drop(container, "pack.zip");
    await pick(["one.ips"]);
    await press(container, "patch-menu-remove-0");
    await finishRom();
    await waitForPatches(container, []);
    await drop(container, "pack.zip");
    await pick(["two.ips"]);
    await waitForPatches(container, ["two.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["two.ips"]]));
  });

  it("is not asked for again when the run leaves out another patch", async () => {
    const container = await stagePick(["one.ips"]);
    await act(async () => fireEvent.click(container.querySelector(".patch-enable input") as HTMLElement));
    await pause(400);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["one.ips"]]));
    expect(archiveStagings()).toBe(1);
  });

  it("still applies when a patch added after it is removed", async () => {
    const container = renderForm();
    await drop(container, "rom.sfc");
    await drop(container, "pack.zip");
    await pick(["one.ips"]);
    await waitForPatches(container, ["one.ips"]);
    await drop(container, "last.ips");
    await waitForPatches(container, ["one.ips", "last.ips"]);
    await press(container, "patch-menu-remove-1");
    await waitForPatches(container, ["one.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["one.ips"]]));
    expect(archiveStagings()).toBe(1);
  });

  it("is listed once on Create when a patch is added while a new ROM loads", async () => {
    const container = renderForm({ mode: "create" });
    await drop(container, "rom.sfc");
    // The ROM and the archive MUST load in separate passes.
    await pause(400);
    await drop(container, "pack.zip");
    await pick(["one.ips"]);
    await waitForPatches(container, ["one.ips"]);
    const assets = await mocks.prepareInputAssets();
    let finishRom!: () => void;
    mocks.prepareInputAssets.mockReset();
    mocks.prepareInputAssets.mockReturnValue(
      new Promise((resolve) => {
        finishRom = () => resolve(assets);
      }),
    );
    await drop(container, "new.sfc");
    await vi.waitFor(() => expect(mocks.prepareInputAssets).toHaveBeenCalled());
    await drop(container, "last.ips");
    await pause(200);
    await act(async () => finishRom());
    await waitForPatches(container, ["one.ips", "last.ips"]);
  });

  it("is asked for again when the archive is removed and added again", async () => {
    const container = renderForm();
    const archive = file("pack.zip");
    await drop(container, archive);
    await pick(["one.ips"]);
    await waitForPatches(container, ["one.ips"]);
    await press(container, "patch-menu-remove-0");
    await vi.waitFor(() => expect(patchNames(container)).toEqual([]));
    await drop(container, archive);
    await pick(["two.ips"]);
    await waitForPatches(container, ["two.ips"]);
  });
});

describe("a patch removed before it starts to load", () => {
  it("does not hold up Apply", async () => {
    const container = renderForm();
    await drop(container, "rom.sfc");
    await drop(container, "one.ips");
    await waitForPatches(container, ["one.ips"]);
    await drop(container, "last.ips");
    await press(container, "patch-menu-remove-1");
    expect(patchNames(container)).toEqual(["one.ips"]);
    await press(container, "button-apply");
    await vi.waitFor(() => expect(appliedPatchNames()).toEqual([["one.ips"]]));
  });
});
