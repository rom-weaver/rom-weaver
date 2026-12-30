// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getWorkbenchActivity } from "../../../src/lib/activity-store.ts";
import {
  addEntry,
  dismissClosedGameNotice,
  getClosedGameName,
  getEmulatorSessionState,
} from "../../../src/public/react/emulator-session-store.ts";
import { getAgentWorkflow } from "../../../src/webapp/agent/workflow-registry.ts";
import { preloadCatalog } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { ExtractForm } from "../../../src/webapp/components/extract-form.tsx";

const runtime = vi.hoisted(() => ({ create: vi.fn(), extract: vi.fn(), probe: vi.fn() }));

vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { compression: runtime },
}));

const output = (relativePath: string, path = `/ops/1/${relativePath}`, contents = "data") => ({
  dispose: vi.fn(async () => undefined),
  fileName: relativePath.split("/").at(-1),
  path,
  prepareDownload: vi.fn(async () => undefined),
  relativePath,
  saveAs: vi.fn(async () => undefined),
  size: contents.length,
  vfs: { getFile: vi.fn(async () => new Blob([contents])) },
});

const addFile = (file: File, label = "Drop an archive or disc image to extract it") =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });

describe("ExtractForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("closes a paused disc-sized Test game when an extraction starts", async () => {
    let gamesDuringExtract: number | undefined;
    runtime.extract.mockImplementation(async () => {
      gamesDuringExtract = getEmulatorSessionState().entries.length;
      return { outputs: [output("Game.iso")] };
    });
    addEntry({
      blob: new Blob(["disc"]),
      fileName: "disc.chd",
      id: "disc",
      sizeBytes: 464 * 1024 * 1024,
      source: "local",
    });
    render(<ExtractForm />);

    addFile(new File(["7z"], "game.7z"));

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledOnce());
    expect(gamesDuringExtract).toBe(0);
    expect(getClosedGameName()).toBe("disc.chd");
    dismissClosedGameNotice();
  });

  it("keeps NFS parts and their key together, including on retry", async () => {
    runtime.extract.mockRejectedValue(new Error("try again"));
    const key = new File([new Uint8Array(16)], "htk.bin");
    const first = new File(["EGGS"], "hif_000000.nfs");
    const second = new File(["part"], "hif_000001.nfs");
    render(<ExtractForm />);

    const picker = screen.getByLabelText("Drop an archive or disc image to extract it") as HTMLInputElement;
    expect(picker.multiple).toBe(true);
    fireEvent.change(picker, { target: { files: [key, second, first] } });

    await screen.findByText("try again");
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: first, companionFiles: [key, second], extractAll: true }),
    );
    expect(getAgentWorkflow("extract")?.getState().skippedFiles).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Extract again" }));
    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(2));
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: first, companionFiles: [key, second] }),
    );
  });

  it("opens a split WBFS set from its .wbfs part and skips files from another set", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("Game.iso")] });
    const first = new File(["WBFS"], "Game.wbfs");
    const second = new File(["part"], "Game.WBF1");
    const third = new File(["part"], "game.wbf2");
    const other = new File(["part"], "Other.wbf1");
    render(<ExtractForm pageDrop={{ files: [third, other, first, second], id: 1 }} />);

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(1));
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: first, companionFiles: [third, second], extractAll: true }),
    );
    expect(getAgentWorkflow("extract")?.getState().skippedFiles).toEqual(["Other.wbf1"]);
  });

  it("opens a split WBFS set when a part from another set comes first", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("Game.iso")] });
    const first = new File(["WBFS"], "Game.wbfs");
    const second = new File(["part"], "Game.wbf1");
    const other = new File(["part"], "Other.wbf1");
    render(<ExtractForm pageDrop={{ files: [other, second, first], id: 1 }} />);

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(1));
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: first, companionFiles: [second], extractAll: true }),
    );
    expect(getAgentWorkflow("extract")?.getState().skippedFiles).toEqual(["Other.wbf1"]);
  });

  it.each([
    [
      1398102,
      "Game.wbfs is shorter than its WBFS header says. If it is split, add it together with every .wbf1, .wbf2, ... part; otherwise the file is incomplete.",
    ],
    [
      5592405,
      "Game.wbfs and its parts are longer than its WBFS header says. Remove any .wbf part that does not belong to this set.",
    ],
  ])("explains a WBFS of %i bytes against a 4 MiB header instead of the raw size error", async (size, text) => {
    runtime.extract.mockRejectedValue(
      Object.assign(
        new Error(
          `failed to open wbfs source \`/work/Game.wbfs\`: Invalid WBFS file size: 2097152, expected 4194304; path fallback failed: disc format error: Invalid WBFS file size: ${size}, expected 4194304 [wbfs.size_mismatch] (actual=${size}, expected=4194304)`,
        ),
        { details: { engineCode: "wbfs.size_mismatch", engineFields: { actual: size, expected: 4194304 } } },
      ),
    );
    render(<ExtractForm />);

    addFile(new File(["WBFS"], "Game.wbfs"));

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText(/\/work\//)).toBeNull();
  });

  it("extracts the first of several dropped files and names the ones it did not use", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.sfc")] });
    render(
      <ExtractForm
        pageDrop={{ files: [new File(["1"], "a.zip"), new File(["2"], "b.zip"), new File(["3"], "c.zip")], id: 1 }}
      />,
    );

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(1));
    expect((runtime.extract.mock.calls[0]?.[0] as { source: File } | undefined)?.source.name).toBe("a.zip");
    expect(
      await screen.findByText("Extract opens one archive per run: only a.zip was used; b.zip, c.zip were skipped."),
    ).toBeTruthy();
    expect(screen.queryByText("Add one file at a time.")).toBeNull();
    expect(getAgentWorkflow("extract")?.getState().skippedFiles).toEqual(["b.zip", "c.zip"]);
  });

  it("sends a CIA package to Convert instead of extracting it", () => {
    const onUseFilesInConvert = vi.fn();
    const cia = new File(["cia"], "game.CIA");
    const view = render(<ExtractForm onUseFilesInConvert={onUseFilesInConvert} />);

    addFile(cia);

    const notice = "game.CIA is a Nintendo 3DS package, not an archive. Convert turns it into a CCI cartridge image.";
    expect(screen.getByRole("status").textContent).toContain(notice);
    // The full-size drop zone would push the notice below the visible page.
    expect(screen.queryByLabelText("Drop an archive or disc image to extract it")).toBeNull();
    expect(getAgentWorkflow("extract")?.getState().error).toBe(notice);
    expect(screen.queryByRole("button", { name: "Extract again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open in Convert" }));
    expect(onUseFilesInConvert).toHaveBeenCalledExactlyOnceWith([cia]);
    expect(screen.queryByText(notice, { exact: false })).toBeNull();
    expect(runtime.extract).not.toHaveBeenCalled();
    view.unmount();
  });

  it.each(["game.cia", "other.zip"])("keeps a running extraction when %s is dropped", async (name) => {
    let finish: (value: unknown) => void = () => undefined;
    runtime.extract.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = render(<ExtractForm />);
    addFile(new File(["zip"], "game.zip"));
    await waitFor(() => expect(runtime.extract).toHaveBeenCalledOnce());

    view.rerender(<ExtractForm pageDrop={{ files: [new File(["drop"], name)], id: 1 }} />);

    expect(await screen.findByText("Wait for this to finish, then add the files again.")).toBeTruthy();
    expect(runtime.extract).toHaveBeenCalledOnce();
    expect(runtime.extract.mock.calls[0]?.[0].options.signal.aborted).toBe(false);
    expect(getWorkbenchActivity("extract")?.state).toBe("running");
    await act(async () => finish({ outputs: [output("game.sfc")] }));
    expect(await screen.findByText("game.sfc")).toBeTruthy();
    expect(screen.queryByText("Wait for this to finish, then add the files again.")).toBeNull();
    view.unmount();
  });

  it("frees the page when a CIA package replaces a cancelled extraction", async () => {
    // The engine takes its time to stop.
    runtime.extract.mockReturnValue(new Promise(() => undefined));
    const view = render(<ExtractForm />);
    addFile(new File(["zip"], "game.zip"));
    await waitFor(() => expect(getWorkbenchActivity("extract")?.state).toBe("running"));
    fireEvent.click(await screen.findByRole("button", { name: /cancel/i }));

    view.rerender(<ExtractForm pageDrop={{ files: [new File(["cia"], "game.cia")], id: 1 }} />);

    await waitFor(() => expect(getWorkbenchActivity("extract")?.state).toBe("idle"));
    expect((screen.getByLabelText("Replace the file") as HTMLInputElement).disabled).toBe(false);
    view.unmount();
  });

  it("clears the last file's error when a CIA package replaces it", async () => {
    runtime.extract.mockRejectedValue(new Error("damaged archive"));
    const view = render(<ExtractForm />);
    addFile(new File(["zip"], "game.zip"));
    expect(await screen.findByText("damaged archive")).toBeTruthy();

    addFile(new File(["cia"], "game.cia"), "Replace the file");

    expect(screen.queryByText("damaged archive")).toBeNull();
    expect(getAgentWorkflow("extract")?.getState().error).toContain("game.cia is a Nintendo 3DS package");
    view.unmount();
  });

  it("names the files dropped together with a CIA package", () => {
    const view = render(
      <ExtractForm pageDrop={{ files: [new File(["cia"], "game.cia"), new File(["zip"], "discs.zip")], id: 1 }} />,
    );

    expect(
      screen.getByText("Extract opens one archive per run: only game.cia was used; discs.zip was skipped."),
    ).toBeTruthy();
    view.unmount();
  });

  it("extracts an archive added after a CIA package", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("game.nds")] });
    const view = render(<ExtractForm onUseFilesInConvert={vi.fn()} />);
    addFile(new File(["cia"], "game.cia"));
    addFile(new File(["zip"], "game.zip"), "Replace the file");

    expect(await screen.findByText("game.nds")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open in Convert" })).toBeNull();
    view.unmount();
  });

  it("shows the warnings of a finished extraction until another file replaces it", async () => {
    runtime.extract.mockResolvedValueOnce({ outputs: [output("game.iso")], warnings: ["partition 0 is damaged"] });
    const view = render(<ExtractForm onUseFilesInConvert={vi.fn()} />);

    addFile(new File(["rvz"], "game.rvz"));
    expect(await screen.findByText("partition 0 is damaged")).toBeTruthy();

    addFile(new File(["cia"], "game.cia"), "Replace the file");
    expect(screen.getByRole("button", { name: "Open in Convert" })).toBeTruthy();
    expect(screen.queryByText("partition 0 is damaged")).toBeNull();
    view.unmount();
  });

  it("names a file that is not an archive instead of the internal storage path", async () => {
    runtime.extract.mockRejectedValue(
      Object.assign(new Error("no registered container matched `/work/notes.txt` [extract.no_container]"), {
        details: { engineCode: "extract.no_container" },
      }),
    );
    const view = render(<ExtractForm />);

    addFile(new File(["hello"], "notes.txt"));

    expect(await screen.findByText("notes.txt is not an archive or disc image that Extract can open.")).toBeTruthy();
    expect(screen.queryByText(/\/work\//)).toBeNull();
    view.unmount();
  });

  it("extracts the first of several dropped files and names the ones it did not use", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.sfc")] });
    render(
      <ExtractForm
        pageDrop={{ files: [new File(["1"], "a.zip"), new File(["2"], "b.zip"), new File(["3"], "c.zip")], id: 1 }}
      />,
    );

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(1));
    expect((runtime.extract.mock.calls[0]?.[0] as { source: File } | undefined)?.source.name).toBe("a.zip");
    expect(
      await screen.findByText("Extract opens one archive per run: only a.zip was used; b.zip, c.zip were skipped."),
    ).toBeTruthy();
    expect(screen.queryByText("Add one file at a time.")).toBeNull();
    expect(getAgentWorkflow("extract")?.getState().skippedFiles).toEqual(["b.zip", "c.zip"]);
  });

  it("runs the whole extract and download journey in Portuguese", async () => {
    await preloadCatalog("pt-br");
    const outputs = [output("game.sfc"), output("docs/readme.txt")];
    runtime.extract.mockResolvedValueOnce({ outputs });
    runtime.extract.mockRejectedValueOnce(
      Object.assign(new Error("no registered container matched [extract.no_container]"), {
        details: { engineCode: "extract.no_container" },
      }),
    );
    const view = render(
      <RomWeaverSettingsProvider settings={{ language: "pt-br" }}>
        <ExtractForm />
      </RomWeaverSettingsProvider>,
    );
    const pick = (file: File, label: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });

    pick(new File(["zip"], "jogo.zip"), "Solte um arquivo compactado ou uma imagem de disco para extraí-lo");
    expect(await screen.findByText("docs › readme.txt")).toBeTruthy();
    expect(screen.getByText("2 arquivos")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Baixar 2 arquivos como ZIP" })).toBeTruthy();

    pick(new File(["hello"], "notas.txt"), "Substituir o arquivo");
    expect(
      await screen.findByText(
        "notas.txt não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Extrair novamente" })).toBeTruthy();
    view.unmount();
  });

  it("extracts on add, then downloads one file as itself and several as one ZIP", async () => {
    const outputs = [output("game.sfc"), output("docs/readme.txt")];
    // The runtime's own name for the ZIP does not decide the saved name.
    const archive = { ...output("game.zip"), fileName: "worker-1.zip" };
    runtime.extract.mockResolvedValue({ outputs });
    runtime.create.mockResolvedValue({ output: archive });
    render(<ExtractForm />);

    addFile(new File(["zip"], "game.zip"));

    expect(await screen.findByText("docs › readme.txt")).toBeTruthy();
    expect(runtime.extract).toHaveBeenCalledWith(expect.objectContaining({ extractAll: true }));
    expect(runtime.probe).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Download 2 files as ZIP" }));
    // The write's tap is too old for an iOS share sheet. This save is not interactive (#1893).
    await waitFor(() => expect(archive.saveAs).toHaveBeenCalledWith({ fileName: "game.zip" }));
    expect(archive.prepareDownload).toHaveBeenCalledTimes(1);
    expect(archive.saveAs).not.toHaveBeenCalledWith(expect.objectContaining({ interactive: true }));
    // The ZIP MUST outlive saveAs: the browser reads it after saveAs returns.
    expect(archive.dispose).not.toHaveBeenCalled();
    expect(runtime.create).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [
          { filePath: "/ops/1/game.sfc", filename: "game.sfc" },
          { filePath: "/ops/1/docs/readme.txt", filename: "docs/readme.txt" },
        ],
      }),
    );

    // The download tap awaits nothing before saveAs.
    fireEvent.click(await screen.findByRole("button", { name: "Download game.zip" }));
    expect(archive.saveAs).toHaveBeenLastCalledWith({ fileName: "game.zip", interactive: true });
    expect(archive.dispose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(/docs › readme\.txt/));
    fireEvent.click(await screen.findByRole("button", { name: "Download 1 file" }));
    await waitFor(() => expect(outputs[0]?.saveAs).toHaveBeenCalledWith({ fileName: "game.sfc", interactive: true }));
    expect(await screen.findByText("Done. game.sfc is in your downloads.")).toBeTruthy();
    expect(runtime.create).toHaveBeenCalledTimes(1);
  });

  it("keeps the ZIP for its download tap until another ZIP replaces it or another file is added", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.bin"), output("b.bin"), output("c.bin")] });
    const first = output("set.zip");
    const second = output("set.zip");
    runtime.create.mockResolvedValueOnce({ output: first }).mockResolvedValueOnce({ output: second });
    render(<ExtractForm />);

    addFile(new File(["zip"], "set.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Download 3 files as ZIP" }));
    await screen.findByRole("button", { name: "Download set.zip" });
    expect(getAgentWorkflow("extract")?.getState().zipReady).toBe(true);

    fireEvent.click(screen.getByLabelText(/c\.bin/));
    fireEvent.click(await screen.findByRole("button", { name: "Download 2 files as ZIP" }));
    await waitFor(() => expect(first.dispose).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(second.saveAs).toHaveBeenCalledWith({ fileName: "set.zip" }));
    expect(second.dispose).not.toHaveBeenCalled();

    addFile(new File(["zip"], "next.zip"), "Replace the file");
    await waitFor(() => expect(second.dispose).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Download set.zip" })).toBeNull());
  });

  it("offers the kept ZIP only while the selection is the one it was written for", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.bin"), output("b.bin"), output("c.bin")] });
    const archive = output("set.zip");
    runtime.create.mockResolvedValue({ output: archive });
    render(<ExtractForm />);

    addFile(new File(["zip"], "set.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Download 3 files as ZIP" }));
    await screen.findByRole("button", { name: "Download set.zip" });

    fireEvent.click(screen.getByLabelText(/c\.bin/));
    expect(screen.queryByRole("button", { name: "Download set.zip" })).toBeNull();
    expect(screen.queryByText(/set\.zip is ready/)).toBeNull();
    expect(getAgentWorkflow("extract")?.getState().zipReady).toBe(false);
    expect(getAgentWorkflow("extract")?.actions.downloadZip?.enabled).toBe(false);

    fireEvent.click(screen.getByLabelText(/c\.bin/));
    expect(screen.getByRole("button", { name: "Download set.zip" })).toBeTruthy();
    expect(archive.dispose).not.toHaveBeenCalled();
  });

  it("shows a failed download tap as an error and keeps the ZIP for another tap", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.bin"), output("b.bin")] });
    const archive = output("set.zip");
    runtime.create.mockResolvedValue({ output: archive });
    render(<ExtractForm />);

    addFile(new File(["zip"], "set.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Download 2 files as ZIP" }));
    const download = await screen.findByRole("button", { name: "Download set.zip" });
    archive.saveAs.mockRejectedValueOnce(new Error("Tap the download button again."));
    fireEvent.click(download);

    expect(await screen.findByText("Tap the download button again.")).toBeTruthy();
    expect(archive.dispose).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Download set.zip" }));
    expect(archive.saveAs).toHaveBeenLastCalledWith({ fileName: "set.zip", interactive: true });
    expect(runtime.create).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(getAgentWorkflow("extract")?.actions.downloadZip?.enabled).toBe(true));
    await act(async () => getAgentWorkflow("extract")?.actions.downloadZip?.execute());
    expect(archive.saveAs).toHaveBeenCalledTimes(4);
  });

  it("reports running while extracting, done once outputs appear, and idle when removed", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("game.sfc"), output("docs/readme.txt")] });
    const view = render(<ExtractForm />);
    expect(getWorkbenchActivity().state).toBe("idle");

    addFile(new File(["zip"], "game.zip"));
    expect(getWorkbenchActivity().state).toBe("running");
    expect(await screen.findByText("docs › readme.txt")).toBeTruthy();
    await waitFor(() => expect(getWorkbenchActivity().state).toBe("done"));

    view.unmount();
    expect(getWorkbenchActivity().state).toBe("idle");
  });

  it("shows ZIP progress with a readable label and the runtime percent", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.bin"), output("b.bin")] });
    let finish: (value: unknown) => void = () => undefined;
    runtime.create.mockImplementation(
      ({ options }: { options: { onProgress: (event: object) => void } }) =>
        new Promise((resolve) => {
          options.onProgress({ label: "creating `zip`", percent: 40, stage: "output" });
          options.onProgress({ label: "finalizing `zip` archive", percent: null, stage: "output" });
          finish = resolve;
        }),
    );
    render(<ExtractForm />);

    addFile(new File(["zip"], "set.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Download 2 files as ZIP" }));

    expect(await screen.findByText("Creating set.zip…")).toBeTruthy();
    expect(screen.getByText("40%")).toBeTruthy();
    expect(screen.queryByText(/finalizing/)).toBeNull();
    finish({ output: output("set.zip") });
    await waitFor(() => expect(screen.queryByText("Creating set.zip…")).toBeNull());
  });

  it("cancels a ZIP without an error or a save and lets the user try again", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("a.bin"), output("b.bin")] });
    const late = output("set.zip");
    let finish: (value: unknown) => void = () => undefined;
    runtime.create.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    render(<ExtractForm />);

    addFile(new File(["zip"], "set.zip"));
    fireEvent.click(await screen.findByRole("button", { name: "Download 2 files as ZIP" }));
    fireEvent.click(await screen.findByRole("button", { name: /cancel/i }));
    finish({ output: late });

    await waitFor(() => expect(late.dispose).toHaveBeenCalled());
    expect(late.saveAs).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: "Download 2 files as ZIP" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("merges a multi-track CD CHD by default and splits it when the switch is turned on", async () => {
    const cue = [
      'FILE "disc.bin" BINARY',
      "  TRACK 01 MODE1/2352",
      "    INDEX 01 00:00:00",
      "  TRACK 02 AUDIO",
      "    INDEX 00 00:00:01",
      "    INDEX 01 00:00:02",
    ].join("\n");
    runtime.extract
      .mockResolvedValueOnce({
        outputs: [output("disc.cue", undefined, cue), output("disc.bin", undefined, "x".repeat(4704))],
      })
      .mockResolvedValueOnce({
        outputs: [output("disc.cue", "/ops/2/disc.cue"), output("disc (Track 1).bin"), output("disc (Track 2).bin")],
      });
    render(<ExtractForm />);

    addFile(new File(["chd"], "disc.chd"));
    expect(await screen.findByText("disc.bin")).toBeTruthy();
    expect(runtime.extract).toHaveBeenCalledOnce();
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ chdSplitBin: false }) }),
    );

    fireEvent.click(screen.getByRole("button", { name: /Options/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Split BIN by track" }));
    expect(await screen.findByText("disc (Track 2).bin")).toBeTruthy();
    expect(runtime.extract).toHaveBeenLastCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ chdSplitBin: true }) }),
    );
  });

  it("explains CD downloads for a CHD that extracts to a CUE and BIN tracks, and drops the help on replacement", async () => {
    runtime.extract.mockResolvedValueOnce({ outputs: [output("disc.cue"), output("disc (Track 1).bin")] });
    runtime.probe.mockResolvedValue({ entries: [{ filename: "disc.bin" }] });
    render(<ExtractForm />);

    addFile(new File(["chd"], "disc.chd"));
    const help = await screen.findByText(/This CHD contains a CD/);
    expect(help.textContent).toMatch(/BIN files.*CUE sheet.*not a single ISO/);
    expect(help.textContent).toMatch(/Select the CUE and all tracks, then download the ZIP/);
    expect(help.textContent).toMatch(/Unzip them together and open the CUE in your emulator/);
    expect(screen.getByRole("button", { name: "Download 2 files as ZIP" })).toBeTruthy();

    runtime.extract.mockResolvedValueOnce({ outputs: [output("game.iso")] });
    addFile(new File(["7z"], "game.7z"), "Replace the file");
    expect(await screen.findByText("game.iso")).toBeTruthy();
    expect(screen.queryByText(/This CHD contains a CD/)).toBeNull();
  });

  it.each([
    ["DVD ISO from a CHD", "dvd.chd", "dvd.iso", ["dvd.iso"]],
    ["GDI from a CHD", "disc.chd", "disc.gdi", ["disc.gdi", "track03.bin"]],
    ["archive holding a CUE and BIN", "game.zip", "disc.cue", ["disc.cue", "disc.bin"]],
  ])("shows no CD help for %s", async (_name, fileName, firstOutput, files) => {
    runtime.extract.mockResolvedValue({ outputs: files.map((file) => output(file)) });
    runtime.probe.mockResolvedValue({ entries: [{ filename: "x.bin" }] });
    render(<ExtractForm />);

    addFile(new File(["x"], fileName));
    expect(await screen.findByText(firstOutput)).toBeTruthy();
    expect(screen.queryByText(/This CHD contains a CD/)).toBeNull();
  });

  const waitingCue = () =>
    new File(
      [
        'FILE "one.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE "two.bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
      ],
      "disc.cue",
    );
  const stageWaitingSheet = async () => {
    fireEvent.change(screen.getByLabelText("Drop an archive or disc image to extract it"), {
      target: { files: [waitingCue(), new File(["1"], "one.bin")] },
    });
    await screen.findAllByText(/two\.bin/);
  };

  it("opens another file instead of adding it to a sheet that waits for tracks", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("game.iso")] });
    render(<ExtractForm />);
    await stageWaitingSheet();

    fireEvent.change(document.getElementById("extract-input-picker") as HTMLElement, {
      target: { files: [new File(["zip"], "other.zip")] },
    });

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledOnce());
    expect(runtime.extract.mock.calls[0]?.[0].source.name).toBe("other.zip");
  });

  it("joins tracks that are added again, once each, to the waiting sheet", async () => {
    runtime.extract.mockResolvedValue({ outputs: [output("disc.cue"), output("disc.bin")] });
    render(<ExtractForm />);
    await stageWaitingSheet();

    fireEvent.change(document.getElementById("extract-input-picker") as HTMLElement, {
      target: { files: [new File(["1"], "one.bin"), new File(["2"], "two.bin")] },
    });

    await waitFor(() => expect(runtime.extract).toHaveBeenCalledOnce());
    expect(runtime.extract.mock.calls[0]?.[0].companionFiles.map((file: File) => file.name)).toEqual([
      "one.bin",
      "two.bin",
    ]);
  });
});
