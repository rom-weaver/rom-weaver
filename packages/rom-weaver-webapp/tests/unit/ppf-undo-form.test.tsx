// @vitest-environment happy-dom
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PpfUndoForm } from "../../src/webapp/components/ppf-undo-form.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";

const mocks = vi.hoisted(() => ({ ingest: vi.fn(), undo: vi.fn() }));
vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { ingest: { run: mocks.ingest } },
}));
vi.mock("../../src/platform/browser/browser-api.ts", () => ({ undoPpf: mocks.undo }));
vi.mock("../../src/webapp/compress-service.ts", () => ({ getCompressFormats: async () => ["zip", "7z"] }));

describe("PPF Undo input replacement", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([
    {
      name: "cartridge",
      filename: "game.bin",
      recommendedFormat: undefined,
      discFormat: undefined,
      group: false,
      track: "track.bin",
      formats: ["none", "zip", "7z"],
      noneLabel: ".bin",
    },
    {
      name: "grouped CUE",
      filename: "disc.zip",
      recommendedFormat: undefined,
      discFormat: "CD",
      group: true,
      track: "track.bin",
      formats: ["none", "zip", "7z", "chd"],
      noneLabel: ".bin/.cue",
    },
    {
      name: "grouped CUE with an IMG track",
      filename: "disc.zip",
      recommendedFormat: undefined,
      discFormat: "CD",
      group: true,
      track: "track.img",
      formats: ["none", "zip", "7z", "chd"],
      noneLabel: ".img/.cue",
    },
    {
      name: "plain DVD ISO without a GameCube verdict",
      filename: "dvd.iso",
      recommendedFormat: undefined,
      discFormat: "DVD",
      group: false,
      track: "track.iso",
      formats: ["none", "zip", "7z", "chd"],
      noneLabel: ".iso",
    },
    {
      name: "content-detected GameCube",
      filename: "game.bin",
      recommendedFormat: "rvz",
      discFormat: "DVD",
      group: false,
      track: "track.bin",
      formats: ["none", "zip", "7z", "rvz"],
      noneLabel: ".bin",
    },
  ])(
    "uses ingest metadata and the shared compression policy for $name",
    async ({ filename, recommendedFormat, discFormat, group, track: trackName, formats, noneLabel }) => {
      const source = new File(["sixteenbyteinput!"], filename);
      const stored = (path: string, content: string) => ({
        path,
        fileName: path.split("/").pop(),
        dispose: vi.fn(),
        vfs: { getFile: async () => new File([content], "stored") },
      });
      const sheet = stored("/disc.cue", `FILE "${trackName}" BINARY`);
      const track = stored(`/${trackName}`, "track");
      mocks.ingest.mockResolvedValue({
        result: {
          assets: group
            ? [
                { path: sheet.path, fileName: sheet.fileName, kind: "cue", discGroupId: "disc", discFormat },
                { path: track.path, fileName: track.fileName, kind: "bin", discGroupId: "disc", discFormat },
              ]
            : [{ fileName: filename, recommendedFormat, discFormat }],
          patches: [],
        },
        outputs: group ? [sheet, track] : [],
        patchOutputs: [],
      });
      const view = render(<PpfUndoForm onSessionChange={vi.fn()} />);
      const picker = view.container.querySelector("#ppf-undo-input-picker");
      if (!picker) throw new Error("Missing input picker");
      fireEvent.change(picker, { target: { files: [source] } });
      await waitFor(() => {
        const options = view.container.querySelectorAll("#ppf-undo-output-compression option");
        expect([...options].map((option) => (option as HTMLOptionElement).value)).toEqual(formats);
        expect((options[0] as HTMLOptionElement | undefined)?.text).toBe(noneLabel);
      });
    },
  );

  it("lists the .ppf patch extension and archives as supported inputs", () => {
    const view = render(<PpfUndoForm onSessionChange={vi.fn()} />);
    const groups = [...view.container.querySelectorAll(".info-support p")];
    const extensionsOf = (label: string) =>
      groups.find((group) => group.querySelector("b")?.textContent === label)?.querySelector("span")?.textContent;
    expect(extensionsOf("PPF3 patches")).toBe("ppf");
    expect(extensionsOf("Archives & containers")).toContain("zip");
    view.unmount();
  });

  it("uses a bin extension for an extensionless ROM", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    const output = { fileName: "game-restored.bin", saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "game"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(expect.objectContaining({ outputName: "game-restored.bin" }));
  });

  it("shows a warning the restore reports (for example a ROM that is not the patched ROM)", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    const warning =
      "the input ROM does not match the patched data in 3 PPF record(s); it may not be the ROM this patch produced, so the restored ROM may be wrong";
    mocks.undo.mockImplementation(async ({ onWarning }: { onWarning: (message: string) => void }) => {
      onWarning(warning);
      return { fileName: "game-restored.bin", saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    });
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "game.bin"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await view.findByText(warning)).toBeTruthy();
  });

  it("shows a localized message when a Z3DS output is refused for a non-3DS ROM", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    mocks.undo.mockRejectedValue(
      Object.assign(new Error("validation failed: `/work/game.bin` is not a 3DS image [container.not_3ds]"), {
        code: "COMPRESSION_FAILED",
        details: { engineCode: "container.not_3ds", engineFields: {} },
      }),
    );
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "game.bin"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(
      await view.findByText(
        "Z3DS only stores Nintendo 3DS files, and the input is not one. Choose another output format.",
      ),
    ).toBeTruthy();
  });

  it.each([
    ["restored.bin", "game.bin", "restored.bin"],
    ["Hack v1.2", "game.bin", "Hack v1.2.bin"],
    ["restored.chd", "game.bin", "restored.bin"],
    ["restored.mdf", "game.mdf", "restored.mdf"],
    ["Mario", "Super Mario Bros. 3", "Mario.bin"],
  ])("gives typed name %s the ROM's own extension (%s)", async (typedName, romName, expected) => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    const output = { fileName: expected, saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], romName), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    fireEvent.change(view.getByRole("textbox", { name: "Output filename" }), { target: { value: typedName } });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(expect.objectContaining({ outputName: expected }));
  });

  it("restores a disc sheet to a .cue path whatever known extension is typed", async () => {
    const stored = (path: string, content: string) => ({
      path,
      fileName: path.split("/").pop(),
      dispose: vi.fn(),
      vfs: { getFile: async () => new File([content], "stored") },
    });
    const sheet = stored("/disc.cue", 'FILE "track.bin" BINARY');
    const track = stored("/track.bin", "track");
    mocks.ingest.mockImplementation(async ({ fileName }) =>
      fileName.endsWith(".ppf")
        ? {
            outputs: [],
            patchOutputs: [],
            result: { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] },
          }
        : {
            outputs: [sheet, track],
            patchOutputs: [],
            result: {
              assets: [
                { path: sheet.path, fileName: sheet.fileName, kind: "cue", discGroupId: "disc", discFormat: "CD" },
                { path: track.path, fileName: track.fileName, kind: "bin", discGroupId: "disc", discFormat: "CD" },
              ],
              patches: [],
            },
          },
    );
    const output = { fileName: "restored.cue", saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "disc.zip"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    const nameField = view.getByRole("textbox", { name: "Output filename" });
    fireEvent.change(nameField, { target: { value: "restored.cue" } });
    await waitFor(() => expect(view.container.querySelector(".outname-ext-warn")).toBeNull());
    fireEvent.change(nameField, { target: { value: "restored.bin" } });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(expect.objectContaining({ outputName: "restored.cue" }));
  });

  it("sanitizes the ROM-derived name when the typed name has no usable characters", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    const output = { fileName: "a - b-restored.bin", saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "a:b.bin"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    fireEvent.change(view.getByRole("textbox", { name: "Output filename" }), { target: { value: "?" } });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(expect.objectContaining({ outputName: "a - b-restored.bin" }));
  });

  it("keeps the shared compression default as saved instead of the bare Apply/Create mapping", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".ppf")
        ? { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: true }] }
        : { assets: [{ fileName }], patches: [] },
    }));
    const output = { fileName: "game-restored.zip", saveAs: vi.fn(), dispose: vi.fn(), size: 3 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "zip/special" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    fireEvent.change(picker, { target: { files: [new File(["ROM"], "game.bin"), new File(["PPF"], "valid.ppf")] } });
    const button = await view.findByRole("button", { name: "Restore original ROM" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(
      expect.objectContaining({
        compression: "zip",
        settings: expect.objectContaining({ defaultCompression: "zip/special" }),
      }),
    );
  });

  it("clears a prior patch after invalid replacement, stays disabled after filename editing, and recovers", async () => {
    mocks.ingest.mockImplementation(async ({ fileName }) => ({
      outputs: [],
      patchOutputs: [],
      result: fileName.endsWith(".bin")
        ? { assets: [{ fileName }], patches: [] }
        : { assets: [], patches: [{ fileName, format: "ppf", isValidPatch: fileName !== "invalid.ppf" }] },
    }));
    const output = { fileName: "patched-restored.bin", saveAs: vi.fn(), dispose: vi.fn(), size: 16 };
    mocks.undo.mockResolvedValue(output);
    const view = render(
      <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
        <PpfUndoForm onSessionChange={vi.fn()} />
      </RomWeaverSettingsProvider>,
    );
    const picker = view.container.querySelector("#ppf-undo-input-picker");
    if (!picker) throw new Error("Missing input picker");
    const rom = new File(["ROM"], "patched.bin");
    const valid = new File(["PPF"], "valid.ppf");
    fireEvent.change(picker, { target: { files: [rom, valid] } });
    await waitFor(() =>
      expect((view.getByRole("button", { name: "Restore original ROM" }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.change(picker, { target: { files: [new File(["invalid"], "invalid.ppf")] } });
    await waitFor(() => expect(view.queryByText("valid.ppf")).toBeNull());
    fireEvent.change(view.getByRole("textbox", { name: "Output filename" }), { target: { value: "edited" } });
    expect((view.getByRole("button", { name: "Restore original ROM" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.undo).not.toHaveBeenCalled();
    fireEvent.change(picker, { target: { files: [valid] } });
    await waitFor(() =>
      expect((view.getByRole("button", { name: "Restore original ROM" }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(view.getByRole("button", { name: "Restore original ROM" }));
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo).toHaveBeenCalledWith(
      expect.objectContaining({ patch: valid, rom, outputName: "edited.bin", compression: "none" }),
    );
  });
});

describe("PPF Undo input changes during a restore", () => {
  type Output = { dispose: ReturnType<typeof vi.fn>; fileName: string; saveAs: ReturnType<typeof vi.fn> };
  const extracted = new Map<string, Output>();
  const makeOutput = (fileName: string) => {
    const vfs = { getFile: async () => new Blob([fileName]) };
    return { dispose: vi.fn(), fileName, path: `/${fileName}`, saveAs: vi.fn(async () => undefined), size: 3, vfs };
  };
  const drop = (id: number, ...names: string[]) => ({ files: names.map((name) => new File([name], name)), id });
  const form = (pageDrop: ReturnType<typeof drop>) => (
    <RomWeaverSettingsProvider settings={{ defaultCompression: "none" }}>
      <PpfUndoForm onSessionChange={vi.fn()} pageDrop={pageDrop} />
    </RomWeaverSettingsProvider>
  );
  const disposed = (name: string) => !!extracted.get(name)?.dispose.mock.calls.length;

  beforeEach(() => {
    vi.clearAllMocks();
    extracted.clear();
    // Every input is an archive. So its ROM or patch is a file in browser storage that the restore reads.
    mocks.ingest.mockImplementation(async ({ fileName }: { fileName: string }) => {
      const name = fileName.replace(".zip", "");
      const output = makeOutput(name);
      extracted.set(name, output);
      return name.endsWith(".ppf")
        ? {
            outputs: [],
            patchOutputs: [output],
            result: {
              assets: [],
              patches: [{ fileName: name, format: "ppf", isValidPatch: true, leafPath: output.path }],
            },
          }
        : {
            outputs: [output],
            patchOutputs: [],
            result: { assets: [{ fileName: name, path: output.path }], patches: [] },
          };
    });
  });

  /** Load a.bin and fix.ppf, and press Restore. The restore stays open until the test settles it. */
  const startRestore = async () => {
    let finish!: (output: Output) => void;
    let fail!: (error: Error) => void;
    mocks.undo.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
    );
    const view = render(form(drop(1, "a.bin.zip", "fix.ppf.zip")));
    const pressRestore = async () => {
      const button = await view.findByRole("button", { name: "Restore original ROM" });
      await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(button);
    };
    await pressRestore();
    await waitFor(() => expect(mocks.undo).toHaveBeenCalledOnce());
    return {
      fail: (error: Error) => act(async () => fail(error)),
      finish: (output: Output) => act(async () => finish(output)),
      pressRestore,
      signal: mocks.undo.mock.calls[0]?.[0].signal as AbortSignal,
      view,
    };
  };

  it.each([
    { change: "the ROM is removed", replaced: "a.bin" },
    { change: "the patch is removed", replaced: "fix.ppf" },
    { change: "another ROM takes its place", replaced: "a.bin" },
    { change: "the page is left", replaced: "a.bin" },
  ])("stops when $change, and never delivers the old result", async ({ change, replaced }) => {
    const { finish, signal, view } = await startRestore();
    if (change === "the ROM is removed") fireEvent.click(view.getByLabelText("Remove patched rom"));
    if (change === "the patch is removed") fireEvent.click(view.getByLabelText("Remove ppf patch"));
    if (change === "the page is left") view.unmount();
    if (change === "another ROM takes its place") {
      fireEvent.click(view.getByLabelText("Remove patched rom"));
      view.rerender(form(drop(2, "b.bin.zip")));
      await waitFor(() => expect(view.container.textContent).toContain("b.bin"));
    }
    expect(signal.aborted).toBe(true);
    // The restore can still be reading the old files until it settles.
    expect(disposed(replaced)).toBe(false);

    // A restore that was past the point where it could stop still returns its output.
    const output = makeOutput("a-restored.bin");
    await finish(output);
    await waitFor(() => expect(disposed(replaced)).toBe(true));
    expect(output.saveAs).not.toHaveBeenCalled();
    expect(output.dispose).toHaveBeenCalledOnce();
    expect(view.queryByRole("button", { name: /^Download/ })).toBeNull();
  });

  it("keeps restoring when a file is dropped, and says to add it again", async () => {
    const waitToAdd = "Wait for this to finish, then add the files again.";
    const { finish, signal, view } = await startRestore();
    view.rerender(form(drop(2, "b.bin.zip")));
    await waitFor(() => expect(view.container.textContent).toContain(waitToAdd));
    expect(signal.aborted).toBe(false);
    expect(extracted.has("b.bin")).toBe(false);
    const output = makeOutput("a-restored.bin");
    await finish(output);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(view.container.textContent).not.toContain(waitToAdd);
  });

  it("keeps the loaded files and the restored ROM when the picker is closed", async () => {
    const { finish, view } = await startRestore();
    const output = makeOutput("a-restored.bin");
    await finish(output);
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    mocks.ingest.mockImplementationOnce(async () => {
      const outputs = [makeOutput("one.bin"), makeOutput("two.bin")];
      return {
        outputs,
        patchOutputs: [],
        result: { assets: outputs.map(({ fileName, path }) => ({ fileName, path })), patches: [] },
      };
    });
    view.rerender(form(drop(2, "roms.zip")));
    const picker = await view.findByRole("dialog");
    expect(picker.textContent).toContain("two.bin");
    fireEvent.click(picker.querySelector(".modal-head button") as HTMLElement);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(view.container.textContent).not.toContain("Opening ROM and patch inputs"));
    expect(view.getByText("a.bin")).toBeTruthy();
    expect(view.getByText("fix.ppf")).toBeTruthy();
    expect(view.queryByRole("alert")).toBeNull();
    expect(output.dispose).not.toHaveBeenCalled();
    expect(disposed("a.bin")).toBe(false);
    expect(view.getByRole("button", { name: /^Download a-restored/ })).toBeTruthy();
  });

  it("restores the new ROM after the old restore stops, without an error for the change", async () => {
    const { fail, pressRestore, view } = await startRestore();
    fireEvent.click(view.getByLabelText("Remove patched rom"));
    view.rerender(form(drop(2, "b.bin.zip")));
    await waitFor(() => expect(view.container.textContent).toContain("b.bin"));
    await fail(new Error("Workflow was cancelled"));
    expect(view.container.textContent).not.toContain("Workflow was cancelled");

    const output = makeOutput("b-restored.bin");
    mocks.undo.mockResolvedValueOnce(output);
    await pressRestore();
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledOnce());
    expect(mocks.undo.mock.calls[1]?.[0]).toMatchObject({
      outputName: "b-restored.bin",
      preparedPatch: extracted.get("fix.ppf"),
      preparedRom: extracted.get("b.bin"),
    });
    expect(disposed("b.bin")).toBe(false);
    expect(disposed("fix.ppf")).toBe(false);
  });
});
