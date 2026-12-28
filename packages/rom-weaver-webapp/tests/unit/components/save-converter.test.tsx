// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { SaveConverter } from "../../../src/webapp/components/save-converter.tsx";

const { compressFiles, convertSaves, triggerBrowserDownload } = vi.hoisted(() => ({
  compressFiles: vi.fn(),
  convertSaves: vi.fn(),
  triggerBrowserDownload: vi.fn(),
}));

vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves }));
vi.mock("../../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload }));
vi.mock("../../../src/webapp/compress-service.ts", () => ({ compressFiles }));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({ browserRuntime: {} }));
vi.mock("../../../src/storage/vfs/runtime-output.ts", () => ({
  readRuntimeOutputBlob: vi.fn(async () => new Blob(["zip"])),
}));

const save = (name: string, size = 8) => new File([new Uint8Array(size)], name);
const onSessionChange = vi.fn();
/** What the converter names a raw save that it took out of these files. */
const RAW_EXTENSIONS: Record<string, string> = { dsv: "sav", srm: "srm", vmp: "mcr" };

const open = (props = {}) =>
  render(
    <RomWeaverSettingsProvider initialSettings={{}}>
      <SaveConverter hidden={false} onSessionChange={onSessionChange} {...props} />
    </RomWeaverSettingsProvider>,
  );
const add = (...files: File[]) =>
  fireEvent.change(document.querySelector("#save-converter-input-picker") as HTMLInputElement, { target: { files } });
/** The dropdown keeps a native select, so tests can pick a value directly. */
const pick = (label: string, value: string) => {
  const control = screen.getByLabelText(label, { selector: "select" });
  fireEvent.change(control, { target: { value } });
};
const convertButton = () => screen.getByRole("button", { name: "Convert" }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  convertSaves.mockImplementation(async ({ baseName, files }) => ({
    files: [save(`${baseName}.${RAW_EXTENSIONS[files[0].name.split(".").pop()] ?? "bin"}`)],
    warnings: [],
  }));
  triggerBrowserDownload.mockResolvedValue(undefined);
  compressFiles.mockResolvedValue({ dispose: vi.fn(async () => undefined) });
});
afterEach(cleanup);

describe("SaveConverter", () => {
  it("turns a DeSmuME save into a raw save and downloads it", async () => {
    open();
    const source = save("pokemon.dsv");
    add(source);
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalledTimes(1));
    expect(convertSaves).toHaveBeenCalledWith(
      expect.objectContaining({ baseName: "pokemon", files: [source], format: "raw", swap_words: false }),
    );
    expect(triggerBrowserDownload.mock.calls[0]?.[1]).toBe("pokemon.sav");

    fireEvent.click(await screen.findByRole("button", { name: /pokemon\.sav/ }));
    await waitFor(() =>
      expect(triggerBrowserDownload).toHaveBeenLastCalledWith(expect.any(File), "pokemon.sav", { interactive: true }),
    );
  });

  it.each([
    ["zelda.sra", "zelda.srm", "n64-srm"],
    ["card.vmp", "card.mcr", "raw"],
    ["game.srm", "game.srm", "raw"],
    ["save.psu", "save.ps2", "ps2"],
    ["card.ps2", "card.psu", "psu"],
    ["melee.gcs", "melee.gci", "gci"],
  ])("suggests a target for %s", async (name, output, format) => {
    open();
    add(save(name));
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalled());
    expect(convertSaves.mock.calls[0]?.[0].format).toBe(format);
    expect(triggerBrowserDownload.mock.calls[0]?.[1]).toBe(output);
  });

  it("packs a split Nintendo 64 save into one ZIP", async () => {
    const parts = [save("mario.eep"), save("mario.mpk")];
    convertSaves.mockResolvedValue({ files: parts, warnings: [] });
    open();
    add(save("mario.srm", 296_960));
    fireEvent.click(screen.getByLabelText("Write one file per Controller Pak"));
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalled());
    expect(convertSaves.mock.calls[0]?.[0]).toMatchObject({ format: "n64-files", split_paks: true });
    expect(compressFiles.mock.calls[0]?.[0]).toBe(parts);
    expect(triggerBrowserDownload.mock.calls[0]?.[1]).toBe("mario.zip");
  });

  it("sends a size and the permission to cut data", async () => {
    open();
    add(save("game.sav"));
    expect(screen.queryByLabelText("Cut data that doesn't fit")).toBeNull();
    pick("Save size", "32768");
    fireEvent.click(screen.getByLabelText("Cut data that doesn't fit"));
    fireEvent.click(convertButton());
    await waitFor(() => expect(convertSaves).toHaveBeenCalled());
    expect(convertSaves.mock.calls[0]?.[0]).toMatchObject({ size: 32_768, truncate: true });
  });

  it("waits for the ROM a GameShark SP save names", async () => {
    open();
    add(save("game.sav"));
    pick("Save format", "sps");
    expect(convertButton().disabled).toBe(true);
    const rom = save("game.gba");
    fireEvent.change(document.querySelector("#save-converter-rom") as HTMLInputElement, { target: { files: [rom] } });
    fireEvent.click(convertButton());
    await waitFor(() => expect(convertSaves).toHaveBeenCalled());
    const args = convertSaves.mock.calls[0]?.[0];
    expect(args).toMatchObject({ format: "sps", rom });
    expect(args).not.toHaveProperty("swap_words");
  });

  it("waits for the system of a RetroArch save, and offers only that system's options", async () => {
    open();
    add(save("sonic.sav"));
    pick("Save format", "retroarch");
    expect(convertButton().disabled).toBe(true);
    pick("System", "n64");
    expect(screen.getByLabelText("Swap byte order between flashcart and emulator")).toBeTruthy();
    expect(document.querySelector("#save-converter-template")).toBeTruthy();

    pick("System", "genesis");
    expect(screen.queryByLabelText("Swap byte order between flashcart and emulator")).toBeNull();
    expect(document.querySelector("#save-converter-template")).toBeNull();
    const button = screen.getByRole("button", { name: "Genesis, Mega Drive, or 32X ROM (optional)" });
    expect(button).toBeTruthy();
    expect((document.querySelector("#save-converter-system-rom") as HTMLInputElement).accept).toContain(".32x");
    const rom = save("sonic.md");
    fireEvent.change(document.querySelector("#save-converter-system-rom") as HTMLInputElement, {
      target: { files: [rom] },
    });
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalled());
    const args = convertSaves.mock.calls[0]?.[0];
    expect(args).toMatchObject({ format: "retroarch", rom, system: "genesis" });
    expect(args).not.toHaveProperty("swap_words");
    expect(triggerBrowserDownload.mock.calls[0]?.[1]).toBe("sonic.srm");
  });

  it("packs the saves of one card into one ZIP", async () => {
    const saves = [save("card-A.mcs"), save("card-B.mcs")];
    convertSaves.mockResolvedValue({ files: saves, warnings: [] });
    open();
    add(save("card.mcr"));
    pick("Save format", "mcs");
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalled());
    expect(compressFiles.mock.calls[0]?.[0]).toBe(saves);
    expect(triggerBrowserDownload.mock.calls[0]?.[1]).toBe("card.zip");
  });

  it("drops the template when the format changes", () => {
    open();
    add(save("game.sav"));
    pick("Save format", "gsv");
    const input = document.querySelector("#save-converter-template") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [save("old.gsv")] } });
    expect(convertButton().disabled).toBe(false);
    pick("Save format", "dsv");
    pick("Save format", "gsv");
    expect(convertButton().disabled).toBe(true);
  });

  it("drops a Genesis ROM when the format changes to one that needs a Game Boy Advance ROM", () => {
    open();
    add(save("game.sav"));
    pick("Save format", "retroarch");
    pick("System", "genesis");
    fireEvent.change(document.querySelector("#save-converter-system-rom") as HTMLInputElement, {
      target: { files: [save("sonic.md")] },
    });
    pick("Save format", "sps");
    expect(convertButton().disabled).toBe(true);
  });

  it("shows warnings, and errors in place of a download", async () => {
    convertSaves.mockResolvedValueOnce({ files: [save("game.sav")], warnings: ["4 bytes were cut"] });
    open();
    add(save("game.sav"));
    fireEvent.click(convertButton());
    expect(await screen.findByText("4 bytes were cut")).toBeTruthy();

    convertSaves.mockRejectedValueOnce(new Error("the save file is empty"));
    fireEvent.change(document.querySelector("#save-converter-output-name") as HTMLInputElement, {
      target: { value: "renamed" },
    });
    expect(screen.queryByText("4 bytes were cut")).toBeNull();
    fireEvent.click(convertButton());
    expect(await screen.findByText("the save file is empty")).toBeTruthy();
    expect(triggerBrowserDownload).toHaveBeenCalledTimes(1);
  });

  it("stops a run when a file is dropped on the page, and converts it with the next one", async () => {
    const view = (id: number, name: string) => (
      <RomWeaverSettingsProvider initialSettings={{}}>
        <SaveConverter hidden={false} onSessionChange={onSessionChange} pageDrop={{ files: [save(name)], id }} />
      </RomWeaverSettingsProvider>
    );
    let finish: (value: unknown) => void = () => undefined;
    convertSaves.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { rerender } = render(view(1, "one.eep"));
    fireEvent.click(convertButton());
    await waitFor(() => expect(convertSaves).toHaveBeenCalledOnce());
    rerender(view(2, "two.mpk"));
    expect(convertSaves.mock.calls[0]?.[0].signal.aborted).toBe(true);
    expect(screen.getByText("two.mpk")).toBeTruthy();

    await act(async () => finish({ files: [save("late.bin")], warnings: [] }));
    expect(triggerBrowserDownload).not.toHaveBeenCalled();
    fireEvent.click(convertButton());
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalledOnce());
    expect(convertSaves.mock.calls[1]?.[0].files.map((file: File) => file.name)).toEqual(["one.eep", "two.mpk"]);
  });

  it("reports files as an open session and accepts page drops once", () => {
    const pageDrop = { files: [save("a.eep"), save("a.sra")], id: 1, onConsumed: vi.fn() };
    open({ pageDrop });
    expect(pageDrop.onConsumed).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenLastCalledWith(true);
    for (const button of screen.getAllByRole("button", { name: /Remove save/ })) fireEvent.click(button);
    expect(onSessionChange).toHaveBeenLastCalledWith(false);
  });
});
