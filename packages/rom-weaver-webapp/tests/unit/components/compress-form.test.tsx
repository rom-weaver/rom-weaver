// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getWorkbenchActivity, subscribeWorkbenchRunFinish } from "../../../src/lib/activity-store.ts";
import { CompressForm } from "../../../src/webapp/components/compress-form.tsx";
import { StartOverProvider } from "../../../src/public/react/components/ds/start-over.tsx";
import { ContainerInputRejectedError } from "../../../src/webapp/compress-service.ts";
import type { ApplyWorkflowOptions } from "../../../src/types/workflow-runtime-types.ts";

const service = vi.hoisted(() => ({
  compressFiles: vi.fn(),
  extractCompressEntries: vi.fn(),
  listCompressInput: vi.fn(),
}));
const discRewrite = vi.hoisted(() => ({ layOutDiscFiles: vi.fn() }));
vi.mock("../../../src/lib/disc/disc-rewrite.ts", () => discRewrite);
vi.mock("../../../src/webapp/compress-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/webapp/compress-service.ts")>()),
  compressFiles: service.compressFiles,
  extractCompressEntries: service.extractCompressEntries,
  listCompressInput: service.listCompressInput,
}));
const browserRuntime = vi.hoisted((): { compression?: { probe: () => Promise<unknown> } } => ({}));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({ browserRuntime }));

const makeOutput = (fileName = "release.zip") => ({
  dispose: vi.fn(async () => undefined),
  fileName,
  saveAs: vi.fn(async () => undefined),
  size: 100,
});
const addFiles = (files: File[]) => {
  const picker = document.getElementById("compress-input-picker");
  if (!picker) throw new Error("Compress file picker is missing");
  fireEvent.change(picker, { target: { files } });
};
const ready = async () =>
  waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Compress & download", exact: true }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );

describe("CompressForm", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers Cancel while a disc is written, and refuses a dropped file until then", async () => {
    let signal: AbortSignal | undefined;
    let stopWriting: () => void = () => undefined;
    discRewrite.layOutDiscFiles.mockImplementation(
      (_files, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          stopWriting = () => reject(new Error("aborted"));
        }),
    );
    render(<CompressForm />);
    const cue = "FILE track.bin BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    addFiles([new File([cue], "disc.cue"), new File([new Uint8Array(2352)], "track.bin")]);
    await ready();
    await waitFor(() => expect(document.querySelector(".disc-card")).not.toBeNull());
    // CHD reads the disc as it is; ZIP writes it first.
    fireEvent.change(screen.getByRole("combobox", { name: "Output format" }), { target: { value: "zip" } });
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
    expect(await screen.findByRole("button", { name: /cancel/i })).toBeTruthy();

    await waitFor(() => expect(signal).toBeDefined());
    addFiles([new File(["x"], "notes.txt")]);

    expect(screen.queryByText("notes.txt")).toBeNull();
    expect(signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(signal?.aborted).toBe(true);
    // The cancelled write is still winding down, and a file can already be added.
    addFiles([new File(["x"], "notes.txt")]);
    expect(await screen.findByText("notes.txt")).toBeTruthy();
    await act(async () => stopWriting());
    await waitFor(() => expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull());
    expect(service.compressFiles).not.toHaveBeenCalled();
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
    render(<CompressForm />);
    addFiles([new File(["rom"], "game.sfc")]);

    expect(await screen.findByRole("button", { name: "Compress", exact: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compress & download" })).toBeNull();
  });

  it("stages files, uses the shared options, and retains output until the input changes", async () => {
    const output = makeOutput();
    service.compressFiles.mockResolvedValue(output);
    const onSessionChange = vi.fn();
    const { unmount } = render(<CompressForm onSessionChange={onSessionChange} />);
    addFiles([new File(["rom"], "game.sfc"), new File(["patch"], "fix.bps")]);
    await ready();
    expect(service.compressFiles).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Output filename (no extension)" }), {
      target: { value: "release" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Options / }));
    fireEvent.change(screen.getByRole("combobox", { name: "Compression level", exact: true }), {
      target: { value: "low" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
    // The run saves by itself. Its tap is too old for an iOS share sheet, so this save is not interactive (#1893).
    expect(await screen.findByText("Done. release.zip is in your downloads.")).toBeTruthy();
    expect(output.saveAs.mock.calls).toEqual([[{ fileName: "release.zip" }]]);
    fireEvent.click(screen.getByRole("button", { name: "Download release.zip again" }));
    await waitFor(() => expect(output.saveAs).toHaveBeenCalledWith({ fileName: "release.zip", interactive: true }));
    expect(service.compressFiles).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ name: "fix.bps" })]),
      expect.objectContaining({
        output: expect.objectContaining({
          compression: "zip",
          outputName: "release",
          container: expect.objectContaining({ profile: "low" }),
        }),
      }),
      expect.anything(),
      // The staging probe result rides along so the run does not probe the files again.
      expect.objectContaining({ files: expect.arrayContaining([expect.objectContaining({ name: "fix.bps" })]) }),
    );
    expect(output.dispose).not.toHaveBeenCalled();
    expect(onSessionChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove fix.bps", exact: true }));
    await waitFor(() => expect(output.dispose).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: /Download/ })).toBeNull();
    unmount();
  });

  describe("files dropped on the page", () => {
    const drop = (id: number, name: string) => ({ files: [new File([name], name)], id, onConsumed: vi.fn() });

    it("keeps the run going and says to add the file again", async () => {
      const waitToAdd = "Wait for this to finish, then add the files again.";
      let finish: (value: unknown) => void = () => undefined;
      service.compressFiles.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const { rerender, unmount } = render(<CompressForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      await waitFor(() => expect(service.compressFiles).toHaveBeenCalledOnce());
      const refused = drop(2, "two.sfc");
      rerender(<CompressForm pageDrop={refused} />);
      expect(await screen.findByText(waitToAdd)).toBeTruthy();
      expect(refused.onConsumed).toHaveBeenCalledOnce();
      expect(service.compressFiles.mock.calls[0]?.[1].signal.aborted).toBe(false);
      expect(screen.queryByText("two.sfc")).toBeNull();

      const finished = makeOutput("one.zip");
      await act(async () => finish(finished));
      expect(await screen.findByText("Done. one.zip is in your downloads.")).toBeTruthy();
      expect(finished.saveAs).toHaveBeenCalledOnce();
      expect(finished.dispose).not.toHaveBeenCalled();
      expect(screen.queryByText(waitToAdd)).toBeNull();

      rerender(<CompressForm pageDrop={drop(3, "two.sfc")} />);
      expect(await screen.findByText("two.sfc")).toBeTruthy();
      service.compressFiles.mockResolvedValueOnce(makeOutput("both.zip"));
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      await screen.findByText("Done. both.zip is in your downloads.");
      expect(service.compressFiles.mock.calls[1]?.[0].map((file: File) => file.name)).toEqual(["one.sfc", "two.sfc"]);
      unmount();
    });

    it("keeps the output that is being saved, and says to add the file again", async () => {
      const saving = makeOutput("one.zip");
      service.compressFiles.mockResolvedValueOnce(saving);
      const { rerender, unmount } = render(<CompressForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      const again = await screen.findByRole("button", { name: "Download one.zip again" });
      let saved: () => void = () => undefined;
      saving.saveAs.mockReturnValueOnce(new Promise<undefined>((resolve) => (saved = () => resolve(undefined))));
      fireEvent.click(again);
      rerender(<CompressForm pageDrop={drop(2, "two.sfc")} />);
      expect(await screen.findByText("Wait for the download to finish, then add the file again.")).toBeTruthy();
      expect(screen.queryByText("two.sfc")).toBeNull();
      expect(saving.dispose).not.toHaveBeenCalled();
      await act(async () => saved());
      unmount();
    });

    it("keeps the output that a run is saving by itself, and takes the file afterwards", async () => {
      const saving = makeOutput("one.zip");
      let saved: () => void = () => undefined;
      saving.saveAs.mockReturnValueOnce(new Promise<undefined>((resolve) => (saved = () => resolve(undefined))));
      service.compressFiles.mockResolvedValueOnce(saving);
      const { rerender, unmount } = render(<CompressForm pageDrop={drop(1, "one.sfc")} />);
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      await waitFor(() => expect(saving.saveAs).toHaveBeenCalledOnce());
      rerender(<CompressForm pageDrop={drop(2, "two.sfc")} />);
      expect(saving.dispose).not.toHaveBeenCalled();
      expect(await screen.findByText("Wait for the download to finish, then add the file again.")).toBeTruthy();
      expect(screen.queryByText("two.sfc")).toBeNull();

      await act(async () => saved());
      expect(await screen.findByText("Done. one.zip is in your downloads.")).toBeTruthy();
      rerender(<CompressForm pageDrop={drop(3, "two.sfc")} />);
      expect(await screen.findByText("two.sfc")).toBeTruthy();
      expect(screen.queryByText("Wait for the download to finish, then add the file again.")).toBeNull();
      expect(saving.dispose).toHaveBeenCalledOnce();
      unmount();
    });
  });

  it("does not offer Trim for a source that is not an Xbox image", async () => {
    const { unmount } = render(<CompressForm onUseFilesInTrim={vi.fn()} />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    expect(screen.queryByRole("button", { name: "Trim to XISO instead" })).toBeNull();
    unmount();
  });

  it("reports a finished run once, and not again for saving its output", async () => {
    service.compressFiles.mockResolvedValue(makeOutput());
    const finished = vi.fn();
    const unsubscribe = subscribeWorkbenchRunFinish(finished);
    const { unmount } = render(<CompressForm />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
    const download = await screen.findByRole("button", { name: /Download/ });
    // The form reports the finish in an effect that can run after the button appears.
    await waitFor(() => expect(finished).toHaveBeenCalledOnce());

    fireEvent.click(download);
    await waitFor(() => expect((download as HTMLButtonElement).disabled).toBe(false));
    await waitFor(() => expect(getWorkbenchActivity().state).toBe("done"));
    expect(finished).toHaveBeenCalledOnce();
    unsubscribe();
    unmount();
  });

  it("discards a result that completes after cancellation and allows a retry", async () => {
    const late = makeOutput();
    let finish: (value: unknown) => void = () => undefined;
    let signal: AbortSignal | undefined;
    service.compressFiles.mockImplementation((_files: File[], options: ApplyWorkflowOptions) => {
      signal = options.signal;
      options.onProgress?.({ stage: "output", label: "runtime details", percent: 40 });
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    render(<CompressForm />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
    expect(await screen.findByText("40%")).toBeTruthy();
    expect(screen.getByText("runtime details")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(late));
    await ready();
    expect(late.dispose).toHaveBeenCalledOnce();
    expect(late.saveAs).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    {
      format: "rvz" as const,
      fileName: "dvd.iso",
      engineText: "Unknown disc format",
      message: "RVZ only stores GameCube and Wii disc images, and dvd.iso is not one. Choose another output format.",
    },
    {
      format: "z3ds" as const,
      fileName: "game.3ds",
      engineText: "not a 3DS image",
      message: "Z3DS only stores Nintendo 3DS files, and game.3ds is not one. Choose another output format.",
    },
    {
      format: "pbp" as const,
      fileName: "game.sfc",
      engineText: "not a PlayStation 1 disc",
      message: "PBP only stores PlayStation 1 CD images, and game.sfc is not one. Choose another output format.",
    },
  ])(
    "explains in plain words that $format cannot hold a rejected input",
    async ({ format, fileName, engineText, message }) => {
      service.compressFiles.mockRejectedValue(
        new ContainerInputRejectedError(format, fileName, { cause: new Error(engineText) }),
      );
      render(<CompressForm />);
      addFiles([new File(["rom"], "game.sfc")]);
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(message);
      expect(alert.textContent).not.toContain(engineText);
    },
  );

  it("aborts unmounted work and disposes its late result", async () => {
    const late = makeOutput();
    let finish: (value: unknown) => void = () => undefined;
    service.compressFiles.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { unmount } = render(<CompressForm />);
    addFiles([new File(["rom"], "game.sfc")]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
    await waitFor(() => expect(service.compressFiles).toHaveBeenCalledOnce());
    const signal = service.compressFiles.mock.calls[0]?.[1].signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => finish(late));
    expect(late.dispose).toHaveBeenCalledOnce();
  });

  it("handles each page drop once and resets an unsupported format after adding a file", async () => {
    const first = new File([new Uint8Array(2048)], "disc.iso");
    const pageDrop = { id: 1, files: [first] };
    const { rerender } = render(<CompressForm pageDrop={pageDrop} />);
    await ready();
    fireEvent.change(screen.getByRole("combobox", { name: "Output format" }), { target: { value: "chd" } });
    rerender(<CompressForm pageDrop={pageDrop} />);
    expect(screen.getAllByRole("button", { name: "Remove disc.iso" })).toHaveLength(1);
    addFiles([new File(["readme"], "readme.txt")]);
    await ready();
    expect((screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement).value).toBe("zip");
    expect(screen.queryByRole("option", { name: ".chd" })).toBeNull();
  });

  describe("clear and start over", () => {
    it("offers Clear and start over after compression finishes and calls onStartOver once confirmed", async () => {
      const onStartOver = vi.fn();
      service.compressFiles.mockResolvedValueOnce(makeOutput("game.zip"));
      render(
        <StartOverProvider onStartOver={onStartOver}>
          <CompressForm />
        </StartOverProvider>,
      );
      addFiles([new File(["rom"], "game.sfc")]);
      await ready();
      expect(screen.queryByRole("button", { name: "Clear and start over" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      await screen.findByRole("button", { name: /Download/ });
      const startOverButton = screen.getByRole("button", { name: "Clear and start over" });
      fireEvent.click(startOverButton);
      expect(onStartOver).not.toHaveBeenCalled();
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Clear and start over" }));
      expect(onStartOver).toHaveBeenCalledOnce();
    });
  });

  describe("a requested CHD", () => {
    const formatSelect = () => screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    const cue = (track: string) =>
      new File([`FILE "${track}" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n`], "disc.cue");

    it("selects CHD for an ISO dropped from the guide", async () => {
      const iso = new File([new Uint8Array(2048)], "disc.iso");
      render(<CompressForm pageDrop={{ id: 1, files: [iso], requestedFormat: "chd" }} />);
      await ready();
      await waitFor(() => expect(formatSelect().value).toBe("chd"));
    });

    it("selects CHD for a cue sheet with its track", async () => {
      const files = [cue("track01.bin"), new File([new Uint8Array(2352)], "track01.bin")];
      render(<CompressForm pageDrop={{ id: 1, files, requestedFormat: "chd" }} />);
      await ready();
      await waitFor(() => expect(formatSelect().value).toBe("chd"));
    });

    it("selects CHD once for a link request and keeps a later manual choice", async () => {
      render(<CompressForm requestedFormat="chd" />);
      addFiles([new File([new Uint8Array(2048)], "disc.iso")]);
      await ready();
      await waitFor(() => expect(formatSelect().value).toBe("chd"));
      fireEvent.change(formatSelect(), { target: { value: "zip" } });
      addFiles([new File([new Uint8Array(2048)], "other.iso")]);
      await ready();
      expect(formatSelect().value).toBe("zip");
    });

    it("forgets a link request when it goes away, so a later ordinary entry keeps the default", async () => {
      const { rerender } = render(<CompressForm requestedFormat="chd" />);
      rerender(<CompressForm />);
      addFiles([new File([new Uint8Array(2048)], "disc.iso")]);
      await ready();
      expect(formatSelect().value).toBe("zip");
    });

    it("keeps the default for an ordinary Compress entry", async () => {
      render(<CompressForm pageDrop={{ id: 1, files: [new File([new Uint8Array(2048)], "disc.iso")] }} />);
      await ready();
      expect(formatSelect().value).toBe("zip");
    });

    it("explains the missing cue sheet for a lone track, then selects CHD when it arrives", async () => {
      const track = new File([new Uint8Array(2352)], "track01.bin");
      render(<CompressForm pageDrop={{ id: 1, files: [track], requestedFormat: "chd" }} />);
      await ready();
      expect(await screen.findByText(/Add its \.cue sheet/)).toBeTruthy();
      expect(formatSelect().value).toBe("zip");
      addFiles([cue("track01.bin")]);
      await ready();
      await waitFor(() => expect(formatSelect().value).toBe("chd"));
      expect(screen.queryByText(/Add its \.cue sheet/)).toBeNull();
    });

    it("leaves CHD unselected for a lone track the engine reads as a CD until its cue arrives", async () => {
      browserRuntime.compression = { probe: async () => ({ discFormat: "CD", recommendedFormat: "chd" }) };
      onTestFinished(() => {
        delete browserRuntime.compression;
      });
      const track = new File([new Uint8Array(2352)], "track01.bin");
      render(<CompressForm pageDrop={{ id: 1, files: [track], requestedFormat: "chd" }} />);
      await ready();
      await screen.findByText(/Add its \.cue sheet/);
      expect(formatSelect().value).toBe("zip");
      addFiles([cue("track01.bin")]);
      await ready();
      await waitFor(() => expect(formatSelect().value).toBe("chd"));
    });

    it("stops waiting for the cue sheet once the reader picks a format", async () => {
      const track = new File([new Uint8Array(2352)], "track01.bin");
      render(<CompressForm pageDrop={{ id: 1, files: [track], requestedFormat: "chd" }} />);
      await ready();
      await screen.findByText(/Add its \.cue sheet/);
      fireEvent.change(formatSelect(), { target: { value: "7z" } });
      expect(screen.queryByText(/Add its \.cue sheet/)).toBeNull();
      addFiles([cue("track01.bin")]);
      await ready();
      expect(formatSelect().value).toBe("7z");
    });
  });

  it.each([
    {
      label: "CUE/BIN disc",
      files: [
        new File(['FILE "track01.bin" BINARY\n  TRACK 01 MODE1/2352\n'], "disc.cue"),
        new File([new Uint8Array(2352)], "track01.bin"),
      ],
      expected: "chd",
    },
    { label: "game.3ds", files: [new File([new Uint8Array(64)], "game.3ds")], expected: "z3ds" },
    { label: "game.gcm", files: [new File([new Uint8Array(2048)], "game.gcm")], expected: "rvz" },
  ])("auto-selects $expected for $label and keeps a manual override", async ({ files, expected }) => {
    const { unmount } = render(<CompressForm />);
    addFiles(files);
    await ready();
    const select = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
    expect(select.value).toBe(expected);
    fireEvent.change(select, { target: { value: "zip" } });
    expect(select.value).toBe("zip");
    unmount();
  });

  describe("a PlayStation PBP", () => {
    const cue = (name: string, tracks: Array<[string, string]>) =>
      new File(
        [
          tracks
            .map(
              ([file, mode]) =>
                `FILE "${file}" BINARY\n  TRACK 0${tracks.findIndex(([name]) => name === file) + 1} ${mode}\n    INDEX 01 00:00:00\n`,
            )
            .join(""),
        ],
        name,
      );
    it("selects PBP for multi-disc MODE2 discs, hides the split switch, and shows the deflate level", async () => {
      const { unmount } = render(<CompressForm />);
      addFiles([
        cue("disc1.cue", [
          ["disc1.bin", "MODE2/2352"],
          ["disc1-audio.bin", "AUDIO"],
        ]),
        new File([new Uint8Array(2352)], "disc1.bin"),
        new File([new Uint8Array(2352)], "disc1-audio.bin"),
        cue("disc2.cue", [["disc2.bin", "MODE2/2352"]]),
        new File([new Uint8Array(2352)], "disc2.bin"),
      ]);
      await ready();
      const select = screen.getByRole("combobox", { name: "Output format" }) as HTMLSelectElement;
      expect(Array.from(select.options, (option) => option.value)).toEqual(["zip", "7z", "pbp"]);
      fireEvent.click(screen.getByRole("button", { name: /^Options / }));
      expect(screen.getByRole("switch", { name: "Split BIN by track" })).toBeTruthy();
      fireEvent.change(select, { target: { value: "pbp" } });
      expect(select.value).toBe("pbp");
      expect(screen.getByText("disc1.pbp")).toBeTruthy();
      expect(screen.getByText("compressed")).toBeTruthy();
      expect(screen.queryByRole("switch", { name: "Split BIN by track" })).toBeNull();
      expect(screen.getByText("A PBP has no separate BIN files, so there is no split switch.")).toBeTruthy();
      expect(screen.getByText("deflate:9")).toBeTruthy();
      expect(screen.getByRole("combobox", { name: "Compression level" })).toBeTruthy();
      unmount();
    });

    it("runs multi-disc PBP without laying out the discs first", async () => {
      const output = makeOutput("disc1.pbp");
      service.compressFiles.mockResolvedValue(output);
      render(<CompressForm />);
      addFiles([
        cue("disc1.cue", [["disc1.bin", "MODE2/2352"]]),
        new File([new Uint8Array(2352)], "disc1.bin"),
        cue("disc2.cue", [["disc2.bin", "MODE2/2352"]]),
        new File([new Uint8Array(2352)], "disc2.bin"),
      ]);
      await ready();
      fireEvent.change(screen.getByRole("combobox", { name: "Output format" }), { target: { value: "pbp" } });
      fireEvent.click(screen.getByRole("button", { name: "Compress & download", exact: true }));
      await screen.findByText("Done. disc1.pbp is in your downloads.");
      expect(discRewrite.layOutDiscFiles).not.toHaveBeenCalled();
      expect(service.compressFiles).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ name: "disc1.cue" }),
          expect.objectContaining({ name: "disc2.cue" }),
        ]),
        expect.objectContaining({ output: expect.objectContaining({ compression: "pbp" }) }),
        expect.anything(),
        expect.objectContaining({ files: expect.arrayContaining([expect.objectContaining({ name: "disc2.cue" })]) }),
      );
    });
  });

  describe("opened archives", () => {
    type Opened = { file: File; output: { dispose: ReturnType<typeof vi.fn>; size: number }; path: string };
    // Lists the given entries and extracts only what the form asks for, recording every stored copy.
    const archive = (contents: Record<string, string>) => {
      const extracted: Opened[] = [];
      service.listCompressInput.mockResolvedValue({
        entries: Object.keys(contents).map((path) => ({ path, size: 1 })),
      });
      service.extractCompressEntries.mockImplementation(async (_file: File, paths: string[]) =>
        paths.map((path) => {
          const entry = {
            file: new File([contents[path] ?? ""], path.split("/").pop() || path),
            output: { dispose: vi.fn(async () => undefined), size: 1 },
            path,
          };
          extracted.push(entry);
          return entry;
        }),
      );
      return extracted;
    };

    it("extracts and stages only the picked entries and disposes removed entries", async () => {
      const extracted = archive({ "disc/game.iso": "iso", "disc/readme.txt": "notes" });
      render(<CompressForm />);
      addFiles([new File(["zip"], "disc.zip")]);

      const [iso, readme] = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
      expect(iso?.checked && readme?.checked).toBe(true);
      expect(screen.getByRole("dialog").textContent).toContain("disc.zip");
      expect(document.querySelector("#compress-container .pending-card")?.textContent).toContain("Reading");
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
      if (readme) fireEvent.click(readme);
      fireEvent.click(screen.getByRole("button", { name: "Add 1 file" }));

      await ready();
      expect(service.extractCompressEntries.mock.calls[0]?.[1]).toEqual(["disc/game.iso"]);
      expect(screen.getByRole("button", { name: "Remove game.iso", exact: true })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Remove readme.txt", exact: true })).toBeNull();
      expect(screen.queryByRole("button", { name: "Remove disc.zip", exact: true })).toBeNull();
      expect(extracted[0]?.output.dispose).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Remove game.iso", exact: true }));
      await waitFor(() => expect(extracted[0]?.output.dispose).toHaveBeenCalledOnce());
    });

    it("names the output after the archive instead of its first entry", async () => {
      archive({ "readme.txt": "notes", "game.sfc": "rom" });
      render(<CompressForm />);
      addFiles([new File(["zip"], "Great Game.zip")]);
      fireEvent.click(await screen.findByRole("button", { name: "Add 2 files" }));

      await ready();
      expect((screen.getByRole("textbox", { name: "Output filename (no extension)" }) as HTMLInputElement).value).toBe(
        "Great Game",
      );
    });

    it("asks about a single entry too and keeps plain files beside it", async () => {
      archive({ "game.sfc": "rom" });
      render(<CompressForm />);
      addFiles([new File(["zip"], "game.zip"), new File(["patch"], "fix.bps")]);

      const keep = (await screen.findByRole("switch", { name: "Keep packed" })) as HTMLInputElement;
      expect(keep.checked).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
      await ready();
      expect(screen.getByRole("button", { name: "Remove game.sfc", exact: true })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Remove fix.bps", exact: true })).toBeTruthy();
    });

    it("adds the archive unchanged when Keep packed is on without extracting anything", async () => {
      archive({ "game.sfc": "rom", "readme.txt": "notes" });
      render(<CompressForm />);
      addFiles([new File(["zip"], "game.zip")]);

      fireEvent.click(await screen.findByRole("switch", { name: "Keep packed" }));
      fireEvent.click(screen.getByRole("button", { name: "Add archive" }));
      await ready();
      expect(screen.getByRole("button", { name: "Remove game.zip", exact: true })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Remove game.sfc", exact: true })).toBeNull();
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
    });

    it.each([
      ["listed", () => service.listCompressInput.mockRejectedValue(new Error("Unsupported archive"))],
      [
        "extracted",
        () => {
          archive({ "a.bin": "a" });
          service.extractCompressEntries.mockRejectedValue(new Error("Unsupported archive"));
        },
      ],
    ])("adds an archive that cannot be %s unchanged and says why", async (stage, fail) => {
      fail();
      render(<CompressForm />);
      addFiles([new File(["broken"], "broken.zip")]);
      if (stage === "extracted") fireEvent.click(await screen.findByRole("button", { name: "Add 1 file" }));

      await ready();
      expect(screen.getByRole("button", { name: "Remove broken.zip", exact: true })).toBeTruthy();
      expect(screen.getByRole("alert").textContent).toContain(
        "broken.zip could not be opened, so it was added unchanged. Unsupported archive",
      );
    });

    it("cancels an archive that is still being read when its card is removed", async () => {
      let finish: (value: unknown) => void = () => undefined;
      service.listCompressInput.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      render(<CompressForm />);
      addFiles([new File(["zip"], "slow.zip")]);
      fireEvent.click(await screen.findByRole("button", { name: "Remove slow.zip", exact: true }));
      const signal = service.listCompressInput.mock.calls[0]?.[2]?.signal as AbortSignal;
      expect(signal.aborted).toBe(true);
      await act(async () => finish({ entries: [{ path: "a.bin" }, { path: "b.bin" }] }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
      expect(document.querySelector("#compress-container .pending-card")).toBeNull();
    });

    it("disposes entries that finish extracting after the form unmounts", async () => {
      const contents = { "c.bin": "c", "d.bin": "d" };
      archive(contents);
      let finish: () => void = () => undefined;
      const late: Opened[] = [];
      service.extractCompressEntries.mockImplementation(
        (_file: File, paths: string[]) =>
          new Promise((resolve) => {
            finish = () => {
              for (const path of paths)
                late.push({
                  file: new File([contents[path as keyof typeof contents]], path),
                  output: { dispose: vi.fn(async () => undefined), size: 1 },
                  path,
                });
              resolve(late);
            };
          }),
      );
      const { unmount } = render(<CompressForm />);
      addFiles([new File(["zip"], "second.zip")]);
      fireEvent.click(await screen.findByRole("button", { name: "Add 2 files" }));
      await waitFor(() => expect(service.extractCompressEntries).toHaveBeenCalledOnce());
      unmount();
      await act(async () => finish());
      await waitFor(() => expect(late.every((entry) => entry.output.dispose.mock.calls.length === 1)).toBe(true));
    });

    it("stages picked files from a fallback extraction without extracting again", async () => {
      const held = ["game.iso", "extra.bin"].map((path) => ({
        file: new File([path], path),
        output: { dispose: vi.fn(async () => undefined), size: 1 },
        path,
      }));
      service.listCompressInput.mockResolvedValue({
        entries: held.map((entry) => ({ path: entry.path, size: 1 })),
        extracted: held,
      });
      render(<CompressForm />);
      addFiles([new File(["xiso"], "game.xiso")]);
      const [, extra] = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
      if (extra) fireEvent.click(extra);
      fireEvent.click(screen.getByRole("button", { name: "Add 1 file" }));

      await ready();
      expect(screen.getByRole("button", { name: "Remove game.iso", exact: true })).toBeTruthy();
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
      await waitFor(() => expect(held[1]?.output.dispose).toHaveBeenCalledOnce());
      expect(held[0]?.output.dispose).not.toHaveBeenCalled();
    });

    it("extracts nothing when the picker is cancelled", async () => {
      archive({ "a.bin": "a", "b.bin": "b" });
      render(<CompressForm />);
      addFiles([new File(["zip"], "first.zip")]);
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(document.querySelector("#compress-container .pending-card")).toBeNull());
      expect(service.extractCompressEntries).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });
});
