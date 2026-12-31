// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { EmulatorSavesPanel } from "../../src/webapp/components/emulator-saves-panel.tsx";
import type { EmulatorSaveRecord } from "../../src/storage/browser/emulator-saves.ts";
import {
  createEmulatorSettingsExport,
  readEmulatorSettings,
  setEmulatorOption,
} from "../../src/storage/browser/emulator-settings.ts";

const mocks = vi.hoisted(() => ({
  convertPlayerSave: vi.fn(),
  readRawSave: vi.fn(),
  compressEmulatorSaveExport: vi.fn(),
  exportAllEmulatorSaves: vi.fn(),
  exportEmulatorSettingsFile: vi.fn(),
  createEmulatorSaveExport: vi.fn(),
  deleteEmulatorSave: vi.fn(),
  deleteEmulatorStateSlot: vi.fn(),
  extractEmulatorSaveExports: vi.fn(),
  importEmulatorSaveBackups: vi.fn(),
  importEmulatorSavePart: vi.fn(),
  importPs2MemoryCard: vi.fn(),
  readStoredPs2MemoryCard: vi.fn(),
  listEmulatorSaves: vi.fn(),
  readEmulatorSave: vi.fn(),
  registerEmulatorSaveSyncObserver: vi.fn(),
  triggerBrowserDownload: vi.fn(),
}));

vi.mock("../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/storage/browser/emulator-saves.ts")>()),
  createEmulatorSaveExport: mocks.createEmulatorSaveExport,
  deleteEmulatorSave: mocks.deleteEmulatorSave,
  deleteEmulatorStateSlot: mocks.deleteEmulatorStateSlot,
  importEmulatorSavePart: mocks.importEmulatorSavePart,
  importPs2MemoryCard: mocks.importPs2MemoryCard,
  readStoredPs2MemoryCard: mocks.readStoredPs2MemoryCard,
  listEmulatorSaves: mocks.listEmulatorSaves,
  PS2_MEMORY_CARD_ID: "ps2-memory-card",
  readEmulatorSave: mocks.readEmulatorSave,
  registerEmulatorSaveSyncObserver: mocks.registerEmulatorSaveSyncObserver,
}));

vi.mock("../../src/storage/browser/emulator-save-export.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/storage/browser/emulator-save-export.ts")>()),
  compressEmulatorSaveExport: mocks.compressEmulatorSaveExport,
  exportAllEmulatorSaves: mocks.exportAllEmulatorSaves,
  exportEmulatorSettingsFile: mocks.exportEmulatorSettingsFile,
  extractEmulatorSaveExports: mocks.extractEmulatorSaveExports,
  importEmulatorSaveBackups: mocks.importEmulatorSaveBackups,
}));

vi.mock("../../src/public/react/emulator-player-save.ts", () => ({
  convertPlayerSave: mocks.convertPlayerSave,
  MEMORY_CARD_SAVE_ERROR: "This save goes onto a memory card. Drop it in the Emulator together with its game.",
  readRawSave: mocks.readRawSave,
}));

vi.mock("../../src/platform/browser/browser-download.ts", () => ({
  triggerBrowserDownload: mocks.triggerBrowserDownload,
}));

const SAVE: EmulatorSaveRecord = {
  gameId: "0123456789abcdef0123456789abcdef01234567",
  gameName: "0123456789abcdef0123456789abcdef01234567",
  label: "Sample Game",
  sram: new Uint8Array(2000),
  state: new Uint8Array(4000),
  updatedAt: 1,
};

const saveJson = (gameId: string): string =>
  JSON.stringify({ format: "rom-weaver-emulator-save", gameId, gameName: gameId, sram: "AQI=", version: 1 });

const EXPORT_BLOB = { blob: new Blob(["export"]), fileName: "sample-game.rwsave.zip" };
const SETTINGS_EXPORT_BLOB = {
  blob: new Blob(["settings"]),
  fileName: "rom-weaver-emulator-settings.rw-emulator-settings.json",
};

const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]');

const selectFile = (file: File) => {
  const input = fileInput();
  if (!input) throw new Error("The panel rendered no file input");
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  fireEvent.change(input);
};

beforeEach(() => {
  localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.listEmulatorSaves.mockResolvedValue([SAVE]);
  mocks.readRawSave.mockResolvedValue({ bytes: new Uint8Array([1]), warnings: [] });
  mocks.createEmulatorSaveExport.mockReturnValue(EXPORT_BLOB);
  mocks.compressEmulatorSaveExport.mockResolvedValue(EXPORT_BLOB);
  mocks.exportAllEmulatorSaves.mockResolvedValue(EXPORT_BLOB);
  mocks.exportEmulatorSettingsFile.mockReturnValue(SETTINGS_EXPORT_BLOB);
  mocks.triggerBrowserDownload.mockResolvedValue(undefined);
  mocks.deleteEmulatorSave.mockResolvedValue(undefined);
  mocks.deleteEmulatorStateSlot.mockResolvedValue(undefined);
  mocks.importEmulatorSaveBackups.mockImplementation(async (backups: unknown[]) => ({
    failed: [],
    imported: backups.length,
    importedSettings: false,
  }));
  mocks.importEmulatorSavePart.mockResolvedValue(SAVE);
  mocks.readEmulatorSave.mockImplementation(async (gameId) => (gameId === SAVE.gameId ? SAVE : undefined));
  mocks.registerEmulatorSaveSyncObserver.mockReturnValue(() => undefined);
});

const backupOf = (file: File) => [{ blob: file, name: file.name }];
const confirmDialog = () => within(screen.getByRole("dialog"));

const submitImportForm = () =>
  fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form") as HTMLFormElement);

describe("EmulatorSavesPanel listing", () => {
  it("lists the stored saves with their fingerprint and part sizes", async () => {
    const { container } = render(<EmulatorSavesPanel />);

    await screen.findByText("Sample Game");
    expect(screen.getByText(`ROM SHA-1 ${SAVE.gameId}`)).toBeTruthy();
    expect(container.querySelector(".emulator-save-sizes")?.textContent).toBe("Save state 4.0 KB, in-game save 2.0 KB");
  });

  it("names a record that holds only the place Stop kept, and offers no export of it", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([
      { ...SAVE, sram: undefined, state: undefined, stop: { key: "k", savedAt: 1, size: 1 } },
    ]);
    const { container } = render(<EmulatorSavesPanel />);

    await screen.findByText("Sample Game");
    expect(container.querySelector(".emulator-save-sizes")?.textContent).toBe("Where you stopped");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Export all saves" }).disabled).toBe(true);
    expect(container.querySelector(".emulator-save-actions")?.textContent?.trim()).toBe("Delete");
  });

  it("reports 'none' for a save that is missing a part", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([{ ...SAVE, sram: undefined }]);
    const { container } = render(<EmulatorSavesPanel />);

    await screen.findByText("Sample Game");
    expect(container.querySelector(".emulator-save-sizes")?.textContent).toBe("Save state 4.0 KB, in-game save none");
  });

  it("does not load anything while the panel is inactive", () => {
    render(<EmulatorSavesPanel active={false} />);

    expect(mocks.listEmulatorSaves).not.toHaveBeenCalled();
    expect(screen.getByText("No emulator saves yet")).toBeTruthy();
  });

  it("shows the empty state when nothing is stored", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([]);
    render(<EmulatorSavesPanel />);

    await screen.findByText("No emulator saves yet");
  });

  it("surfaces a listing failure as an alert", async () => {
    mocks.listEmulatorSaves.mockRejectedValue(new Error("IndexedDB is blocked"));
    render(<EmulatorSavesPanel />);

    expect((await screen.findByRole("alert")).textContent).toBe("IndexedDB is blocked");
  });

  it("reloads the list when refresh is pressed", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByLabelText("Refresh emulator saves"));

    await waitFor(() => expect(mocks.listEmulatorSaves).toHaveBeenCalledTimes(2));
  });
});

describe("EmulatorSavesPanel export", () => {
  it("compresses and downloads the save", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));

    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(1));
    expect(mocks.createEmulatorSaveExport).toHaveBeenCalledWith(SAVE);
    expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith(EXPORT_BLOB.blob, EXPORT_BLOB.fileName, {
      interactive: true,
    });
  });

  it("exports a conflict copy that holds only slot 1 with its time", async () => {
    const conflict = { ...SAVE, gameId: `${SAVE.gameId}-conflict`, slots: [{ slot: 1, size: 4096, savedAt: 5 }] };
    mocks.listEmulatorSaves.mockResolvedValue([conflict]);
    mocks.readEmulatorSave.mockResolvedValue(conflict);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));

    await waitFor(() => expect(mocks.createEmulatorSaveExport).toHaveBeenCalledTimes(1));
    expect(mocks.createEmulatorSaveExport.mock.calls[0]?.[0].slotData).toEqual([{ slot: 1, savedAt: 5 }]);
  });

  it("reports a listed save that is no longer stored instead of exporting it", async () => {
    mocks.readEmulatorSave.mockResolvedValue(undefined);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));

    expect((await screen.findByRole("alert")).textContent).toBe("There are no emulator saves or settings to export.");
    expect(mocks.triggerBrowserDownload).not.toHaveBeenCalled();
  });

  it("keeps the compressed export for a retry when the download is refused", async () => {
    mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Download was blocked"));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));

    expect((await screen.findByRole("alert")).textContent).toBe("Download was blocked");
    const retry = await screen.findByRole("button", { name: /Download/ });

    fireEvent.click(retry);

    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(2));
    expect(mocks.compressEmulatorSaveExport).toHaveBeenCalledTimes(1);
  });

  it("enables Export all saves with no saves when custom emulator settings exist", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([]);
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
    render(<EmulatorSavesPanel />);

    const button = (await screen.findByRole("button", {
      name: "Export saves & settings",
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    fireEvent.click(button);

    await waitFor(() => expect(mocks.exportAllEmulatorSaves).toHaveBeenCalledOnce());
    expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith(EXPORT_BLOB.blob, EXPORT_BLOB.fileName, {
      interactive: true,
    });
  });

  it("exports emulator settings on their own", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: "Export settings" }));

    await waitFor(() => expect(mocks.exportEmulatorSettingsFile).toHaveBeenCalledOnce());
    expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith(
      SETTINGS_EXPORT_BLOB.blob,
      SETTINGS_EXPORT_BLOB.fileName,
      { interactive: true },
    );
  });

  it("disables Export settings when only default emulator settings exist", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    expect((screen.getByRole("button", { name: "Export settings" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("EmulatorSavesPanel delete", () => {
  it("deletes the save and refreshes the list", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    expect(mocks.deleteEmulatorSave).not.toHaveBeenCalled();
    expect(confirmDialog().getByText(/The in-game save and all save states of Sample Game are deleted/)).toBeTruthy();
    fireEvent.click(confirmDialog().getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(mocks.listEmulatorSaves).toHaveBeenCalledTimes(2));
    expect(mocks.deleteEmulatorSave).toHaveBeenCalledWith(SAVE.gameId);
  });

  it("offers no export of a save that holds only the place from Stop", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([
      { ...SAVE, sram: undefined, state: undefined, stop: { key: "k", savedAt: 1, size: 1 } },
    ]);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    expect(confirmDialog().getByText(/^The place where you stopped Sample Game is deleted/)).toBeTruthy();
    expect(confirmDialog().queryByRole("button", { name: /Export/ })).toBeNull();
  });

  it.each([
    [1, false],
    [2, true],
  ])("says whether earlier saves are deleted too, with %i on the list", async (count, isSaid) => {
    const recent = Array.from({ length: count }, (_, index) => ({ key: `k${index}`, savedAt: index, size: 1 }));
    mocks.listEmulatorSaves.mockResolvedValue([{ ...SAVE, recent }]);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    expect(Boolean(confirmDialog().queryByText(/Its earlier in-game saves are deleted too/))).toBe(isSaid);
    expect(confirmDialog().getByRole("button", { name: /Export/ })).toBeTruthy();
  });

  it("surfaces a delete failure as an alert", async () => {
    mocks.deleteEmulatorSave.mockRejectedValue(new Error("Save is locked"));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    fireEvent.click(confirmDialog().getByRole("button", { name: "Delete" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Save is locked");
  });

  it("keeps the save when the confirmation is cancelled", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    fireEvent.click(confirmDialog().getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.deleteEmulatorSave).not.toHaveBeenCalled();
  });

  it("exports the save from the question and leaves the question open", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    fireEvent.click(confirmDialog().getByRole("button", { name: "Export" }));

    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(1));
    expect(mocks.createEmulatorSaveExport).toHaveBeenCalledWith(SAVE);
    expect(mocks.deleteEmulatorSave).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(confirmDialog().getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(false),
    );
  });

  it("shows a refused export in the question and offers the download again", async () => {
    mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Download was blocked"));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    fireEvent.click(confirmDialog().getByRole("button", { name: "Export" }));

    expect((await confirmDialog().findByRole("alert")).textContent).toBe("Download was blocked");
    fireEvent.click(await confirmDialog().findByRole("button", { name: "Download" }));
    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(2));
    expect(mocks.compressEmulatorSaveExport).toHaveBeenCalledTimes(1);
  });

  it("asks before it deletes one save-state slot", async () => {
    mocks.listEmulatorSaves.mockResolvedValue([{ ...SAVE, slots: [{ savedAt: 1, size: 10, slot: 3 }] }]);
    render(<EmulatorSavesPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete slot 3" }));
    expect(mocks.deleteEmulatorStateSlot).not.toHaveBeenCalled();
    expect(confirmDialog().getByText(/The save state in slot 3 of Sample Game is deleted/)).toBeTruthy();
    fireEvent.click(confirmDialog().getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(mocks.listEmulatorSaves).toHaveBeenCalledTimes(2));
    expect(mocks.deleteEmulatorStateSlot).toHaveBeenCalledWith(SAVE.gameId, 3);
    expect(mocks.deleteEmulatorSave).not.toHaveBeenCalled();
  });
});

describe("EmulatorSavesPanel dropped backups", () => {
  it("asks before importing each dropped backup, one at a time", async () => {
    const extracted = [{ blob: new Blob(["json"]), name: "a.json" }];
    mocks.extractEmulatorSaveExports.mockResolvedValue(extracted);
    const zip = new File(["zip"], "a.rw-emulator-save.zip");
    const json = new File([saveJson(SAVE.gameId)], "b.rw-emulator-save.json");
    const request = { files: [zip, json], id: 1 };
    const onImportStarted = vi.fn();
    const view = render(<EmulatorSavesPanel importRequest={request} onImportStarted={onImportStarted} />);

    await screen.findByText("Import a.rw-emulator-save.zip");
    expect(onImportStarted).toHaveBeenCalledTimes(1);
    expect(mocks.importEmulatorSaveBackups).not.toHaveBeenCalled();
    expect((screen.getByLabelText("File type") as HTMLSelectElement).value).toBe("combined");

    submitImportForm();
    await waitFor(() => expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledWith(extracted));
    await screen.findByText("Import b.rw-emulator-save.json");
    expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("File type")).toBeNull();
    expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledTimes(1);

    view.rerender(<EmulatorSavesPanel importRequest={request} onImportStarted={vi.fn()} />);
    expect(screen.queryByLabelText("File type")).toBeNull();
  });

  it("keeps the next backup queued during overlapping import actions", async () => {
    let complete!: (result: { failed: string[]; imported: number }) => void;
    const pending = new Promise<{ failed: string[]; imported: number }>((resolve) => {
      complete = resolve;
    });
    mocks.importEmulatorSaveBackups.mockReturnValue(pending);
    const first = new File(["{}"], "first.rw-emulator-save.json");
    const second = new File(["{}"], "second.rw-emulator-save.json");
    render(<EmulatorSavesPanel importRequest={{ files: [first, second], id: 1 }} />);
    await screen.findByText("Import first.rw-emulator-save.json");
    try {
      submitImportForm();
      submitImportForm();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledTimes(1));
      expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);
    } finally {
      complete({ failed: [], imported: 1 });
    }
    await screen.findByText("Import second.rw-emulator-save.json");
    expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledWith(backupOf(first));
    expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledTimes(1);
  });

  it("names the stored save a dropped backup would replace", async () => {
    mocks.readEmulatorSave.mockResolvedValue({ ...SAVE, label: "Stored Game" });
    const json = new File([saveJson(SAVE.gameId)], "b.rw-emulator-save.json");
    render(<EmulatorSavesPanel importRequest={{ files: [json], id: 1 }} />);

    expect(await screen.findByText(/replaces the stored save for Stored Game/)).toBeTruthy();
    expect(mocks.readEmulatorSave).toHaveBeenCalledWith(SAVE.gameId);
  });

  it.each([
    { stored: "only an in-game save", state: undefined, warns: false },
    { stored: "a state in the same slot", state: SAVE.state, warns: true },
  ])("warns about a state-only backup only when it replaces a state ($stored)", async ({ state, warns }) => {
    mocks.readEmulatorSave.mockResolvedValue({ ...SAVE, state });
    const backup = { ...JSON.parse(saveJson(SAVE.gameId)), sram: undefined, state: "AQI=" };
    const json = new File([JSON.stringify(backup)], "b.rw-emulator-save.json");
    render(<EmulatorSavesPanel importRequest={{ files: [json], id: 1 }} />);

    await screen.findByText("Import b.rw-emulator-save.json");
    await waitFor(() => expect(mocks.readEmulatorSave).toHaveBeenCalledWith(SAVE.gameId));
    if (warns) expect(await screen.findByText(/replaces the stored save/)).toBeTruthy();
    else {
      await act(async () => undefined);
      expect(screen.queryByText(/replaces the stored save/)).toBeNull();
    }
  });

  it("shows no replace warning for a new game or an unreadable backup", async () => {
    render(<EmulatorSavesPanel importRequest={{ files: [new File(["x"], "bad.rw-emulator-save.json")], id: 1 }} />);
    await screen.findByText("Import bad.rw-emulator-save.json");

    expect(screen.queryByText(/replaces the stored save/)).toBeNull();
    expect(mocks.readEmulatorSave).not.toHaveBeenCalled();
    mocks.importEmulatorSaveBackups.mockRejectedValue(new Error("Invalid save export"));
    submitImportForm();
    expect((await screen.findByRole("alert")).textContent).toBe("Invalid save export");
  });

  it("shows that a dropped backup includes emulator settings without parsing it as a save", async () => {
    const settingsBlob = new Blob([createEmulatorSettingsExport()], { type: "application/json" });
    const saveBlob = new Blob([saveJson(SAVE.gameId)], { type: "application/json" });
    mocks.extractEmulatorSaveExports.mockResolvedValue([
      { blob: settingsBlob, name: "rom-weaver-emulator-settings.json" },
      { blob: saveBlob, name: `${SAVE.gameId}.rw-emulator-save.json` },
    ]);
    render(<EmulatorSavesPanel importRequest={{ files: [new File(["zip"], "rom-weaver-all-saves.zip")], id: 1 }} />);

    expect(await screen.findByText(/Includes emulator settings/)).toBeTruthy();
    expect(mocks.readEmulatorSave).toHaveBeenCalledTimes(1);
    expect(mocks.readEmulatorSave).toHaveBeenCalledWith(SAVE.gameId);
  });
});

describe("EmulatorSavesPanel import", () => {
  it("opens the hidden file picker from the import button", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const input = fileInput();
    if (!input) throw new Error("The panel rendered no file input");
    const click = vi.spyOn(input, "click").mockImplementation(() => undefined);

    fireEvent.click(screen.getByRole("button", { name: /Import save/ }));

    expect(click).toHaveBeenCalledTimes(1);
  });

  it("classifies a zip as a rom-weaver export and unpacks it before importing", async () => {
    mocks.extractEmulatorSaveExports.mockResolvedValue([{ blob: new Blob(["json"]), name: "a.json" }]);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "backup.zip", { type: "application/zip" }));
    await screen.findByText("backup.zip", { exact: false });
    expect(screen.queryByLabelText("ROM SHA-1")).toBeNull();

    fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form") as HTMLFormElement);

    await waitFor(() => expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledTimes(1));
    // Once to check which stored save it replaces, once to import it.
    expect(mocks.extractEmulatorSaveExports).toHaveBeenCalledTimes(2);
    expect(mocks.listEmulatorSaves).toHaveBeenCalledTimes(2);
  });

  it("restores every save of an Export all saves ZIP and says how many", async () => {
    const backups = ["a", "b", "c"].map((name) => ({ blob: new Blob([saveJson(name)]), name: `${name}.json` }));
    mocks.extractEmulatorSaveExports.mockResolvedValue(backups);
    mocks.readEmulatorSave.mockResolvedValueOnce(SAVE).mockResolvedValueOnce(undefined).mockResolvedValueOnce(SAVE);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "rom-weaver-all-saves.zip"));
    expect(await screen.findByText(/replaces the stored saves for 2 games/)).toBeTruthy();
    submitImportForm();

    expect(await screen.findByText("3 saves imported.")).toBeTruthy();
    expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledWith(backups);
  });

  it("names the files of a ZIP that could not be imported", async () => {
    mocks.extractEmulatorSaveExports.mockResolvedValue([{ blob: new Blob(["a"]), name: "a.json" }]);
    mocks.importEmulatorSaveBackups.mockResolvedValue({ failed: ["b.json"], imported: 1 });
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "backup.zip"));
    await screen.findByText("Import backup.zip");
    submitImportForm();

    expect(await screen.findByText("1 save imported.")).toBeTruthy();
    expect(screen.getByText("1 file could not be imported: b.json")).toBeTruthy();
  });

  it("imports a json export without unpacking it", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const file = new File(["{}"], "backup.json", { type: "application/json" });

    selectFile(file);
    fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form") as HTMLFormElement);

    await waitFor(() => expect(mocks.importEmulatorSaveBackups).toHaveBeenCalledWith(backupOf(file)));
    expect(mocks.extractEmulatorSaveExports).not.toHaveBeenCalled();
  });

  it("classifies a save state and requires the ROM SHA-1 before importing", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const file = new File(["state"], "game.state");

    selectFile(file);
    const submit = await screen.findByRole("button", { name: "Import" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("File type") as HTMLSelectElement).value).toBe("state");

    fireEvent.change(screen.getByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.submit(submit.closest("form") as HTMLFormElement);

    await waitFor(() =>
      expect(mocks.importEmulatorSavePart).toHaveBeenCalledWith({ data: file, part: "state", sha1: "abc123" }),
    );
  });

  it("warns when a raw part would replace the stored part for that SHA-1", async () => {
    mocks.readEmulatorSave.mockResolvedValue(SAVE);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["sram"], "game.srm"));
    fireEvent.change(await screen.findByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
    expect(screen.queryByText(/replaces the stored save/)).toBeNull();
    fireEvent.change(screen.getByLabelText("ROM SHA-1"), { target: { value: SAVE.gameId.toUpperCase() } });

    expect(await screen.findByText(/replaces the stored save for Sample Game/)).toBeTruthy();
    expect(mocks.readEmulatorSave).toHaveBeenCalledWith(SAVE.gameId);
  });

  it("imports a .ps2 file as the shared PS2 memory card without a ROM SHA-1, and lists that card without one", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    onTestFinished(() => {
      delete document.documentElement.dataset.alphaToolsEnabled;
    });
    const ps2Card = { ...SAVE, gameId: "ps2-memory-card", label: "PlayStation 2 memory card", state: undefined };
    mocks.listEmulatorSaves.mockResolvedValue([ps2Card]);
    mocks.readEmulatorSave.mockResolvedValue(ps2Card);
    mocks.importPs2MemoryCard.mockResolvedValue(ps2Card);
    render(<EmulatorSavesPanel />);
    await screen.findByText("PlayStation 2 memory card");
    expect(screen.queryByText(/ROM SHA-1/)).toBeNull();
    const file = new File(["card"], "Memory Card 1.ps2");

    selectFile(file);

    expect(((await screen.findByLabelText("File type")) as HTMLSelectElement).value).toBe("ps2Card");
    expect(screen.queryByLabelText("ROM SHA-1")).toBeNull();
    expect(await screen.findByText(/replaces the stored save for PlayStation 2 memory card/)).toBeTruthy();
    expect(mocks.readEmulatorSave).toHaveBeenCalledWith("ps2-memory-card");
    submitImportForm();
    await waitFor(() => expect(mocks.importPs2MemoryCard).toHaveBeenCalledWith(file));
    expect(mocks.importEmulatorSavePart).not.toHaveBeenCalled();
  });

  it("offers a PS2 memory card import while alpha tools are off", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["card"], "Memory Card 1.ps2"));

    const kinds = (await screen.findByLabelText("File type")) as HTMLSelectElement;
    expect(kinds.value).toBe("ps2Card");
    expect([...kinds.options].map((option) => option.value)).toContain("ps2Card");
  });

  it("converts a save whose name says its system, and sends a GameCube save to the Test page", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const importFile = async (name: string) => {
      const file = new File(["save"], name);
      selectFile(file);
      fireEvent.change(await screen.findByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
      submitImportForm();
      return file;
    };
    const bytes = new Uint8Array([1, 2]);
    mocks.convertPlayerSave.mockResolvedValueOnce({ bytes, warnings: [] });
    const eeprom = await importFile("mario.eep");
    await waitFor(() =>
      expect(mocks.importEmulatorSavePart).toHaveBeenCalledWith({ data: bytes, part: "sram", sha1: "abc123" }),
    );
    expect(mocks.convertPlayerSave).toHaveBeenCalledWith([eeprom], { core: "n64" });

    mocks.convertPlayerSave.mockResolvedValueOnce({ cardFiles: [], warnings: [] });
    await waitFor(() => expect(screen.queryByLabelText("ROM SHA-1")).toBeNull());
    await importFile("melee.gci");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Drop it in the Emulator/);
    expect(mocks.importEmulatorSavePart).toHaveBeenCalledTimes(1);
  });

  it("takes a save out of a wrapper that its name does not say", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const file = new File(["wrapped"], "game.sps");
    mocks.readRawSave.mockResolvedValueOnce({ bytes: new Uint8Array([3]), warnings: ["its byte order is unknown"] });
    selectFile(file);
    fireEvent.change(await screen.findByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
    submitImportForm();
    await waitFor(() =>
      expect(mocks.importEmulatorSavePart).toHaveBeenCalledWith({
        data: new Uint8Array([3]),
        part: "sram",
        sha1: "abc123",
      }),
    );
    expect(mocks.readRawSave).toHaveBeenCalledWith(file);
    expect(await screen.findByText(/its byte order is unknown/)).toBeTruthy();
  });

  it("adds a PS2 export to the stored card and says what it replaces there", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    onTestFinished(() => {
      delete document.documentElement.dataset.alphaToolsEnabled;
    });
    mocks.readEmulatorSave.mockResolvedValue({
      ...SAVE,
      gameId: "ps2-memory-card",
      label: "PlayStation 2 memory card",
    });
    const card = new Uint8Array([5]);
    mocks.convertPlayerSave.mockResolvedValueOnce({ bytes: card, warnings: [] });
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const file = new File(["export"], "game.max");
    selectFile(file);
    expect(await screen.findByText(/Importing adds this save to PlayStation 2 memory card/)).toBeTruthy();
    submitImportForm();
    await waitFor(() => expect(mocks.importPs2MemoryCard).toHaveBeenCalledWith(card));
    expect(mocks.convertPlayerSave).toHaveBeenCalledWith([file], {
      core: "tabstationtoo",
      readPs2Card: mocks.readStoredPs2MemoryCard,
    });
  });

  it("defaults an unrecognized extension to SRAM", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["sram"], "game.srm"));

    expect(((await screen.findByLabelText("File type")) as HTMLSelectElement).value).toBe("sram");
    expect(screen.getByLabelText("ROM SHA-1")).toBeTruthy();
  });

  it("closes the import form on cancel", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["sram"], "game.srm"));
    fireEvent.change(await screen.findByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByLabelText("File type")).toBeNull();
  });

  it("keeps the import form open and reports the reason when the import fails", async () => {
    mocks.importEmulatorSavePart.mockRejectedValue("sha1 does not match any ROM");
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["sram"], "game.srm"));
    fireEvent.change(await screen.findByLabelText("ROM SHA-1"), { target: { value: "abc123" } });
    fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form") as HTMLFormElement);

    expect((await screen.findByRole("alert")).textContent).toBe("sha1 does not match any ROM");
    expect(screen.getByLabelText("File type")).toBeTruthy();
  });

  it("ignores a change event that selected no file", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const input = fileInput();
    if (!input) throw new Error("The panel rendered no file input");

    fireEvent.change(input);

    expect(screen.queryByLabelText("File type")).toBeNull();
  });

  it("imports a standalone settings export and confirms it", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const file = new File([createEmulatorSettingsExport()], "rom-weaver-emulator-settings.rw-emulator-settings.json", {
      type: "application/json",
    });

    selectFile(file);

    expect(((await screen.findByLabelText("File type")) as HTMLSelectElement).value).toBe("settings");
    expect(await screen.findByText(/Includes emulator settings/)).toBeTruthy();
    expect(mocks.readEmulatorSave).not.toHaveBeenCalled();
    submitImportForm();

    expect(await screen.findByText("Emulator settings imported.")).toBeTruthy();
    expect(mocks.importEmulatorSaveBackups).not.toHaveBeenCalled();
  });

  it("reports a standalone settings write failure without changing the current settings", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
    const file = new File([createEmulatorSettingsExport()], "custom.rw-emulator-settings.json");
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom" });
    render(<EmulatorSavesPanel />);
    selectFile(file);
    await screen.findByText(/Includes emulator settings/);

    const storage = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
    });
    try {
      submitImportForm();
      expect((await screen.findByRole("alert")).textContent).toBe("Storage quota exceeded");
      expect(screen.queryByText("Emulator settings imported.")).toBeNull();
      expect(readEmulatorSettings().global.options.shader).toBe("crt-geom");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("auto-selects the settings kind for a dropped settings export", async () => {
    const file = new File([createEmulatorSettingsExport()], "rom-weaver-emulator-settings.rw-emulator-settings.json");
    render(<EmulatorSavesPanel importRequest={{ files: [file], id: 1 }} />);

    expect(((await screen.findByLabelText("File type")) as HTMLSelectElement).value).toBe("settings");
    expect(await screen.findByText(/Includes emulator settings/)).toBeTruthy();
  });

  it("confirms saves and emulator settings imported together", async () => {
    mocks.extractEmulatorSaveExports.mockResolvedValue([
      { blob: new Blob(["{}"]), name: `${SAVE.gameId}.rw-emulator-save.json` },
      { blob: new Blob([createEmulatorSettingsExport()]), name: "rom-weaver-emulator-settings.json" },
    ]);
    mocks.importEmulatorSaveBackups.mockResolvedValue({ failed: [], imported: 2, importedSettings: true });
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "rom-weaver-all-saves.zip", { type: "application/zip" }));
    expect(await screen.findByText(/Includes emulator settings/)).toBeTruthy();
    submitImportForm();

    expect(await screen.findByText("2 saves and emulator settings imported.")).toBeTruthy();
  });
});

describe("EmulatorSavesPanel in German", () => {
  it("translates the heading, row details, and actions", async () => {
    await preloadCatalog("de");
    render(
      <RomWeaverSettingsProvider settings={{ language: "de" }}>
        <EmulatorSavesPanel />
      </RomWeaverSettingsProvider>,
    );
    expect(await screen.findByText("Emulator-Spielstände")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Exportieren/u })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Löschen/u })).toBeTruthy();
    expect(screen.getByText(/Savestate: .* · In-Game-Spielstand: /u)).toBeTruthy();
  });
});

it("downloads all saves from the panel and reuses a prepared backup after a blocked download", async () => {
  mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Download blocked"));
  render(<EmulatorSavesPanel />);
  await screen.findByText("Sample Game");
  fireEvent.click(screen.getByRole("button", { name: "Export all saves" }));
  expect(await screen.findByText("Download blocked")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Export all saves" }));
  await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(2));
  expect(mocks.exportAllEmulatorSaves).toHaveBeenCalledOnce();
});

it("rebuilds the prepared Export all saves backup after emulator settings change", async () => {
  mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Download blocked"));
  render(<EmulatorSavesPanel />);
  await screen.findByText("Sample Game");

  fireEvent.click(screen.getByRole("button", { name: "Export all saves" }));
  expect(await screen.findByText("Download blocked")).toBeTruthy();
  expect(mocks.exportAllEmulatorSaves).toHaveBeenCalledOnce();

  await act(async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
  });
  fireEvent.click(await screen.findByRole("button", { name: "Export saves & settings" }));

  await waitFor(() => expect(mocks.exportAllEmulatorSaves).toHaveBeenCalledTimes(2));
});

describe("EmulatorSavesPanel stale results", () => {
  const importButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Import" });

  it("keeps Import unavailable until the replaced saves are known for the file now picked", async () => {
    const lookups: ((backups: never[]) => void)[] = [];
    mocks.extractEmulatorSaveExports.mockImplementation(() => new Promise<never[]>((resolve) => lookups.push(resolve)));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "first.zip"));
    selectFile(new File(["zip"], "second.zip"));
    await act(async () => lookups[0]?.([]));
    expect(importButton().disabled).toBe(true);

    await act(async () => lookups[1]?.([]));
    expect(importButton().disabled).toBe(false);
  });

  it.each(["file", "SHA-1", "slot"])("turns Import off again for another %s until it is looked up", async (change) => {
    let finish: () => void = () => undefined;
    const lookUp = () => new Promise<never>((resolve) => (finish = () => resolve([] as never)));
    mocks.readEmulatorSave.mockImplementation(lookUp);
    mocks.extractEmulatorSaveExports.mockImplementation(lookUp);
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    selectFile(new File(["save"], change === "file" ? "first.zip" : "game.state"));
    const typeSha1 = (value: string) => fireEvent.change(screen.getByLabelText("ROM SHA-1"), { target: { value } });
    if (change !== "file") typeSha1(SAVE.gameId);
    await act(async () => finish());
    expect(importButton().disabled).toBe(false);

    if (change === "file") selectFile(new File(["save"], "second.zip"));
    else if (change === "SHA-1") typeSha1("f".repeat(40));
    else fireEvent.change(screen.getByLabelText("Slot"), { target: { value: "2" } });
    expect(importButton().disabled).toBe(true);

    await act(async () => finish());
    expect(importButton().disabled).toBe(false);
  });

  it("makes Import available when the replaced-save lookup fails", async () => {
    mocks.extractEmulatorSaveExports.mockRejectedValue(new Error("damaged"));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");

    selectFile(new File(["zip"], "damaged.zip"));

    await waitFor(() => expect(importButton().disabled).toBe(false));
  });

  const refuseExport = async () => {
    mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Share refused"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await screen.findByRole("alert");
  };

  it.each(["import", "delete"])("drops a prepared export after an %s", async (change) => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    await refuseExport();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();

    if (change === "import") {
      selectFile(new File(["{}"], "backup.json"));
      await waitFor(() => expect(importButton().disabled).toBe(false));
      fireEvent.click(importButton());
    } else {
      fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    }

    expect(await screen.findByRole("button", { name: "Export" })).toBeTruthy();
  });

  const storeNewerSave = () => {
    for (const [observer] of mocks.registerEmulatorSaveSyncObserver.mock.calls) {
      observer({ gameId: SAVE.gameId, kind: "sram", data: new Uint8Array([2]) });
    }
  };

  it("does not keep an export that a newer save overtook while it was built", async () => {
    let refuse: (reason: Error) => void = () => undefined;
    mocks.triggerBrowserDownload.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalled());

    act(storeNewerSave);
    await act(async () => refuse(new Error("Share refused")));

    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("drops a prepared export when the player stores a newer save", async () => {
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    await refuseExport();

    act(storeNewerSave);

    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("does not keep an all-saves ZIP that a newer save overtook while it was built", async () => {
    let finish: () => void = () => undefined;
    mocks.exportAllEmulatorSaves.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve(EXPORT_BLOB))),
    );
    mocks.triggerBrowserDownload.mockRejectedValueOnce(new Error("Share refused"));
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    const exportAll = screen.getByRole("button", { name: "Export all saves" });
    fireEvent.click(exportAll);

    act(storeNewerSave);
    await act(async () => finish());
    await screen.findByText("Share refused");
    fireEvent.click(exportAll);

    await waitFor(() => expect(mocks.triggerBrowserDownload).toHaveBeenCalledTimes(2));
    expect(mocks.exportAllEmulatorSaves).toHaveBeenCalledTimes(2);
  });

  it("disables the delete confirmation while the save is being exported", async () => {
    let finish: (value: typeof EXPORT_BLOB) => void = () => undefined;
    mocks.compressEmulatorSaveExport.mockImplementation(
      () => new Promise((resolve) => (finish = resolve as typeof finish)),
    );
    render(<EmulatorSavesPanel />);
    await screen.findByText("Sample Game");
    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    const dialog = within(screen.getByRole("dialog"));
    const confirm = dialog.getByRole<HTMLButtonElement>("button", { name: "Delete" });

    fireEvent.click(dialog.getByRole("button", { name: "Export" }));
    expect(confirm.disabled).toBe(true);
    await waitFor(() => expect(mocks.compressEmulatorSaveExport).toHaveBeenCalled());

    await act(async () => finish(EXPORT_BLOB));
    expect(confirm.disabled).toBe(false);
  });
});

it("names the games that Export all left out of the backup", async () => {
  mocks.exportAllEmulatorSaves.mockResolvedValueOnce({
    blob: new Blob(["zip"]),
    fileName: "rom-weaver-all-saves.zip",
    skippedGames: ["Big Game", "Broken Game"],
  });
  render(<EmulatorSavesPanel />);
  await screen.findByText("Sample Game");
  fireEvent.click(screen.getByRole("button", { name: "Export all saves" }));
  expect(await screen.findByText(/not in the backup: Big Game, Broken Game\./u)).toBeTruthy();
  expect(mocks.triggerBrowserDownload).toHaveBeenCalledOnce();
});
