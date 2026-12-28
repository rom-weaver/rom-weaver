import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLocalFolderSavesHandle,
  forgetLocalFolderMount,
  isSameDirectoryHandle,
  listLocalFolderSyncMeta,
  migrateLocalFolderSyncMeta,
  pickLocalRomsDirectory,
  pickLocalSavesDirectory,
  readLocalFolderMount,
  readLocalFolderMountStatus,
  readLocalFolderSyncMeta,
  reconnectLocalFolder,
  reconnectLocalSavesFolder,
  saveRomsDirectoryHandle,
  saveSavesDirectoryHandle,
  setLocalFolderSavesSyncEnabled,
  writeLocalFolderSyncMeta,
  type LocalFolderSyncMeta,
} from "../../src/storage/browser/local-folder-store.ts";
import { createFakeDirectory, installLocalFolderGlobals } from "./local-folder-fixture.ts";

const syncMeta = (saveId: string, overrides: Partial<LocalFolderSyncMeta> = {}): LocalFolderSyncMeta => ({
  saveId,
  romRelativePath: "games/game.gb",
  saveBasePath: "games/game",
  syncSram: true,
  updatedAt: 100,
  ...overrides,
});

let roms: ReturnType<typeof createFakeDirectory>;
let romsChild: ReturnType<typeof createFakeDirectory>;
let saves: ReturnType<typeof createFakeDirectory>;
let globals: ReturnType<typeof installLocalFolderGlobals>;

beforeEach(() => {
  vi.clearAllMocks();
  roms = createFakeDirectory("roms");
  romsChild = createFakeDirectory("roms-child");
  saves = createFakeDirectory("saves");
  globals = installLocalFolderGlobals({ directories: { roms, saves } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const mountRoms = async (directory = roms) => {
  globals.window.showDirectoryPicker.mockResolvedValueOnce(directory.handle);
  const mounted = await pickLocalRomsDirectory();
  expect(mounted).not.toBeNull();
  return mounted as NonNullable<typeof mounted>;
};

describe("local folder store", () => {
  it("persists a mounted ROMs folder and optional saves subfolder in IndexedDB", async () => {
    const mount = await mountRoms();
    expect(mount).toMatchObject({
      version: 1,
      romsFolderName: "roms",
      savesSyncEnabled: false,
    });
    const persisted = await readLocalFolderMount();
    expect(persisted?.romsFolderName).toBe("roms");
    expect(await isSameDirectoryHandle(persisted?.romsHandle, roms.handle)).toBe(true);
    expect(globals.window.showDirectoryPicker).toHaveBeenCalledWith(
      expect.objectContaining({ id: "rom-weaver-local-roms", mode: "read" }),
    );

    roms.addDirectory("saves");
    const savesNode = roms.getDirectoryNode("saves");
    globals.window.showDirectoryPicker.mockResolvedValueOnce(savesNode.handle);
    const mountedSaves = await pickLocalSavesDirectory(mount.romsHandle);
    expect(mountedSaves).toMatchObject({
      savesFolderName: "saves",
      savesSyncEnabled: true,
    });
    expect(await isSameDirectoryHandle(mountedSaves.savesHandle, savesNode.handle)).toBe(true);
    expect(globals.window.showDirectoryPicker).toHaveBeenLastCalledWith({
      id: "rom-weaver-local-saves",
      mode: "readwrite",
      startIn: mount.romsHandle,
    });

    const status = await readLocalFolderMountStatus();
    expect(status.kind).toBe("mounted");
    if (status.kind === "mounted") {
      expect(status.romsPermission).toBe("granted");
      expect(status.savesPermission).toBe("granted");
    }
    expect(roms.queryPermission).toHaveBeenCalledWith({ mode: "read" });
    expect(savesNode.queryPermission).toHaveBeenCalledWith({ mode: "readwrite" });

    await setLocalFolderSavesSyncEnabled(false);
    expect((await readLocalFolderMount())?.savesSyncEnabled).toBe(false);

    await forgetLocalFolderMount();
    expect(await readLocalFolderMountStatus()).toEqual({ kind: "none" });
    expect(await readLocalFolderMount()).toBeNull();
  });

  it("refuses future record versions without overwriting them", async () => {
    const future = { version: 2, romsHandle: roms.handle, romsFolderName: "roms" };
    globals.indexedDb.seed("rom-weaver-local-folder", "mount", { key: "default", value: future });
    await expect(readLocalFolderMount()).rejects.toThrow("can't be read by this app version");
    expect(await readLocalFolderMountStatus()).toEqual({ kind: "unreadable" });
    await expect(saveRomsDirectoryHandle(roms.handle)).rejects.toThrow("can't be read by this app version");
    expect(globals.indexedDb.records("rom-weaver-local-folder", "mount")?.get("default")).toEqual(future);
  });

  it("keeps saves and sync metadata when the same ROMs folder is saved again", async () => {
    await mountRoms();
    await saveSavesDirectoryHandle(roms.addDirectory("saves").handle);
    await writeLocalFolderSyncMeta(syncMeta("save-1"));
    await saveRomsDirectoryHandle(roms.handle);
    expect(await readLocalFolderMount()).toMatchObject({ savesFolderName: "saves", savesSyncEnabled: true });
    expect(await readLocalFolderSyncMeta("save-1")).toMatchObject({ saveId: "save-1" });
  });

  it("clears saves, sync flag, and sync metadata when the ROMs folder changes", async () => {
    await mountRoms();
    await saveSavesDirectoryHandle(roms.addDirectory("saves").handle);
    await writeLocalFolderSyncMeta(syncMeta("save-1"));
    const next = await saveRomsDirectoryHandle(romsChild.handle);
    expect(next.savesHandle).toBeUndefined();
    expect(next.savesSyncEnabled).toBe(false);
    expect(await listLocalFolderSyncMeta()).toEqual([]);
  });

  it("clears sync metadata when the saves folder changes and when it is cleared", async () => {
    await mountRoms();
    await saveSavesDirectoryHandle(roms.addDirectory("saves-one").handle);
    await writeLocalFolderSyncMeta(syncMeta("save-1"));
    await saveSavesDirectoryHandle(roms.addDirectory("saves-two").handle);
    expect(await listLocalFolderSyncMeta()).toEqual([]);

    await writeLocalFolderSyncMeta(syncMeta("save-2"));
    await clearLocalFolderSavesHandle();
    expect(await readLocalFolderMount()).toMatchObject({ romsFolderName: "roms", savesSyncEnabled: false });
    expect((await readLocalFolderMount())?.savesHandle).toBeUndefined();
    expect(await listLocalFolderSyncMeta()).toEqual([]);
  });

  it("refuses the ROMs folder itself or a parent as the saves folder", async () => {
    const parent = createFakeDirectory("parent");
    const library = parent.addDirectory("library");
    await mountRoms(library);
    await expect(saveSavesDirectoryHandle(library.handle)).rejects.toThrow(
      "Choose a saves subfolder, not the ROMs folder itself or a folder above it.",
    );
    await expect(saveSavesDirectoryHandle(parent.handle)).rejects.toThrow("Choose a saves subfolder");
    expect((await readLocalFolderMount())?.savesHandle).toBeUndefined();

    await saveSavesDirectoryHandle(library.addDirectory("saves").handle);
    expect((await readLocalFolderMount())?.savesFolderName).toBe("saves");
  });

  it("queries permission only on status reads and requests it only from reconnect calls", async () => {
    await mountRoms();
    await saveSavesDirectoryHandle(roms.addDirectory("saves").handle);
    const savesNode = roms.getDirectoryNode("saves");
    roms.queryPermission.mockResolvedValue("prompt");
    savesNode.queryPermission.mockResolvedValue("prompt");

    const status = await readLocalFolderMountStatus();
    expect(status).toMatchObject({ kind: "mounted", romsPermission: "prompt", savesPermission: "prompt" });
    expect(roms.requestPermission).not.toHaveBeenCalled();
    expect(savesNode.requestPermission).not.toHaveBeenCalled();

    roms.requestPermission.mockResolvedValueOnce("granted");
    expect(await reconnectLocalFolder()).toEqual({ romsPermission: "granted", savesPermission: "prompt" });
    expect(roms.requestPermission).toHaveBeenCalledWith({ mode: "read" });
    expect(savesNode.requestPermission).not.toHaveBeenCalled();

    savesNode.requestPermission.mockResolvedValueOnce("granted");
    expect(await reconnectLocalFolder({ includeSaves: true })).toEqual({
      romsPermission: "granted",
      savesPermission: "granted",
    });
    expect(savesNode.requestPermission).toHaveBeenCalledWith({ mode: "readwrite" });

    savesNode.requestPermission.mockClear();
    await reconnectLocalSavesFolder();
    expect(savesNode.requestPermission).toHaveBeenCalledWith({ mode: "readwrite" });
  });

  it("does not prompt a second permission request while user activation is gone", async () => {
    await mountRoms();
    await saveSavesDirectoryHandle(roms.addDirectory("saves").handle);
    const savesNode = roms.getDirectoryNode("saves");
    roms.queryPermission.mockResolvedValue("prompt");
    savesNode.queryPermission.mockResolvedValue("prompt");
    roms.requestPermission.mockResolvedValueOnce("granted");
    savesNode.requestPermission.mockResolvedValueOnce("granted");
    globals = installLocalFolderGlobals({
      directories: { roms, saves },
      indexedDb: globals.indexedDb,
      userActivationActive: false,
    });
    expect(await reconnectLocalFolder({ includeSaves: true })).toEqual({
      romsPermission: "granted",
      savesPermission: "prompt",
    });
    expect(savesNode.requestPermission).not.toHaveBeenCalled();
  });

  it("treats picker cancellation as no selection and reports security errors", async () => {
    globals.window.showDirectoryPicker.mockRejectedValueOnce(new DOMException("cancelled", "AbortError"));
    expect(await pickLocalRomsDirectory()).toBeNull();
    expect(await readLocalFolderMount()).toBeNull();

    const securityError = new DOMException("blocked", "SecurityError");
    globals.window.showDirectoryPicker.mockRejectedValueOnce(securityError);
    await expect(pickLocalRomsDirectory()).rejects.toMatchObject({
      cause: securityError,
      message: "This browser does not allow mounting that system folder. Choose a subfolder instead.",
    });

    globals.window.showDirectoryPicker.mockRejectedValueOnce(securityError);
    await expect(pickLocalSavesDirectory(roms.handle)).rejects.toMatchObject({
      cause: securityError,
      message: "This browser does not allow writing saves to that system folder. Choose a different subfolder.",
    });

    globals.window.showDirectoryPicker.mockRejectedValueOnce(new DOMException("cancelled", "AbortError"));
    expect(await pickLocalSavesDirectory(roms.handle)).toBeNull();
  });

  it("migrates sync metadata without overwriting an existing destination", async () => {
    await migrateLocalFolderSyncMeta("missing", "new-id");
    expect(await readLocalFolderSyncMeta("new-id")).toBeNull();

    await writeLocalFolderSyncMeta(syncMeta("old-id", { romRelativePath: "games/old.gb" }));
    await migrateLocalFolderSyncMeta("old-id", "new-id");
    expect(await readLocalFolderSyncMeta("old-id")).toBeNull();
    expect(await readLocalFolderSyncMeta("new-id")).toMatchObject({
      saveId: "new-id",
      romRelativePath: "games/old.gb",
    });
    await migrateLocalFolderSyncMeta("new-id", "new-id");

    await writeLocalFolderSyncMeta(syncMeta("other-id"));
    await migrateLocalFolderSyncMeta("other-id", "new-id");
    expect(await readLocalFolderSyncMeta("other-id")).toMatchObject({ saveId: "other-id" });
    expect(await readLocalFolderSyncMeta("new-id")).toMatchObject({ romRelativePath: "games/old.gb" });
  });

  it("does not open IndexedDB when local folders are unsupported", async () => {
    vi.stubGlobal("navigator", {});
    const open = vi.spyOn(globals.indexedDb.factory, "open");
    expect(await readLocalFolderMount()).toBeNull();
    expect(await readLocalFolderMountStatus()).toEqual({ kind: "none" });
    expect(await listLocalFolderSyncMeta()).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });
});
