// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ConvertForm } from "../../../src/webapp/components/convert-form.tsx";

const runtime = vi.hoisted(() => ({ create: vi.fn(), extract: vi.fn(), probe: vi.fn(async () => undefined) }));
const service = vi.hoisted(() => ({
  compressFiles: vi.fn(),
  extractCompressEntries: vi.fn(),
  listCompressInput: vi.fn(),
}));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({ browserRuntime: { compression: runtime } }));
vi.mock("../../../src/webapp/compress-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/webapp/compress-service.ts")>()),
  compressFiles: service.compressFiles,
  extractCompressEntries: service.extractCompressEntries,
  listCompressInput: service.listCompressInput,
}));

const output = (fileName: string) => ({
  dispose: vi.fn(async () => undefined),
  fileName,
  path: `/ops/1/${fileName}`,
  prepareDownload: vi.fn(async () => undefined),
  relativePath: fileName,
  saveAs: vi.fn(async () => undefined),
  size: 4,
});
const addFiles = (files: File[]) => {
  const picker = document.getElementById("convert-input-picker");
  if (!picker) throw new Error("Convert file picker is missing");
  fireEvent.change(picker, { target: { files } });
};
const runButton = () => screen.getByRole("button", { name: "Convert & download" }) as HTMLButtonElement;
const ready = () => waitFor(() => expect(runButton().disabled).toBe(false));
const chooseFormat = (value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name: "Output format" }), { target: { value } });

describe("ConvertForm", () => {
  beforeEach(() => vi.clearAllMocks());

  it("extracts a compressed file instead of compressing it, under a typed name", async () => {
    const extracted = output("game.iso");
    runtime.extract.mockResolvedValue({ outputs: [extracted] });
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["rvz"], "game.rvz")]);
    await ready();
    fireEvent.change(screen.getByRole("textbox", { name: "Output filename (no extension)" }), {
      target: { value: "mine" },
    });
    fireEvent.click(runButton());
    // The run saves by itself. Its tap is too old for an iOS share sheet, so this save is not interactive (#1893).
    expect(await screen.findByText("Done. mine.iso is in your downloads.")).toBeTruthy();
    expect(extracted.saveAs.mock.calls).toEqual([[{ fileName: "mine.iso", interactive: false }]]);
    fireEvent.click(screen.getByRole("button", { name: "Download mine.iso again" }));

    await waitFor(() => expect(extracted.saveAs).toHaveBeenCalledWith({ fileName: "mine.iso", interactive: true }));
    expect(runtime.extract).toHaveBeenCalledWith(
      expect.objectContaining({ extractAll: true, source: expect.objectContaining({ name: "game.rvz" }) }),
    );
    expect(service.compressFiles).not.toHaveBeenCalled();
    unmount();
  });

  it("converts a CIA package to a CCI by default", async () => {
    const extracted = output("game.cci");
    runtime.extract.mockResolvedValue({ outputs: [extracted] });
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["cia"], "game.cia")]);
    await ready();
    const format = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    expect(format.selectedOptions[0]?.textContent).toBe("CCI");
    expect(Array.from(format.options, (option) => option.value)).toContain("z3ds");
    fireEvent.click(runButton());
    fireEvent.click(await screen.findByRole("button", { name: /Download game\.cci/ }));

    await waitFor(() => expect(extracted.saveAs).toHaveBeenCalledWith({ fileName: "game.cci", interactive: true }));
    expect(service.compressFiles).not.toHaveBeenCalled();
    unmount();
  });

  it.each([
    ["cia.encrypted", "game.cia is encrypted, and ROM Weaver has no console keys. Decrypt it first, then convert it."],
    [
      "cia.unsupported_title",
      "game.cia is an update, downloadable content, or a system title. Only games, demos, and homebrew convert to CCI.",
    ],
  ])("explains why a CIA refused with %s does not convert", async (engineCode, message) => {
    runtime.extract.mockRejectedValue(
      Object.assign(new Error(`engine text [${engineCode}]`), { details: { engineCode } }),
    );
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["cia"], "game.cia")]);
    await ready();
    fireEvent.click(runButton());

    expect(await screen.findByText(message)).toBeTruthy();
    unmount();
  });

  it("compresses a raw file to the chosen format, and a format change discards the output", async () => {
    const compressed = output("release.7z");
    service.compressFiles.mockResolvedValue(compressed);
    const onSessionChange = vi.fn();
    const { unmount } = render(<ConvertForm onSessionChange={onSessionChange} />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    chooseFormat("7z");
    fireEvent.change(screen.getByRole("textbox", { name: "Output filename (no extension)" }), {
      target: { value: "release" },
    });
    fireEvent.click(runButton());
    await screen.findByRole("button", { name: "Download release.7z again" });
    expect(compressed.saveAs.mock.calls).toEqual([[{ fileName: "release.7z" }]]);

    expect(service.compressFiles).toHaveBeenCalledWith(
      [expect.objectContaining({ name: "game.sfc" })],
      expect.objectContaining({ output: expect.objectContaining({ compression: "7z", outputName: "release" }) }),
      expect.anything(),
      // The run reuses the staging probe, so it does not probe the file again.
      expect.objectContaining({ files: [expect.objectContaining({ name: "game.sfc" })] }),
    );
    expect(runtime.extract).not.toHaveBeenCalled();
    expect(onSessionChange).toHaveBeenLastCalledWith(true);

    chooseFormat("zip");
    await waitFor(() => expect(compressed.dispose).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: /Download/ })).toBeNull();
    unmount();
  });

  describe("an archive opened to choose the files inside", () => {
    const formatValues = () =>
      Array.from(
        (screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement).options,
        (option) => option.value,
      );
    const chooseInside = async (name: string, paths = ["game.sfc", "readme.txt"]) => {
      const dispose = vi.fn(async () => undefined);
      service.listCompressInput.mockResolvedValue({
        entries: paths.map((path) => ({ path, size: 1 })),
      });
      service.extractCompressEntries.mockImplementation(async (_file: File, chosen: string[]) =>
        chosen.map((path) => ({ file: new File(["x"], path), output: { dispose }, path })),
      );
      const view = render(<ConvertForm />);
      addFiles([new File(["archive"], name)]);
      await ready();
      expect(formatValues()).toEqual(["none"]);
      fireEvent.click(screen.getByRole("button", { name: "Choose files inside" }));
      return { ...view, dispose };
    };

    it("converts only the picked files, named after the archive", async () => {
      const compressed = output("Great Game.7z");
      service.compressFiles.mockResolvedValue(compressed);
      const { dispose, unmount } = await chooseInside("Great Game.zip");
      const [, readme] = await screen.findAllByRole("checkbox");
      if (readme) fireEvent.click(readme);
      fireEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
      expect(await screen.findByRole("button", { name: "Remove game.sfc" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Remove Great Game.zip" })).toBeNull();
      await ready();
      expect(formatValues()).toEqual(["zip", "7z"]);
      chooseFormat("7z");
      fireEvent.click(runButton());
      await screen.findByRole("button", { name: "Download Great Game.7z again" });
      expect(service.compressFiles).toHaveBeenCalledWith(
        [expect.objectContaining({ name: "game.sfc" })],
        expect.objectContaining({
          output: expect.objectContaining({ compression: "7z", outputName: "Great Game" }),
        }),
        expect.anything(),
        expect.anything(),
      );
      fireEvent.click(screen.getByRole("button", { name: "Remove game.sfc" }));
      await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
      unmount();
    });

    it("keeps the archive when the picker is cancelled", async () => {
      const { unmount } = await chooseInside("game.zip");
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await ready();
      expect(screen.getByRole("button", { name: "Remove game.zip" })).toBeTruthy();
      expect(formatValues()).toEqual(["none"]);
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
      unmount();
    });

    it("packs the archive itself once Keep packed is on", async () => {
      const { unmount } = await chooseInside("game.zip");
      fireEvent.click(await screen.findByRole("switch", { name: "Keep packed" }));
      fireEvent.click(screen.getByRole("button", { name: "Add archive" }));
      await waitFor(() => expect(formatValues()).toEqual(["zip", "7z"]));
      expect(screen.getByRole("button", { name: "Remove game.zip" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Choose files inside" })).toBeNull();
      unmount();
    });

    it("keeps the archive and says why when it cannot be opened", async () => {
      service.listCompressInput.mockRejectedValue(new Error("Unsupported archive"));
      const { unmount } = render(<ConvertForm />);
      addFiles([new File(["broken"], "broken.zip")]);
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Choose files inside" }));
      expect((await screen.findByRole("alert")).textContent).toContain("broken.zip could not be opened");
      expect(screen.getAllByRole("button", { name: "Remove broken.zip" })).toHaveLength(1);
      expect(formatValues()).toEqual(["none"]);
      unmount();
    });

    it("lets go of a picked archive's copy once its own files replace it", async () => {
      const { dispose, unmount } = await chooseInside("outer.zip", ["inner.zip"]);
      fireEvent.click(await screen.findByRole("button", { name: "Add 1 file" }));
      await screen.findByRole("button", { name: "Remove inner.zip" });
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Choose files inside" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add 1 file" }));
      await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
      unmount();
    });

    it("holds a picked archive's copy until it is removed once it is kept packed", async () => {
      const { dispose, unmount } = await chooseInside("outer.zip", ["inner.zip"]);
      fireEvent.click(await screen.findByRole("button", { name: "Add 1 file" }));
      await screen.findByRole("button", { name: "Remove inner.zip" });
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Choose files inside" }));
      fireEvent.click(await screen.findByRole("switch", { name: "Keep packed" }));
      fireEvent.click(screen.getByRole("button", { name: "Add archive" }));
      await waitFor(() => expect(formatValues()).toEqual(["zip", "7z"]));
      expect(dispose).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Remove inner.zip" }));
      await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
      unmount();
    });

    const holdDiscs = () => {
      runtime.probe.mockImplementation(async () => ({ entries: [{ filename: "game.cue" }] }) as never);
      onTestFinished(() => {
        runtime.probe.mockImplementation(async () => undefined);
      });
    };

    it("keeps an unpacked disc when the picker closes on another archive", async () => {
      holdDiscs();
      const stored = new File(['FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n'], "game.cue");
      const track = new File([new Uint8Array(2352)], "game.bin");
      runtime.extract.mockResolvedValueOnce({
        outputs: [stored, track].map((file) => ({ ...output(file.name), vfs: { getFile: async () => file } })),
      });
      service.listCompressInput.mockResolvedValue({ entries: [{ path: "readme.txt", size: 1 }] });
      const { unmount } = render(<ConvertForm />);
      addFiles([new File(["zip"], "disc.zip"), new File(["zip"], "other.zip")]);
      const offersDisc = () => expect(formatValues()).toContain("pbp");
      await waitFor(offersDisc);
      fireEvent.click(await screen.findByRole("button", { name: "Choose files inside" }));
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await ready();
      await waitFor(offersDisc);
      expect(runtime.extract).toHaveBeenCalledOnce();
      unmount();
    });

    it("does not unpack a disc again when the picker closes on it", async () => {
      holdDiscs();
      runtime.extract.mockRejectedValueOnce(new Error("The disc is damaged"));
      service.listCompressInput.mockResolvedValue({ entries: [{ path: "game.cue", size: 1 }] });
      const { unmount } = render(<ConvertForm />);
      addFiles([new File(["zip"], "disc.zip")]);
      await screen.findByText(/The disc is damaged/);
      expect(runtime.extract).toHaveBeenCalledOnce();
      fireEvent.click(await screen.findByRole("button", { name: "Choose files inside" }));
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await ready();
      await act(async () => undefined);
      expect(runtime.extract).toHaveBeenCalledOnce();
      unmount();
    });

    it("shows an extracted file's own name, which it is saved under", async () => {
      const { unmount } = await chooseInside("Great Game.zip", ["disc.rvz"]);
      fireEvent.click(await screen.findByRole("button", { name: "Add 1 file" }));
      await screen.findByRole("button", { name: "Remove disc.rvz" });
      await ready();
      chooseFormat("none");
      expect((screen.getByRole("textbox", { name: "Output filename (no extension)" }) as HTMLInputElement).value).toBe(
        "disc",
      );
      unmount();
    });

    it.each(["rvz", "wbfs", "cso", "ciso", "zso", "ecm", "tgc", "nfs"])(
      "does not offer it for a .%s",
      async (extension) => {
        const { unmount } = render(<ConvertForm />);
        addFiles([new File(["x"], `game.${extension}`)]);
        await ready();
        expect(screen.queryByRole("button", { name: "Choose files inside" })).toBeNull();
        unmount();
      },
    );
  });

  describe("files dropped on the page", () => {
    const drop = (id: number, name: string) => ({ files: [new File([name], name)], id, onConsumed: vi.fn() });

    it("keeps the run going and says to add the file again", async () => {
      const waitToAdd = "Wait for this to finish, then add the files again.";
      let finish: (value: unknown) => void = () => undefined;
      service.compressFiles.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const { rerender, unmount } = render(<ConvertForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(runButton());
      await waitFor(() => expect(service.compressFiles).toHaveBeenCalledOnce());
      const refused = drop(2, "two.sfc");
      rerender(<ConvertForm pageDrop={refused} />);
      expect(await screen.findByText(waitToAdd)).toBeTruthy();
      expect(refused.onConsumed).toHaveBeenCalledOnce();
      expect(service.compressFiles.mock.calls[0]?.[1].signal.aborted).toBe(false);
      expect(screen.queryByText("two.sfc")).toBeNull();

      const finished = output("one.zip");
      await act(async () => finish(finished));
      expect(await screen.findByText("Done. one.zip is in your downloads.")).toBeTruthy();
      expect(finished.saveAs).toHaveBeenCalledOnce();
      expect(finished.dispose).not.toHaveBeenCalled();
      expect(screen.queryByText(waitToAdd)).toBeNull();

      rerender(<ConvertForm pageDrop={drop(3, "two.sfc")} />);
      expect(await screen.findByText("two.sfc")).toBeTruthy();
      service.compressFiles.mockResolvedValueOnce(output("both.zip"));
      await ready();
      fireEvent.click(runButton());
      await screen.findByText("Done. both.zip is in your downloads.");
      expect(service.compressFiles.mock.calls[1]?.[0].map((file: File) => file.name)).toEqual(["one.sfc", "two.sfc"]);
      unmount();
    });

    it("keeps the output that is being saved, and says to add the file again", async () => {
      const saving = output("one.zip");
      service.compressFiles.mockResolvedValueOnce(saving);
      const { rerender, unmount } = render(<ConvertForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(runButton());
      const again = await screen.findByRole("button", { name: "Download one.zip again" });
      let saved: () => void = () => undefined;
      saving.saveAs.mockReturnValueOnce(new Promise<undefined>((resolve) => (saved = () => resolve(undefined))));
      fireEvent.click(again);
      rerender(<ConvertForm pageDrop={drop(2, "two.sfc")} />);
      expect(await screen.findByText("Wait for the download to finish, then add the file again.")).toBeTruthy();
      expect(screen.queryByText("two.sfc")).toBeNull();
      expect(saving.dispose).not.toHaveBeenCalled();
      await act(async () => saved());
      unmount();
    });

    it("keeps the output that a run is saving by itself, and takes the file afterwards", async () => {
      const saving = output("one.zip");
      let saved: () => void = () => undefined;
      saving.saveAs.mockReturnValueOnce(new Promise<undefined>((resolve) => (saved = () => resolve(undefined))));
      service.compressFiles.mockResolvedValueOnce(saving);
      const { rerender, unmount } = render(<ConvertForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(runButton());
      await waitFor(() => expect(saving.saveAs).toHaveBeenCalledOnce());
      rerender(<ConvertForm pageDrop={drop(2, "two.sfc")} />);
      expect(saving.dispose).not.toHaveBeenCalled();
      expect(await screen.findByText("Wait for the download to finish, then add the file again.")).toBeTruthy();
      expect(screen.queryByText("two.sfc")).toBeNull();

      await act(async () => saved());
      expect(await screen.findByText("Done. one.zip is in your downloads.")).toBeTruthy();
      rerender(<ConvertForm pageDrop={drop(3, "two.sfc")} />);
      expect(await screen.findByText("two.sfc")).toBeTruthy();
      expect(screen.queryByText("Wait for the download to finish, then add the file again.")).toBeNull();
      expect(saving.dispose).toHaveBeenCalledOnce();
      unmount();
    });
  });

  it("converts a PlayStation 1 CUE disc to PBP without rewriting its tracks", async () => {
    const compressed = output("game.pbp");
    service.compressFiles.mockResolvedValue(compressed);
    const { unmount } = render(<ConvertForm />);
    const cue = new File(['FILE "track.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n'], "game.cue");
    const track = new File([new Uint8Array(2352)], "track.bin");
    addFiles([cue, track]);
    await ready();
    const format = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(format.options, (option) => option.value)).toContain("pbp"));
    chooseFormat("pbp");
    fireEvent.click(runButton());
    await screen.findByRole("button", { name: "Download game.pbp again" });
    expect(service.compressFiles).toHaveBeenCalledWith(
      [expect.objectContaining({ name: "game.cue" }), expect.objectContaining({ name: "track.bin" })],
      expect.objectContaining({ output: expect.objectContaining({ compression: "pbp", outputName: "game" }) }),
      expect.anything(),
      undefined,
    );
    expect(runtime.extract).not.toHaveBeenCalled();
    unmount();
  });

  it("converts a PlayStation 1 disc in a container to PBP", async () => {
    const compressed = output("game.pbp");
    service.compressFiles.mockResolvedValue(compressed);
    const cueText = 'FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
    const extracted = (fileName: string, contents: string | Uint8Array) => {
      const stored = new File([contents], fileName);
      return {
        ...output(fileName),
        vfs: { getFile: vi.fn(async () => stored) },
      };
    };
    runtime.probe.mockImplementationOnce(async () => ({ entries: [{ filename: "game.cue" }] }) as never);
    runtime.extract.mockResolvedValueOnce({
      outputs: [extracted("game.cue", cueText), extracted("game.bin", new Uint8Array(2352))],
    });
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["chd"], "game.chd")]);
    await ready();
    const format = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(format.options, (option) => option.value)).toContain("pbp"));
    chooseFormat("pbp");
    fireEvent.click(runButton());
    await screen.findByRole("button", { name: "Download game.pbp again" });
    expect(service.compressFiles).toHaveBeenCalledWith(
      [expect.objectContaining({ name: "game.cue" }), expect.objectContaining({ name: "game.bin" })],
      expect.objectContaining({ output: expect.objectContaining({ compression: "pbp", outputName: "game" }) }),
      expect.anything(),
      undefined,
    );
    unmount();
  });

  it.each([
    ["fails", () => runtime.extract.mockRejectedValueOnce(new Error("broken disc")), async () => undefined],
    [
      "is cancelled",
      () =>
        runtime.extract.mockImplementationOnce(
          ({ options }: { options: { signal: AbortSignal } }) =>
            new Promise((_resolve, reject) =>
              options.signal.addEventListener("abort", () =>
                reject(new DOMException("Extraction cancelled", "AbortError")),
              ),
            ),
        ),
      async () => {
        fireEvent.click(await screen.findByRole("button", { name: /cancel/i }));
      },
    ],
  ])("shows a disc container again, and Run retries it, when its unpack %s", async (_name, arrange, interrupt) => {
    runtime.probe.mockImplementationOnce(async () => ({ entries: [{ filename: "game.cue" }] }) as never);
    arrange();
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["zip"], "game.zip")]);
    await waitFor(() => expect(runtime.extract).toHaveBeenCalledOnce());
    await interrupt();

    expect(await screen.findByRole("button", { name: "Remove game.zip" })).toBeTruthy();
    chooseFormat("raw");
    await ready();
    runtime.extract.mockResolvedValueOnce({ outputs: [output("game.iso")] });
    fireEvent.click(runButton());
    await waitFor(() => expect(runtime.extract).toHaveBeenCalledTimes(2));
    unmount();
  });

  it("leaves a container's unrelated files out of a CHD", async () => {
    service.compressFiles.mockResolvedValue(output("game.chd"));
    const cueText = 'FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
    const extracted = (fileName: string, contents: string | Uint8Array) => ({
      ...output(fileName),
      vfs: { getFile: vi.fn(async () => new File([contents], fileName)) },
    });
    runtime.probe.mockImplementationOnce(async () => ({ entries: [{ filename: "game.cue" }] }) as never);
    runtime.extract.mockResolvedValueOnce({
      outputs: [
        extracted("game.cue", cueText),
        extracted("game.bin", new Uint8Array(2352)),
        extracted("readme.txt", "hello"),
      ],
    });
    const { unmount } = render(<ConvertForm />);
    addFiles([new File(["zip"], "game.zip")]);
    await ready();
    const format = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(format.options, (option) => option.value)).toContain("chd"));
    chooseFormat("chd");
    fireEvent.click(runButton());
    await screen.findByRole("button", { name: "Download game.chd again" });
    expect(service.compressFiles.mock.calls[0]?.[0].map((file: File) => file.name)).toEqual(["game.cue", "game.bin"]);
    unmount();
  });

  // An installed iOS app saves only from a tap on the finished file.
  it("promises no download on the run button of an installed iOS app", async () => {
    vi.stubGlobal("navigator", {
      maxTouchPoints: 5,
      platform: "iPhone",
      standalone: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    render(<ConvertForm />);
    addFiles([new File(["rom"], "game.sfc")]);

    expect(await screen.findByRole("button", { name: "Convert", exact: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Convert & download" })).toBeNull();
  });

  it("offers Create for a staged patch, and still packs it", async () => {
    const onUseFilesInCreate = vi.fn();
    const { unmount } = render(<ConvertForm onUseFilesInCreate={onUseFilesInCreate} />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    expect(screen.queryByRole("button", { name: "Open in Create" })).toBeNull();

    addFiles([new File(["PATCH"], "hack.ips")]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Open in Create" }));
    expect(onUseFilesInCreate).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ name: "game.sfc" }),
      expect.objectContaining({ name: "hack.ips" }),
    ]);
    unmount();
  });
});
