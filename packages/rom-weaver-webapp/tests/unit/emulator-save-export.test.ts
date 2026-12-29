// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  compressEmulatorSaveExport,
  exportAllEmulatorSaves,
  exportEmulatorSettingsFile,
  extractEmulatorSaveExports,
  getCompressedFileName,
  importEmulatorSaveBackups,
} from "../../src/storage/browser/emulator-save-export.ts";
import {
  createDefaultEmulatorSettingsStore,
  EMULATOR_SETTINGS_EXPORT_FORMAT,
  EMULATOR_SETTINGS_STANDALONE_FILE_NAME,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  serializeEmulatorSettingsExport,
} from "../../src/storage/browser/emulator-settings-schema.ts";
import { readEmulatorSettings, setEmulatorOption } from "../../src/storage/browser/emulator-settings.ts";

const saveMocks = vi.hoisted(() => ({ storeImportedEmulatorSave: vi.fn(), listEmulatorSaves: vi.fn() }));
vi.mock("../../src/storage/browser/emulator-saves.ts", async (original) => ({
  ...(await original<typeof import("../../src/storage/browser/emulator-saves.ts")>()),
  storeImportedEmulatorSave: saveMocks.storeImportedEmulatorSave,
  listEmulatorSaves: saveMocks.listEmulatorSaves,
}));

const create = vi.fn();
const probe = vi.fn();
const extract = vi.fn();
const getBlob = vi.fn();
const dispose = vi.fn();

vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: {
    compression: { create, extract, probe },
    publicOutput: { getBlob },
  },
}));

const output = { dispose, fileName: "save.rw-emulator-save.zip" };

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  create.mockResolvedValue({ output });
  probe.mockResolvedValue({ entries: [{ fileName: "save.rw-emulator-save.json" }] });
  extract.mockResolvedValue({ outputs: [output] });
  getBlob.mockResolvedValue(new Blob(["compressed"]));
  dispose.mockResolvedValue(undefined);
});

const customSettingsStore = () => {
  const store = createDefaultEmulatorSettingsStore();
  store.global.options = { shader: "sabr" };
  return store;
};

describe("emulator save export compression", () => {
  it("changes the JSON export name to a ZIP name", () => {
    expect(getCompressedFileName("game.rw-emulator-save.json")).toBe("game.rw-emulator-save.zip");
    expect(getCompressedFileName("")).toBe("emulator-save.rw-emulator-save.zip");
  });

  it("compresses the JSON export with rom-weaver's ZIP runtime", async () => {
    const result = await compressEmulatorSaveExport({
      blob: new Blob(["save"]),
      fileName: "game.rw-emulator-save.json",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        format: "zip",
        options: { outputName: "game.rw-emulator-save.zip" },
      }),
    );
    expect(result).toEqual({ blob: expect.any(Blob), fileName: output.fileName });
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("extracts the exported JSON entry from a ZIP with rom-weaver", async () => {
    const result = await extractEmulatorSaveExports(new Blob(["zip"]));

    expect(probe).toHaveBeenCalledWith({
      format: "zip",
      options: { interactiveSelectionEnabled: false },
      source: expect.any(Blob),
    });
    expect(extract).toHaveBeenCalledWith({
      entries: ["save.rw-emulator-save.json"],
      format: "zip",
      options: { directExtract: true },
      source: expect.any(Blob),
    });
    expect(result).toEqual([{ blob: expect.any(Blob), name: "save.rw-emulator-save.json" }]);
    expect(result[0]?.blob).toBeInstanceOf(Blob);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("extracts every save of an Export all saves ZIP, and nothing else in it", async () => {
    const names = ["a", "b", "c"].map((letter) => `${letter.repeat(40)}.rw-emulator-save.json`);
    probe.mockResolvedValue({
      entries: [...names, "readme.txt", `__MACOSX/._${names[0]}`].map((fileName) => ({ fileName })),
    });

    const result = await extractEmulatorSaveExports(new Blob(["zip"]));

    expect(result.map(({ name }) => name)).toEqual(names);
    expect(extract.mock.calls.map(([request]) => request.entries)).toEqual(names.map((name) => [name]));
    expect(dispose).toHaveBeenCalledTimes(3);
  });

  it("extracts emulator settings alongside saves from an Export all saves ZIP", async () => {
    probe.mockResolvedValue({
      entries: [
        { fileName: "rom-weaver-emulator-settings.json" },
        { fileName: `${"a".repeat(40)}.rw-emulator-save.json` },
      ],
    });
    extract.mockResolvedValueOnce({ outputs: [output] }).mockResolvedValueOnce({ outputs: [output] });

    const result = await extractEmulatorSaveExports(new Blob(["zip"]));

    expect(result.map(({ name }) => name)).toEqual([
      "rom-weaver-emulator-settings.json",
      `${"a".repeat(40)}.rw-emulator-save.json`,
    ]);
  });

  it("refuses a ZIP with no save or settings export JSON in it", async () => {
    probe.mockResolvedValue({ entries: [{ fileName: "readme.txt" }] });
    await expect(extractEmulatorSaveExports(new Blob(["zip"]))).rejects.toThrow(
      "contains no save or settings export JSON",
    );
  });
});

it("exports every save as a separately restorable JSON, with unique SHA-1 filenames", async () => {
  saveMocks.listEmulatorSaves.mockResolvedValue(
    ["a", "b"].map((letter) => ({
      gameId: letter.repeat(40),
      gameName: letter.repeat(40),
      label: "same name.nes",
      sram: new Uint8Array([1, 2]),
      updatedAt: 1,
    })),
  );
  await exportAllEmulatorSaves();
  const request = create.mock.calls[0]?.[0];
  if (!request) throw new Error("The backup did not call the ZIP runtime");
  expect(request.options.outputName).toBe("rom-weaver-all-saves.zip");
  expect(request.entries).toHaveLength(2);
  for (const [index, entry] of request.entries.entries()) {
    const json = JSON.parse(new TextDecoder().decode(entry.arrayBuffer));
    const gameId = String.fromCharCode(97 + index).repeat(40);
    expect(json).toMatchObject({ gameId, sram: "AQI=" });
    expect(entry.fileName).toBe(`${gameId}.rw-emulator-save.json`);
  }
});

it("leaves out a record that holds only the place Stop kept, which no import takes", async () => {
  const [stopped, saved] = ["a".repeat(40), "b".repeat(40)];
  saveMocks.listEmulatorSaves.mockResolvedValue([
    { gameId: stopped, gameName: stopped, label: "a.nes", stop: { key: "k", savedAt: 1, size: 1 }, updatedAt: 2 },
    { gameId: saved, gameName: saved, label: "b.nes", sram: new Uint8Array([1, 2]), updatedAt: 1 },
  ]);
  await exportAllEmulatorSaves();
  const entries = create.mock.calls[0]?.[0].entries;
  expect(entries.map(({ fileName }: { fileName: string }) => fileName)).toEqual([`${saved}.rw-emulator-save.json`]);
});

it("backs up a conflicting copy under its own ID, so restoring the backup never replaces the stored save", async () => {
  const gameId = `${"a".repeat(40)}-conflict`;
  saveMocks.listEmulatorSaves.mockResolvedValue([
    { gameId, gameName: gameId, label: "game.nes (conflicting copy)", sram: new Uint8Array([1, 2]), updatedAt: 1 },
  ]);
  await exportAllEmulatorSaves();
  const entry = create.mock.calls[0]?.[0].entries[0];
  expect(JSON.parse(new TextDecoder().decode(entry.arrayBuffer))).toMatchObject({ gameId });
});

describe("emulator settings export", () => {
  it("creates a standalone settings file with the JSON format and standalone name", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });

    const exported = exportEmulatorSettingsFile();

    expect(exported.fileName).toBe(EMULATOR_SETTINGS_STANDALONE_FILE_NAME);
    expect(exported.blob.type).toBe("application/json");
    expect(JSON.parse(await exported.blob.text())).toMatchObject({
      format: EMULATOR_SETTINGS_EXPORT_FORMAT,
      settings: { global: { options: { shader: "sabr" } } },
      version: 1,
    });
  });

  it("adds emulator settings to Export all saves when custom settings exist", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
    const gameId = "a".repeat(40);
    saveMocks.listEmulatorSaves.mockResolvedValue([
      { gameId, gameName: gameId, label: "a.nes", sram: new Uint8Array([1, 2]), updatedAt: 1 },
    ]);

    await exportAllEmulatorSaves();

    const request = create.mock.calls[0]?.[0];
    expect(request.options.outputName).toBe("rom-weaver-all-saves.zip");
    expect(request.entries.map(({ fileName }: { fileName: string }) => fileName)).toEqual([
      `${gameId}.rw-emulator-save.json`,
      "rom-weaver-emulator-settings.json",
    ]);
    const settingsEntry = request.entries.find(
      ({ fileName }: { fileName: string }) => fileName === "rom-weaver-emulator-settings.json",
    );
    expect(JSON.parse(new TextDecoder().decode(settingsEntry.arrayBuffer))).toMatchObject({
      format: EMULATOR_SETTINGS_EXPORT_FORMAT,
      settings: { global: { options: { shader: "sabr" } } },
    });
  });

  it("exports custom emulator settings even when there are no saves", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });
    saveMocks.listEmulatorSaves.mockResolvedValue([]);

    await exportAllEmulatorSaves();

    const entries = create.mock.calls[0]?.[0].entries;
    expect(entries.map(({ fileName }: { fileName: string }) => fileName)).toEqual([
      "rom-weaver-emulator-settings.json",
    ]);
  });

  it("refuses to export when there are neither saves nor custom emulator settings", async () => {
    saveMocks.listEmulatorSaves.mockResolvedValue([]);
    await expect(exportAllEmulatorSaves()).rejects.toThrow("There are no emulator saves or settings to export.");
  });

  it("keeps a single-game export save-only even with custom emulator settings", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "sabr" });

    await compressEmulatorSaveExport({ blob: new Blob(["save"]), fileName: "game.rw-emulator-save.json" });

    const entries = create.mock.calls[0]?.[0].entries;
    expect(entries.map(({ fileName }: { fileName: string }) => fileName)).toEqual(["game.rw-emulator-save.json"]);
  });
});

describe("restoring the saves of a backup", () => {
  const savePayload = (gameId: string) =>
    JSON.stringify({ format: "rom-weaver-emulator-save", gameId, gameName: gameId, sram: "AQI=", version: 1 });
  const backups = ["a", "b", "c"].map((id) => ({
    blob: new Blob([savePayload(id)]),
    name: `${id}.json`,
  }));

  it("stores every save and counts them", async () => {
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({});
    expect(await importEmulatorSaveBackups(backups)).toEqual({ failed: [], imported: 3, importedSettings: false });
    expect(saveMocks.storeImportedEmulatorSave.mock.calls.map(([save]) => save.gameId)).toEqual(["a", "b", "c"]);
  });

  it("goes on past a save it cannot store, names it, and logs why", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({}).mockRejectedValueOnce(new Error("not a save"));
    expect(await importEmulatorSaveBackups(backups)).toEqual({
      failed: ["a.json"],
      imported: 2,
      importedSettings: false,
    });
    expect(
      warn.mock.calls
        .flat()
        .map((part) => JSON.stringify(part))
        .join(" "),
    ).toContain("not a save");
  });

  it("reports the first reason when it can store none", async () => {
    saveMocks.storeImportedEmulatorSave.mockReset();
    saveMocks.storeImportedEmulatorSave
      .mockRejectedValueOnce(new Error("not a save"))
      .mockRejectedValue(new Error("other"));
    await expect(importEmulatorSaveBackups(backups)).rejects.toThrow("not a save");
  });

  it("restores saves and emulator settings from a combined backup without wiping other games' overrides", async () => {
    const gameId = "a".repeat(40);
    const saveBlob = new Blob([
      JSON.stringify({
        format: "rom-weaver-emulator-save",
        gameId,
        gameName: gameId,
        label: "a.nes",
        sram: "AQI=",
        version: 3,
      }),
    ]);
    const incoming = createDefaultEmulatorSettingsStore();
    incoming.global.options = { shader: "sabr" };
    incoming.systems = { nes: { options: { shader: "crt-beam" } } };
    incoming.games["b".repeat(40)] = { options: { yabause_addon_cartridge: "4M_ram" }, updatedAt: 1 };
    const localSha = "c".repeat(40);
    setEmulatorOption({ kind: "game", sha1: localSha }, { name: "shader", value: "crt-geom" });
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({});

    const result = await importEmulatorSaveBackups([
      { blob: saveBlob, name: `${gameId}.rw-emulator-save.json` },
      {
        blob: new Blob([serializeEmulatorSettingsExport(incoming)], { type: "application/json" }),
        name: "rom-weaver-emulator-settings.json",
      },
    ]);

    expect(result).toEqual({ failed: [], imported: 1, importedSettings: true });
    expect(saveMocks.storeImportedEmulatorSave).toHaveBeenCalledTimes(1);
    expect(saveMocks.storeImportedEmulatorSave).toHaveBeenCalledWith(expect.objectContaining({ gameId }));
    const stored = readEmulatorSettings();
    expect(stored.global.options).toEqual({ shader: "sabr" });
    expect(stored.systems.nes?.options).toEqual({ shader: "crt-beam" });
    expect(stored.games["b".repeat(40)]?.options).toEqual({ yabause_addon_cartridge: "4M_ram" });
    expect(stored.games[localSha]?.options).toEqual({ shader: "crt-geom" });
  });

  it("imports a settings-only backup by its JSON format even with a generic name", async () => {
    const incoming = createDefaultEmulatorSettingsStore();
    incoming.global.aspectRatio = "16:9";

    const result = await importEmulatorSaveBackups([
      { blob: new Blob([serializeEmulatorSettingsExport(incoming)]), name: "settings.json" },
    ]);

    expect(result).toEqual({ failed: [], imported: 0, importedSettings: true });
    expect(saveMocks.storeImportedEmulatorSave).not.toHaveBeenCalled();
    expect(readEmulatorSettings().global.aspectRatio).toBe("16:9");
  });

  it("still imports an old save-only backup cleanly", async () => {
    const gameId = "a".repeat(40);
    const blob = new Blob([
      JSON.stringify({
        format: "rom-weaver-emulator-save",
        gameId,
        gameName: gameId,
        sram: "AQI=",
        version: 1,
      }),
    ]);
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({});

    const result = await importEmulatorSaveBackups([{ blob, name: `${gameId}.rw-emulator-save.json` }]);

    expect(result).toEqual({ failed: [], imported: 1, importedSettings: false });
    expect(saveMocks.storeImportedEmulatorSave).toHaveBeenCalledWith(expect.objectContaining({ gameId }));
  });

  it("reports a malformed settings backup without stopping save imports", async () => {
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({});

    const result = await importEmulatorSaveBackups([
      { blob: new Blob(["not json"]), name: "rom-weaver-emulator-settings.json" },
      { blob: new Blob([savePayload("a")]), name: "a.rw-emulator-save.json" },
    ]);

    expect(result).toEqual({
      failed: ["rom-weaver-emulator-settings.json"],
      imported: 1,
      importedSettings: false,
    });
    expect(saveMocks.storeImportedEmulatorSave).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid settings JSON instead of importing it as a save", async () => {
    const blob = new Blob([
      JSON.stringify({
        format: EMULATOR_SETTINGS_EXPORT_FORMAT,
        settings: { global: "bad" },
        version: 1,
      }),
    ]);

    await expect(importEmulatorSaveBackups([{ blob, name: "settings.json" }])).rejects.toThrow(
      "Invalid emulator settings",
    );
    expect(saveMocks.storeImportedEmulatorSave).not.toHaveBeenCalled();
  });

  it("rejects oversized settings JSON", async () => {
    const content = `${serializeEmulatorSettingsExport(customSettingsStore())}${" ".repeat(MAX_EMULATOR_SETTINGS_IMPORT_BYTES)}`;
    const blob = new Blob([content], { type: "application/json" });

    await expect(importEmulatorSaveBackups([{ blob, name: "settings.json" }])).rejects.toThrow("too large");
    await expect(importEmulatorSaveBackups([{ blob, name: "rom-weaver-emulator-settings.json" }])).rejects.toThrow(
      "too large",
    );
    expect(saveMocks.storeImportedEmulatorSave).not.toHaveBeenCalled();
  });
  it("rejects an oversized generic backup before reading its JSON", async () => {
    const blob = new Blob();
    Object.defineProperty(blob, "size", { value: 128 * 1024 * 1024 + 1 });
    const read = vi.spyOn(blob, "text");

    await expect(importEmulatorSaveBackups([{ blob, name: "generic.json" }])).rejects.toThrow("too large");
    expect(read).not.toHaveBeenCalled();
  });

  it("still reads one save backup above the settings size limit", async () => {
    const blob = new Blob([savePayload("a"), " ".repeat(MAX_EMULATOR_SETTINGS_IMPORT_BYTES)]);
    const read = vi.spyOn(blob, "text");
    saveMocks.storeImportedEmulatorSave.mockResolvedValue({});

    await expect(importEmulatorSaveBackups([{ blob, name: "generic.json" }])).resolves.toMatchObject({
      imported: 1,
      importedSettings: false,
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reads a renamed settings backup once", async () => {
    const blob = new Blob([serializeEmulatorSettingsExport(customSettingsStore())]);
    const read = vi.spyOn(blob, "text");

    await expect(importEmulatorSaveBackups([{ blob, name: "generic.json" }])).resolves.toMatchObject({
      importedSettings: true,
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reports a settings storage failure and preserves current settings", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom" });
    const storage = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
    });
    const blob = new Blob([serializeEmulatorSettingsExport(customSettingsStore())]);

    try {
      await expect(importEmulatorSaveBackups([{ blob, name: "generic.json" }])).rejects.toThrow(
        "Storage quota exceeded",
      );
      saveMocks.storeImportedEmulatorSave.mockResolvedValue({});
      await expect(importEmulatorSaveBackups([{ blob, name: "generic.json" }, ...backups])).resolves.toEqual({
        failed: ["generic.json"],
        imported: 3,
        importedSettings: false,
      });
      expect(readEmulatorSettings().global.options).toEqual({ shader: "crt-geom" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses to export settings past the restore limit from either entry point", async () => {
    const store = customSettingsStore();
    for (let index = 0; index < 1500; index += 1) {
      store.games[index.toString(16).padStart(40, "0")] = { label: "é".repeat(400), updatedAt: 1 };
    }
    localStorage.setItem("rom-weaver-emulator-settings", JSON.stringify(store));
    saveMocks.listEmulatorSaves.mockResolvedValue([]);

    expect(() => exportEmulatorSettingsFile()).toThrow("too large");
    await expect(exportAllEmulatorSaves()).rejects.toThrow("too large");
    expect(create).not.toHaveBeenCalled();
  });
});

it("leaves a game whose states cannot be read out of the backup, and names it", async () => {
  const save = (letter: string, label: string) => ({
    gameId: letter.repeat(40),
    gameName: letter.repeat(40),
    label,
    sram: new Uint8Array([1]),
    updatedAt: 1,
  });
  const broken = { ...save("a", "Broken Game"), slots: [{ key: "missing", savedAt: 1, size: 1, slot: 2 }] };
  saveMocks.listEmulatorSaves.mockResolvedValue([broken, save("b", "Good Game")]);

  const result = await exportAllEmulatorSaves();

  expect(result.skippedGames).toEqual(["Broken Game"]);
  const request = create.mock.calls[0]?.[0];
  expect(request.entries.map((entry: { fileName: string }) => entry.fileName)).toEqual([
    `${"b".repeat(40)}.rw-emulator-save.json`,
  ]);

  saveMocks.listEmulatorSaves.mockResolvedValue([broken]);
  await expect(exportAllEmulatorSaves()).rejects.toThrow("Could not export Broken Game");
});
