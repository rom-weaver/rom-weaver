import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PACK_FROM_BYTES } from "../../src/storage/browser/emulator-packed-states.ts";
import {
  configureEmulatorSaveStorage,
  createEmulatorSaveExport,
  deleteEmulatorStateSlot,
  importEmulatorSave,
  loadEmulatorSaveSlots,
  readEmulatorSave,
  readEmulatorStateSlot,
  registerEmulatorSaveBridge,
  saveEmulatorStateSlot,
  waitForPendingEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  ensureLocalFolderSaveSyncStarted,
  flushLocalFolderSyncQueue,
  reconcileLocalFolderSavesOnLaunch,
} from "../../src/storage/browser/local-folder-save-sync.ts";
import { saveRomsDirectoryHandle, saveSavesDirectoryHandle } from "../../src/storage/browser/local-folder-store.ts";
import { createFakeDirectory, type DirectoryNode, installLocalFolderGlobals } from "./local-folder-fixture.ts";
import { codec, FakeZstdWorker, largeState, resetCodec } from "./zstd-worker-fixture.ts";

let counter = 0;
const newSaveId = () => (0xfeed0000 + ++counter).toString(16).padStart(40, "0");
const storeSlot = (saveId: string, slot: number, data: Uint8Array) =>
  saveEmulatorStateSlot({ data, gameId: saveId, gameName: saveId, label: "Game", slot });

const exportBackup = async (saveId: string) => {
  const record = await readEmulatorSave(saveId);
  if (!record) throw new Error(`No save is stored for ${saveId}.`);
  return createEmulatorSaveExport(await loadEmulatorSaveSlots(record));
};

let saves: DirectoryNode;
let globals: ReturnType<typeof installLocalFolderGlobals>;

const linkFolder = async (saveId: string) => {
  const roms = createFakeDirectory("roms");
  await saveRomsDirectoryHandle(roms.handle);
  await saveSavesDirectoryHandle(saves.handle);
  await reconcileLocalFolderSavesOnLaunch({
    core: "n64",
    fileName: "game.z64",
    relativePath: "game.z64",
    saveId,
    stemCollision: false,
  });
};

const openPlayer = (gameId: string, resumeState?: Uint8Array) => {
  const source = { postMessage: vi.fn() };
  const frame = {
    contentWindow: source,
    hasAttribute: () => false,
    isConnected: true,
    ownerDocument: { defaultView: globals.window },
  };
  const before = globals.window.addEventListener.mock.calls.length;
  const unregister = registerEmulatorSaveBridge(frame as unknown as HTMLIFrameElement, gameId, {
    takeResumeState: () => resumeState,
  });
  const listener = globals.window.addEventListener.mock.calls.at(before)?.[1] as (event: unknown) => void;
  const send = (message: { kind: string; data?: Uint8Array; slot?: number }) =>
    listener({
      data: { gameId, gameName: gameId, ...message, source: "rom-weaver-emulator" },
      origin: globals.window.origin,
      source,
    });
  return { send, source, unregister };
};

beforeEach(() => {
  resetCodec();
  configureEmulatorSaveStorage(true);
  saves = createFakeDirectory("saves");
  globals = installLocalFolderGlobals({ directories: { saves } });
  vi.stubGlobal("Worker", FakeZstdWorker);
});

afterEach(async () => {
  ensureLocalFolderSaveSyncStarted()();
  await flushLocalFolderSyncQueue().catch(() => undefined);
  await waitForPendingEmulatorSave();
  vi.unstubAllGlobals();
});

describe("a packed state and sync", () => {
  it("is not unpacked while no folder is linked", async () => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await storeSlot(saveId, 2, largeState(1));
    const backup = await exportBackup(saveId);
    await importEmulatorSave(backup.blob);
    await flushLocalFolderSyncQueue();
    expect(codec.jobs).toEqual(["pack"]);
  });

  it("reaches a linked folder unpacked, one slot at a time after a restore", async () => {
    const saveId = newSaveId();
    for (const slot of [2, 3, 4]) await storeSlot(saveId, slot, largeState(slot));
    const backup = await exportBackup(saveId);
    for (const slot of [2, 3, 4]) await deleteEmulatorStateSlot(saveId, slot);
    // The folder takes this game's saves from here on.
    await storeSlot(saveId, 1, new Uint8Array([1]));
    await linkFolder(saveId);
    ensureLocalFolderSaveSyncStarted();
    codec.mostRunning = 0;
    await importEmulatorSave(backup.blob);
    await flushLocalFolderSyncQueue();
    for (const slot of [2, 3, 4]) {
      const written = saves.readFile(`game.slot${slot}.state`);
      expect([written?.length, written?.[0]]).toEqual([PACK_FROM_BYTES, slot]);
    }
    expect(codec.mostRunning).toBe(1);
  });

  it("does not write a slot that was deleted right after it was saved", async () => {
    const saveId = newSaveId();
    await linkFolder(saveId);
    ensureLocalFolderSaveSyncStarted();
    await storeSlot(saveId, 2, largeState(1));
    await deleteEmulatorStateSlot(saveId, 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flushLocalFolderSyncQueue();
    expect(saves.readFile("game.slot2.state")).toBeUndefined();
  });

  it("takes a state file larger than an in-game save from the folder", async () => {
    const saveId = newSaveId();
    vi.stubGlobal("Worker", undefined);
    saves.addFile("game.slot2.state", new Uint8Array(129 * 1024 * 1024));
    await linkFolder(saveId);
    expect((await readEmulatorStateSlot(saveId, 2))?.length).toBe(129 * 1024 * 1024);
  });
});

describe("a player's large state", () => {
  it("is packed once when it does not shrink", async () => {
    codec.shrinks = false;
    const saveId = newSaveId();
    const player = openPlayer(saveId);
    player.send({ data: largeState(1), kind: "save-state", slot: 2 });
    await vi.waitFor(async () => expect((await readEmulatorStateSlot(saveId, 2))?.length).toBe(PACK_FROM_BYTES));
    expect(codec.jobs).toEqual(["pack"]);
    player.unregister();
  });

  it("does not hold back the in-game save while it is packed", async () => {
    codec.held = [];
    const saveId = newSaveId();
    const player = openPlayer(saveId);
    player.send({ data: largeState(1), kind: "save-state", slot: 2 });
    player.send({ data: new Uint8Array([4, 2]), kind: "save-sram" });
    await vi.waitFor(async () => expect((await readEmulatorSave(saveId))?.sram).toEqual(new Uint8Array([4, 2])));
    await vi.waitFor(() => expect(codec.held).toHaveLength(1));
    // A load waits for the state.
    player.send({ kind: "request-load-state", slot: 2 });
    codec.held?.[0]?.();
    codec.held = undefined;
    await vi.waitFor(() =>
      expect(player.source.postMessage.mock.calls.map(([message]) => message)).toContainEqual(
        expect.objectContaining({ data: largeState(1), kind: "load-state" }),
      ),
    );
    player.unregister();
  });

  it("leaves the slot as it was when the worker fails with the state", async () => {
    const saveId = newSaveId();
    await storeSlot(saveId, 2, new Uint8Array([9]));
    codec.crashes = true;
    await expect(storeSlot(saveId, 2, largeState(1))).rejects.toThrow("out of memory");
    expect(await readEmulatorStateSlot(saveId, 2)).toEqual(new Uint8Array([9]));
  });

  it("ends a resume whose place cannot be unpacked", async () => {
    const saveId = newSaveId();
    codec.crashes = true;
    const player = openPlayer(saveId, new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0]));
    player.send({ kind: "request-load-sram" });
    await vi.waitFor(() =>
      expect(player.source.postMessage.mock.calls.map(([message]) => message)).toContainEqual(
        expect.objectContaining({ data: null, kind: "load-state", resume: true }),
      ),
    );
    player.unregister();
  });
});
