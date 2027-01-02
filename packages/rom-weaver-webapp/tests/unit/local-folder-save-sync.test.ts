import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../../src/lib/identify/sha256-hex.ts";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import {
  PS2_MEMORY_CARD_ID,
  PSP_MEMORY_STICK_ID,
  adoptEmulatorSave,
  clearEmulatorSavePreview,
  configureEmulatorSaveStorage,
  createEmulatorSaveExport,
  deleteEmulatorStateSlot,
  importEmulatorSave,
  listEmulatorSaves,
  readEmulatorSave,
  readEmulatorStateSlot,
  registerEmulatorSaveBridge,
  saveEmulatorSram,
  saveEmulatorStateSlot,
  saveEmulatorStopState,
  setEmulatorSavePreview,
  waitForPendingEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  clearLocalFolderSyncNotice,
  coreSyncsSram,
  ensureLocalFolderSaveSyncStarted,
  flushLocalFolderSyncQueue,
  formatConflictFileName,
  formatSaveFileName,
  readLocalFolderSyncNotice,
  reconcileLocalFolderSavesOnLaunch,
  resolveSaveBasePath,
  syncAllMappedLocalFolderSaves,
  truncateStemForSuffix,
} from "../../src/storage/browser/local-folder-save-sync.ts";
import {
  listLocalFolderSyncMeta,
  readLocalFolderSyncMeta,
  saveRomsDirectoryHandle,
  saveSavesDirectoryHandle,
  setLocalFolderSavesSyncEnabled,
  writeLocalFolderSyncMeta,
  type LocalFolderFileCursor,
  type LocalFolderSyncMeta,
} from "../../src/storage/browser/local-folder-store.ts";
import { createStoredZip } from "../../src/storage/shared/stored-zip.ts";
import {
  createFakeDirectory,
  gameCubeCard,
  installLocalFolderGlobals,
  type DirectoryNode,
} from "./local-folder-fixture.ts";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const text = (value: string) => textEncoder.encode(value);
const textOf = (value: Uint8Array | undefined) => (value ? textDecoder.decode(value) : undefined);
const PS2_CARD_BYTES = 8_650_752;
const PS2_CARD_MAGIC = "Sony PS2 Memory Card Format ";

const ps2Card = () => {
  const bytes = new Uint8Array(PS2_CARD_BYTES);
  bytes.set(textEncoder.encode(PS2_CARD_MAGIC));
  bytes[1_000] = 1;
  return bytes;
};

let roms: DirectoryNode;
let saves: DirectoryNode;
let globals: ReturnType<typeof installLocalFolderGlobals>;
let saveCounter = 0;
const newSaveId = () => {
  saveCounter += 1;
  return saveCounter.toString(16).padStart(40, "0");
};

const cursorFor = async (fileName: string, bytes: Uint8Array, lastModified = 1000): Promise<LocalFolderFileCursor> => ({
  fileName,
  lastModified,
  sha256: await sha256Hex(bytes),
  size: bytes.byteLength,
  syncedAt: 1,
});

const writeMeta = (saveId: string, overrides: Partial<LocalFolderSyncMeta> = {}) =>
  writeLocalFolderSyncMeta({
    saveId,
    romRelativePath: "game.gb",
    saveBasePath: "game",
    syncSram: true,
    updatedAt: 1,
    ...overrides,
  });

const launch = (saveId: string, overrides: Partial<Parameters<typeof reconcileLocalFolderSavesOnLaunch>[0]> = {}) =>
  reconcileLocalFolderSavesOnLaunch({
    saveId,
    core: "gb",
    fileName: "game.gb",
    relativePath: "game.gb",
    stemCollision: false,
    ...overrides,
  });

type BridgeSession = {
  send: (message: { kind: string; data?: Uint8Array; slot?: number; history?: boolean }) => void;
  source: { postMessage: ReturnType<typeof vi.fn>; __romWeaverTakeSave?: () => unknown };
  unregister: () => void;
};

const registerBridgeSession = (gameId: string): BridgeSession => {
  const before = globals.window.addEventListener.mock.calls.length;
  const source: BridgeSession["source"] = { postMessage: vi.fn() };
  const frame = {
    contentWindow: source,
    hasAttribute: () => false,
    isConnected: true,
    ownerDocument: { defaultView: globals.window },
  };
  const unregister = registerEmulatorSaveBridge(frame as unknown as HTMLIFrameElement, gameId, {});
  const listener = globals.window.addEventListener.mock.calls
    .slice(before)
    .find(([type]) => type === "message")?.[1] as ((event: unknown) => void) | undefined;
  if (!listener) throw new Error("Expected the save bridge to register a message listener.");
  return {
    send: (message) => {
      listener({
        data: { gameId, gameLabel: "Game", gameName: gameId, label: "Game", ...message, source: "rom-weaver-emulator" },
        origin: globals.window.origin,
        source,
      });
    },
    source,
    unregister,
  };
};

const loadSessionSave = async (session: BridgeSession) => {
  session.source.postMessage.mockClear();
  session.send({ kind: "request-load-sram" });
  await vi.waitFor(() => expect(session.source.postMessage).toHaveBeenCalled());
  session.source.postMessage.mockClear();
};

beforeEach(async () => {
  vi.clearAllMocks();
  configureEmulatorSaveStorage(true);
  clearLocalFolderSyncNotice();
  roms = createFakeDirectory("roms");
  saves = createFakeDirectory("saves");
  globals = installLocalFolderGlobals({ directories: { roms, saves } });
  await saveRomsDirectoryHandle(roms.handle);
  await saveSavesDirectoryHandle(saves.handle);
});

afterEach(async () => {
  const stop = ensureLocalFolderSaveSyncStarted();
  stop();
  await flushLocalFolderSyncQueue().catch(() => undefined);
  await waitForPendingEmulatorSave().catch(() => undefined);
  clearLocalFolderSyncNotice();
  configureEmulatorSaveStorage(true);
  vi.unstubAllGlobals();
});

describe("reconcileLocalFolderSavesOnLaunch", () => {
  it("pulls missing browser SRAM and state slots from the saves folder", async () => {
    const saveId = newSaveId();
    const diskSram = text("disk-sram");
    const diskState = text("disk-state");
    saves.addFile("sub/game.srm", diskSram);
    saves.addFile("sub/game.slot2.state", diskState);

    const result = await launch(saveId, { relativePath: "sub/game.gb" });

    expect(result).toMatchObject({ pulledSram: true, pulledSlots: [2], status: "synced" });
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("disk-sram");
    expect(textOf(await readEmulatorStateSlot(saveId, 2))).toBe("disk-state");
    const meta = await readLocalFolderSyncMeta(saveId);
    expect(meta).toMatchObject({
      romRelativePath: "sub/game.gb",
      saveBasePath: "sub/game",
      syncSram: true,
    });
    expect(meta?.sram).toMatchObject({
      fileName: "game.srm",
      sha256: await sha256Hex(diskSram),
      size: diskSram.byteLength,
    });
    expect(meta?.slots?.[2]).toMatchObject({
      fileName: "game.slot2.state",
      sha256: await sha256Hex(diskState),
      size: diskState.byteLength,
    });
    expect(readLocalFolderSyncNotice()).toBeNull();
  });

  it("pushes browser-only SRAM and state slots to the saves folder", async () => {
    const saveId = newSaveId();
    const browserSram = text("browser-sram");
    const stateOne = text("browser-state-1");
    const stateTwo = text("browser-state-2");
    await saveEmulatorSram({ data: browserSram, gameId: saveId, gameName: saveId, label: "game.gb" });
    await saveEmulatorStateSlot({ data: stateOne, gameId: saveId, gameName: saveId, label: "game.gb", slot: 1 });
    await saveEmulatorStateSlot({ data: stateTwo, gameId: saveId, gameName: saveId, label: "game.gb", slot: 2 });

    const result = await launch(saveId, { relativePath: "sub/game.gb" });

    expect(result).toMatchObject({ pulledSram: false, pulledSlots: [], status: "synced" });
    expect(textOf(saves.readFile("sub/game.srm"))).toBe("browser-sram");
    expect(textOf(saves.readFile("sub/game.slot1.state"))).toBe("browser-state-1");
    expect(textOf(saves.readFile("sub/game.slot2.state"))).toBe("browser-state-2");
    const meta = await readLocalFolderSyncMeta(saveId);
    expect(meta?.sram?.fileName).toBe("game.srm");
    expect(meta?.slots?.[1]?.fileName).toBe("game.slot1.state");
    expect(meta?.slots?.[2]?.fileName).toBe("game.slot2.state");
  });

  it("records the cursor without writing when browser and disk saves are equal", async () => {
    const saveId = newSaveId();
    const data = text("same-save");
    await saveEmulatorSram({ data, gameId: saveId, gameName: saveId, label: "game.gb" });
    saves.addFile("game.srm", data);
    const writeSpy = vi.spyOn(saves.getFileNode("game.srm")?.handle as FileSystemFileHandle, "createWritable");

    const result = await launch(saveId);

    expect(result).toMatchObject({ pulledSram: false, pulledSlots: [], status: "synced" });
    expect(writeSpy).not.toHaveBeenCalled();
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toMatchObject({
      sha256: await sha256Hex(data),
      size: data.byteLength,
    });
  });

  it("pulls a newer disk save when the browser save still matches the cursor", async () => {
    const saveId = newSaveId();
    const oldSave = text("old-common");
    const newDiskSave = text("newer-disk");
    await saveEmulatorSram({ data: oldSave, gameId: saveId, gameName: saveId, label: "game.gb" });
    saves.addFile("game.srm", newDiskSave);
    await writeMeta(saveId, { sram: await cursorFor("game.srm", oldSave) });

    const result = await launch(saveId);

    expect(result).toMatchObject({ pulledSram: true, pulledSlots: [], status: "synced" });
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("newer-disk");
    expect(textOf(saves.readFile("game.srm"))).toBe("newer-disk");
    expect((await readLocalFolderSyncMeta(saveId))?.sram?.sha256).toBe(await sha256Hex(newDiskSave));
  });

  it("reads browser saves after locking when another tab pulls a newer disk save", async () => {
    const saveId = newSaveId();
    const browserSave = text("old-browser");
    const diskSave = text("newer-disk");
    await saveEmulatorSram({ data: browserSave, gameId: saveId, gameName: saveId, label: "game.gb" });
    saves.addFile("game.srm", diskSave);
    await writeMeta(saveId, { sram: await cursorFor("game.srm", browserSave) });
    const locks = globalThis.navigator.locks;
    let injected = false;
    vi.spyOn(locks, "request").mockImplementation(((
      name: string,
      optionsOrCallback: unknown,
      maybeCallback?: (lock: unknown) => Promise<unknown>,
    ) => {
      const run = async () => {
        if (!injected && name.endsWith("game.srm")) {
          injected = true;
          await saveEmulatorSram({ data: diskSave, gameId: saveId, gameName: saveId, label: "game.gb" });
          const latest = await readLocalFolderSyncMeta(saveId);
          if (latest) {
            await writeLocalFolderSyncMeta({
              ...latest,
              sram: await cursorFor("game.srm", diskSave),
              updatedAt: Date.now(),
            });
          }
        }
        return typeof optionsOrCallback === "function"
          ? (optionsOrCallback as (lock: unknown) => Promise<unknown>)({})
          : (maybeCallback as (lock: unknown) => Promise<unknown>)({});
      };
      return run();
    }) as typeof locks.request);

    const result = await launch(saveId);

    expect(result).toMatchObject({ pulledSram: false, pulledSlots: [], status: "synced" });
    expect(textOf(saves.readFile("game.srm"))).toBe("newer-disk");
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("newer-disk");
    expect((await readLocalFolderSyncMeta(saveId))?.sram?.sha256).toBe(await sha256Hex(diskSave));
  });

  it("marks the stopped place outdated when it pulls a newer disk save", async () => {
    const saveId = newSaveId();
    const oldSave = text("old-common");
    await saveEmulatorSram({ data: oldSave, gameId: saveId, gameName: saveId, label: "game.gb" });
    await saveEmulatorStopState({ data: text("place"), gameId: saveId, gameName: saveId, label: "game.gb" });
    saves.addFile("game.srm", text("newer-disk"));
    await writeMeta(saveId, { sram: await cursorFor("game.srm", oldSave) });

    await launch(saveId);

    expect((await readEmulatorSave(saveId))?.stop?.outdated).toBe(true);
  });

  it("pushes a newer browser save when the disk save still matches the cursor", async () => {
    const saveId = newSaveId();
    const oldDiskSave = text("old-common");
    const newBrowserSave = text("newer-browser");
    saves.addFile("game.srm", oldDiskSave);
    await saveEmulatorSram({ data: newBrowserSave, gameId: saveId, gameName: saveId, label: "game.gb" });
    await writeMeta(saveId, { sram: await cursorFor("game.srm", oldDiskSave) });
    const writeSpy = vi.spyOn(saves.getFileNode("game.srm")?.handle as FileSystemFileHandle, "createWritable");

    const result = await launch(saveId);

    expect(result).toMatchObject({ pulledSram: false, pulledSlots: [], status: "synced" });
    expect(writeSpy).toHaveBeenCalledOnce();
    expect(textOf(saves.readFile("game.srm"))).toBe("newer-browser");
    expect((await readLocalFolderSyncMeta(saveId))?.sram?.sha256).toBe(await sha256Hex(newBrowserSave));
  });

  it("keeps both saves and reports a conflict when browser and disk changed", async () => {
    const saveId = newSaveId();
    const common = text("common");
    const diskSave = text("disk-changed");
    const browserSave = text("browser-changed");
    saves.addFile("game.srm", diskSave);
    await saveEmulatorSram({ data: browserSave, gameId: saveId, gameName: saveId, label: "game.gb" });
    await writeMeta(saveId, { sram: await cursorFor("game.srm", common) });
    const writeSpy = vi.spyOn(saves.getFileNode("game.srm")?.handle as FileSystemFileHandle, "createWritable");

    const result = await launch(saveId);

    expect(result).toMatchObject({ conflictFiles: ["game.srm"], pulledSram: false, status: "conflict" });
    expect(writeSpy).not.toHaveBeenCalled();
    expect(textOf(saves.readFile("game.srm"))).toBe("disk-changed");
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("browser-changed");
    expect(readLocalFolderSyncNotice()).toMatchObject({ kind: "conflict", fileName: "game.srm" });
    expect((await readLocalFolderSyncMeta(saveId))?.sram?.sha256).toBe(await sha256Hex(common));
  });

  it("does not overwrite an untracked differing disk save on launch", async () => {
    const saveId = newSaveId();
    const diskSave = text("untracked-disk");
    const browserSave = text("browser-only");
    saves.addFile("game.srm", diskSave);
    await saveEmulatorSram({ data: browserSave, gameId: saveId, gameName: saveId, label: "game.gb" });

    const result = await launch(saveId);

    expect(result).toMatchObject({ conflictFiles: ["game.srm"], status: "conflict" });
    expect(textOf(saves.readFile("game.srm"))).toBe("untracked-disk");
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("browser-only");
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toBeUndefined();
  });

  it("validates PS2 memory cards and excludes PS2 save states from sync", async () => {
    const card = ps2Card();
    saves.addFile("ps2-memory-card.ps2", card);
    saves.addFile("ps2-memory-card.slot1.state", "disk-state-decoy");
    const result = await launch(PS2_MEMORY_CARD_ID, {
      core: PS2_CORE,
      fileName: "game.chd",
      relativePath: "game.chd",
    });

    expect(result).toMatchObject({ pulledSram: true, pulledSlots: [], status: "synced" });
    const stored = (await readEmulatorSave(PS2_MEMORY_CARD_ID))?.sram;
    expect(stored?.byteLength).toBe(PS2_CARD_BYTES);
    expect(textOf(stored?.subarray(0, PS2_CARD_MAGIC.length))).toBe(PS2_CARD_MAGIC);
    expect(await readEmulatorStateSlot(PS2_MEMORY_CARD_ID, 1)).toBeUndefined();
    expect(textOf(saves.readFile("ps2-memory-card.slot1.state"))).toBe("disk-state-decoy");
    const meta = await readLocalFolderSyncMeta(PS2_MEMORY_CARD_ID);
    expect(meta).toMatchObject({
      romRelativePath: "",
      saveBasePath: PS2_MEMORY_CARD_ID,
      syncSram: true,
    });
    expect(meta?.slots).toBeUndefined();

    ensureLocalFolderSaveSyncStarted();
    await saveEmulatorStateSlot({
      data: text("ps2-state"),
      gameId: PS2_MEMORY_CARD_ID,
      gameName: PS2_MEMORY_CARD_ID,
      label: "Game",
      slot: 2,
    });
    await flushLocalFolderSyncQueue(PS2_MEMORY_CARD_ID);
    expect(saves.getFileNode("ps2-memory-card.slot2.state")).toBeUndefined();
  });

  it("rejects a wrong-size or wrong-magic PS2 card on disk without pulling it", async () => {
    saves.addFile("ps2-memory-card.ps2", "too-short");
    const shortResult = await launch(PS2_MEMORY_CARD_ID, {
      core: PS2_CORE,
      fileName: "game.chd",
      relativePath: "game.chd",
    });
    expect(shortResult).toMatchObject({ pulledSram: false, status: "synced" });
    expect(await readEmulatorSave(PS2_MEMORY_CARD_ID)).toBeUndefined();
    expect(textOf(saves.readFile("ps2-memory-card.ps2"))).toBe("too-short");

    const wrongMagic = new Uint8Array(PS2_CARD_BYTES);
    wrongMagic[0] = 0x42;
    saves.addFile("ps2-memory-card.ps2", wrongMagic);
    const magicResult = await launch(PS2_MEMORY_CARD_ID, {
      core: PS2_CORE,
      fileName: "game.chd",
      relativePath: "game.chd",
    });
    expect(magicResult).toMatchObject({ pulledSram: false, status: "synced" });
    expect(await readEmulatorSave(PS2_MEMORY_CARD_ID)).toBeUndefined();
    expect(saves.readFile("ps2-memory-card.ps2")?.[0]).toBe(0x42);
  });

  it("skips sync entirely while emulator save storage is off", async () => {
    const saveId = newSaveId();
    saves.addFile("game.srm", text("disk-save"));
    configureEmulatorSaveStorage(false);

    const result = await launch(saveId);

    expect(result).toEqual({ status: "skipped" });
    expect(await readEmulatorSave(saveId)).toBeUndefined();
    expect(await readLocalFolderSyncMeta(saveId)).toBeNull();
  });

  it("reports permission-needed without prompting when saves folder permission lapsed", async () => {
    const saveId = newSaveId();
    saves.queryPermission.mockResolvedValue("prompt");
    saves.requestPermission.mockResolvedValue("granted");
    await writeMeta(saveId);
    await saveEmulatorSram({ data: text("browser-save"), gameId: saveId, gameName: saveId, label: "game.gb" });

    const result = await launch(saveId);

    expect(result).toEqual({ status: "permission-needed" });
    expect(saves.requestPermission).not.toHaveBeenCalled();
    expect(readLocalFolderSyncNotice()).toMatchObject({ kind: "permission-needed", saveId });
    expect(saves.getFileNode("game.srm")).toBeUndefined();
  });
});

describe("save naming", () => {
  it("identifies the cores whose saves sync as single files", () => {
    expect(coreSyncsSram(PS2_CORE)).toBe(true);
    expect(coreSyncsSram("gb")).toBe(true);
    expect(coreSyncsSram("nes")).toBe(true);
    expect(coreSyncsSram("dolphin")).toBe(true);
    expect(coreSyncsSram("wii")).toBe(false);
    expect(coreSyncsSram("psp")).toBe(false);
    expect(coreSyncsSram("3ds")).toBe(false);
    expect(coreSyncsSram("atari7800")).toBe(false);
    expect(coreSyncsSram("lynx")).toBe(false);
  });

  it("names canonical and conflict files with Windows-safe timestamps", () => {
    expect(formatSaveFileName("Game", { part: "sram" })).toBe("Game.srm");
    expect(formatSaveFileName("Game", { part: "state", slot: 3 })).toBe("Game.slot3.state");
    expect(formatSaveFileName(PS2_MEMORY_CARD_ID, { part: "sram" })).toBe("ps2-memory-card.ps2");
    expect(formatConflictFileName("Game", { part: "sram" }, "20260102-030405")).toBe(
      "Game.conflict-20260102-030405.srm",
    );
    expect(formatConflictFileName("Game", { part: "sram" }, "20260102-030405", 2)).toBe(
      "Game.conflict-20260102-030405-2.srm",
    );
    expect(formatConflictFileName("Game", { part: "state", slot: 2 }, "20260102-030405")).toBe(
      "Game.slot2.conflict-20260102-030405.state",
    );
    expect(formatConflictFileName(PS2_MEMORY_CARD_ID, { part: "sram" }, "20260102-030405")).toBe(
      "ps2-memory-card.conflict-20260102-030405.ps2",
    );
    expect(formatConflictFileName("Game", { part: "sram" }, "20260102-030405")).not.toContain(":");
  });

  it("truncates stems within 255 UTF-8 bytes without splitting code points", () => {
    const suffix = ".conflict-20260102-030405.srm";
    const ascii = truncateStemForSuffix("a".repeat(400), suffix);
    expect(textEncoder.encode(`${ascii}${suffix}`).byteLength).toBeLessThanOrEqual(255);

    const emojiStem = "😀".repeat(120);
    const emoji = truncateStemForSuffix(emojiStem, suffix);
    expect(emoji.length % 2).toBe(0);
    expect(textEncoder.encode(`${emoji}${suffix}`).byteLength).toBeLessThanOrEqual(255);
    expect(emojiStem.startsWith(emoji)).toBe(true);
    expect(
      textEncoder.encode(formatConflictFileName(emojiStem, { part: "sram" }, "20260102-030405")).byteLength,
    ).toBeLessThanOrEqual(255);
  });

  it("keeps ROM paths unique under case folding and appends the extension on a stem collision", () => {
    const base = { romRelativePath: "A/game.gb", saveId: "save-a" };
    expect(resolveSaveBasePath({ ...base, existingMetas: [], stemCollision: false })).toBe("A/game");
    const taken = [{ ...syncMetaFixture("save-b"), romRelativePath: "a/game.gbc", saveBasePath: "a/game" }];
    expect(
      resolveSaveBasePath({
        existingMetas: taken,
        romRelativePath: "A/game.gb",
        saveId: "save-a",
        stemCollision: false,
      }),
    ).toBe("A/game.gb");
    expect(
      resolveSaveBasePath({
        existingMetas: [],
        romRelativePath: "A/game.gb",
        saveId: "save-a",
        stemCollision: true,
      }),
    ).toBe("A/game.gb");
  });
});

const psxCard = (blockState: number) => {
  const bytes = new Uint8Array(128 * 1024);
  bytes.set(textEncoder.encode("MC"));
  for (let block = 1; block <= 15; block += 1) bytes[block * 128] = 0xa0;
  bytes[128] = blockState;
  return bytes;
};

const saveSram = (saveId: string, data: Uint8Array) =>
  saveEmulatorSram({ data, gameId: saveId, gameName: saveId, label: "Game" });

const saveState = (saveId: string, data: Uint8Array, slot: number) =>
  saveEmulatorStateSlot({ data, gameId: saveId, gameName: saveId, label: "Game", slot });

describe("sync regressions", () => {
  it("keeps the saves of a ROM that another ROM replaced at the same path", async () => {
    const first = newSaveId();
    const second = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await launch(first);
    await saveSram(first, text("first-sram"));
    await saveState(first, text("first-state"), 1);
    await flushLocalFolderSyncQueue(first);

    const replaced = await launch(second);
    expect(replaced).toMatchObject({ pulledSlots: [], pulledSram: false, status: "synced" });
    await saveSram(second, text("second-sram"));
    await saveState(second, text("second-state"), 1);
    await flushLocalFolderSyncQueue(second);
    await syncAllMappedLocalFolderSaves();

    expect(textOf(saves.readFile("game.srm"))).toBe("first-sram");
    expect(textOf(saves.readFile("game.slot1.state"))).toBe("first-state");
    expect(textOf((await readEmulatorSave(first))?.sram)).toBe("first-sram");
    expect(textOf(await readEmulatorStateSlot(first, 1))).toBe("first-state");
    expect(textOf(saves.readFile("game.gb.srm"))).toBe("second-sram");
  });

  it("writes the saves of a game launched before the saves folder was reconnected", async () => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    saves.queryPermission.mockResolvedValue("prompt");
    expect(await launch(saveId)).toEqual({ status: "permission-needed" });
    saves.queryPermission.mockResolvedValue("granted");

    await saveSram(saveId, text("after-reconnect"));
    await flushLocalFolderSyncQueue(saveId);

    expect(textOf(saves.readFile("game.srm"))).toBe("after-reconnect");
  });

  it("copies the saves of the running game to a newly chosen saves folder", async () => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await launch(saveId);
    await saveSram(saveId, text("running-save"));
    await flushLocalFolderSyncQueue(saveId);
    const otherSaves = createFakeDirectory("other-saves");
    await saveSavesDirectoryHandle(otherSaves.handle);

    expect(await syncAllMappedLocalFolderSaves()).toMatchObject({ status: "synced", syncedCount: 1 });

    expect(textOf(otherSaves.readFile("game.srm"))).toBe("running-save");
  });

  it.each(["permission lapsed", "sync off"])("does not bring back a state deleted while %s", async (reason) => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await launch(saveId);
    await saveState(saveId, text("state-2"), 2);
    await flushLocalFolderSyncQueue(saveId);
    if (reason === "sync off") await setLocalFolderSavesSyncEnabled(false);
    else saves.queryPermission.mockResolvedValue("prompt");

    await deleteEmulatorStateSlot(saveId, 2);
    await flushLocalFolderSyncQueue(saveId);
    if (reason === "sync off") await setLocalFolderSavesSyncEnabled(true);
    else saves.queryPermission.mockResolvedValue("granted");

    expect(await launch(saveId)).toMatchObject({ pulledSlots: [], status: "synced" });
    expect(await readEmulatorStateSlot(saveId, 2)).toBeUndefined();
    expect(saves.getFileNode("game.slot2.state")).toBeUndefined();
  });

  it.each(["written as it happens", "written at the next launch"])(
    "keeps a PlayStation save erased, %s",
    async (timing) => {
      const saveId = newSaveId();
      ensureLocalFolderSaveSyncStarted();
      await saveSram(saveId, psxCard(0x51));
      await launch(saveId, { core: "psx" });
      if (timing === "written at the next launch") saves.queryPermission.mockResolvedValue("prompt");
      await saveSram(saveId, psxCard(0xa1));
      await flushLocalFolderSyncQueue(saveId);
      saves.queryPermission.mockResolvedValue("granted");

      expect(await launch(saveId, { core: "psx" })).toMatchObject({ pulledSram: false, status: "synced" });
      expect(saves.readFile("game.srm")?.[128]).toBe(0xa1);
      expect((await readEmulatorSave(saveId))?.sram?.[128]).toBe(0xa1);
    },
  );

  it("does not write a new PlayStation card over a synced save", async () => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await saveSram(saveId, psxCard(0x51));
    await launch(saveId, { core: "psx" });

    await saveSram(saveId, psxCard(0xa0));
    await flushLocalFolderSyncQueue(saveId);
    expect(saves.readFile("game.srm")?.[128]).toBe(0x51);

    expect(await launch(saveId, { core: "psx" })).toMatchObject({ pulledSram: true });
  });

  it("pulls a disk save over a PlayStation card erased before the first sync", async () => {
    const saveId = newSaveId();
    saves.addFile("game.srm", psxCard(0x51));
    await saveSram(saveId, psxCard(0xa1));

    expect(await launch(saveId, { core: "psx" })).toMatchObject({ pulledSram: true, status: "synced" });
  });

  it("reports no conflict with another tab when saves are not synced", async () => {
    const saveId = newSaveId();
    await setLocalFolderSavesSyncEnabled(false);
    await saveSram(saveId, text("loaded-save"));
    const session = registerBridgeSession(saveId);
    await loadSessionSave(session);
    await saveSram(saveId, text("changed-elsewhere"));
    ensureLocalFolderSaveSyncStarted();

    session.send({ kind: "save-sram", data: text("conflicting-save") });
    await vi.waitFor(async () => expect((await listEmulatorSaves()).length).toBe(2));
    await waitForPendingEmulatorSave();
    await flushLocalFolderSyncQueue(saveId);

    expect(readLocalFolderSyncNotice()).toBeNull();
    session.unregister();
  });
});

const syncMetaFixture = (saveId: string): LocalFolderSyncMeta => ({
  version: 1,
  saveId,
  romRelativePath: "game.gb",
  saveBasePath: "game",
  syncSram: true,
  updatedAt: 1,
});

describe("disk write-back", () => {
  it("commits SRAM and state slot writes atomically and records cursors", async () => {
    const saveId = newSaveId();
    const sram = text("written-sram");
    const state = text("written-state");
    await writeMeta(saveId, { saveBasePath: "sub/game" });
    ensureLocalFolderSaveSyncStarted();

    await saveEmulatorSram({ data: sram, gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);
    expect(textOf(saves.readFile("sub/game.srm"))).toBe("written-sram");
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toMatchObject({
      fileName: "game.srm",
      sha256: await sha256Hex(sram),
      size: sram.byteLength,
    });

    await saveEmulatorStateSlot({ data: state, gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await flushLocalFolderSyncQueue(saveId);
    expect(textOf(saves.readFile("sub/game.slot2.state"))).toBe("written-state");
    expect((await readLocalFolderSyncMeta(saveId))?.slots?.[2]).toMatchObject({
      fileName: "game.slot2.state",
      sha256: await sha256Hex(state),
      size: state.byteLength,
    });
  });

  it("reports permission-needed without prompting when writing needs reconnects", async () => {
    const saveId = newSaveId();
    await writeMeta(saveId);
    saves.queryPermission.mockResolvedValue("prompt");
    saves.requestPermission.mockResolvedValue("granted");
    ensureLocalFolderSaveSyncStarted();

    await saveEmulatorSram({ data: text("browser-save"), gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);

    expect(saves.requestPermission).not.toHaveBeenCalled();
    expect(saves.getFileNode("game.srm")).toBeUndefined();
    expect(readLocalFolderSyncNotice()).toMatchObject({ kind: "permission-needed", saveId });
  });

  it("latches one conflict file for an untracked disk save instead of overwriting it", async () => {
    const saveId = newSaveId();
    saves.addFile("game.srm", "disk-original");
    await writeMeta(saveId);
    ensureLocalFolderSaveSyncStarted();

    await saveEmulatorSram({ data: text("browser-first"), gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);
    const conflictNames = saves
      .entryNames()
      .filter((name) => name.startsWith("game.conflict-") && name.endsWith(".srm"));
    expect(conflictNames).toHaveLength(1);
    const latchedName = conflictNames[0] as string;
    expect(latchedName).toMatch(/^game\.conflict-\d{8}-\d{6}\.srm$/);
    expect(textOf(saves.readFile("game.srm"))).toBe("disk-original");
    expect(textOf(saves.readFile(latchedName))).toBe("browser-first");
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toMatchObject({
      conflictFileName: latchedName,
      conflictSha256: await sha256Hex(text("browser-first")),
    });
    expect(readLocalFolderSyncNotice()).toMatchObject({ fileName: latchedName, kind: "conflict", saveId });

    await saveEmulatorSram({ data: text("browser-second"), gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);
    const afterNames = saves.entryNames().filter((name) => name.startsWith("game.conflict-") && name.endsWith(".srm"));
    expect(afterNames).toEqual([latchedName]);
    expect(textOf(saves.readFile("game.srm"))).toBe("disk-original");
    expect(textOf(saves.readFile(latchedName))).toBe("browser-second");
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toMatchObject({
      conflictFileName: latchedName,
      conflictSha256: await sha256Hex(text("browser-second")),
    });
  });

  it("skips blank and empty SRAM writes", async () => {
    const saveId = newSaveId();
    await writeMeta(saveId);
    ensureLocalFolderSaveSyncStarted();

    await saveEmulatorSram({
      data: new Uint8Array([0, 0, 0, 0]),
      gameId: saveId,
      gameName: saveId,
      label: "Game",
    });
    await flushLocalFolderSyncQueue(saveId);
    await saveEmulatorSram({ data: new Uint8Array(0), gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);

    expect(saves.getFileNode("game.srm")).toBeUndefined();
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toBeUndefined();
    expect(readLocalFolderSyncNotice()).toBeNull();
  });

  it("does not sync writes while emulator save storage is off", async () => {
    const saveId = newSaveId();
    await writeMeta(saveId);
    configureEmulatorSaveStorage(false);
    ensureLocalFolderSaveSyncStarted();

    await saveEmulatorSram({ data: text("browser-save"), gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);

    expect(saves.getFileNode("game.srm")).toBeUndefined();
    expect((await readLocalFolderSyncMeta(saveId))?.sram).toBeUndefined();
  });

  it("removes a new file on write failure and preserves an existing file", async () => {
    const newId = newSaveId();
    await writeMeta(newId);
    ensureLocalFolderSaveSyncStarted();
    const originalGetFileHandle = saves.handle.getFileHandle.bind(saves.handle);
    const newAbort = vi.fn(async () => undefined);
    const newWrite = vi.fn(async () => {
      throw new Error("disk full");
    });
    const getFileHandle = vi.spyOn(saves.handle, "getFileHandle").mockImplementation(async (name, options) => {
      const handle = await originalGetFileHandle(name, options);
      if (name === "game.srm" && options?.create) {
        vi.spyOn(handle, "createWritable").mockResolvedValue({
          abort: newAbort,
          close: vi.fn(async () => undefined),
          write: newWrite,
        } as unknown as FileSystemWritableFileStream);
      }
      return handle;
    });

    await saveEmulatorSram({ data: text("new-save"), gameId: newId, gameName: newId, label: "Game" });
    await flushLocalFolderSyncQueue(newId);

    expect(newWrite).toHaveBeenCalled();
    expect(newAbort).toHaveBeenCalled();
    expect(saves.getFileNode("game.srm")).toBeUndefined();
    expect(readLocalFolderSyncNotice()).toMatchObject({ kind: "error", saveId: newId });
    getFileHandle.mockRestore();

    const existingId = newSaveId();
    const oldSave = text("old-save");
    saves.addFile("existing.srm", oldSave);
    await writeMeta(existingId, { saveBasePath: "existing", sram: await cursorFor("existing.srm", oldSave) });
    const existingAbort = vi.fn(async () => undefined);
    const existingClose = vi.fn(async () => {
      throw new Error("disk closed");
    });
    const existingHandle = saves.getFileNode("existing.srm")?.handle as FileSystemFileHandle;
    vi.spyOn(existingHandle, "createWritable").mockResolvedValue({
      abort: existingAbort,
      close: existingClose,
      write: vi.fn(async () => undefined),
    } as unknown as FileSystemWritableFileStream);

    await saveEmulatorSram({ data: text("newer-save"), gameId: existingId, gameName: existingId, label: "Game" });
    await flushLocalFolderSyncQueue(existingId);

    expect(existingAbort).toHaveBeenCalled();
    expect(textOf(saves.readFile("existing.srm"))).toBe("old-save");
    expect(saves.getFileNode("existing.srm")).toBeDefined();
  });

  it("coalesces rapid SRAM writes and serializes state writes behind them", async () => {
    const saveId = newSaveId();
    saves.addFile("game.srm", new Uint8Array([0, 0, 0, 0]));
    await writeMeta(saveId);
    ensureLocalFolderSaveSyncStarted();
    const fileHandle = saves.getFileNode("game.srm")?.handle as FileSystemFileHandle;
    const originalCreateWritable = fileHandle.createWritable.bind(fileHandle);
    let releaseFirst: (() => void) | undefined;
    let writes = 0;
    const createWritable = vi.spyOn(fileHandle, "createWritable").mockImplementation(async () => {
      writes += 1;
      const writable = await originalCreateWritable();
      if (writes === 1) {
        const originalClose = writable.close.bind(writable);
        const gate = new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
        const close = async () => {
          await gate;
          await originalClose();
        };
        return Object.assign(writable, { close }) as unknown as FileSystemWritableFileStream;
      }
      return writable;
    });

    await saveEmulatorSram({ data: text("first"), gameId: saveId, gameName: saveId, label: "Game" });
    await vi.waitFor(() => expect(createWritable).toHaveBeenCalledTimes(1));
    await saveEmulatorSram({ data: text("second"), gameId: saveId, gameName: saveId, label: "Game" });
    await saveEmulatorSram({ data: text("third"), gameId: saveId, gameName: saveId, label: "Game" });
    await saveEmulatorStateSlot({ data: text("state"), gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(saves.getFileNode("game.slot2.state")).toBeUndefined();

    releaseFirst?.();
    await flushLocalFolderSyncQueue(saveId);

    expect(writes).toBe(2);
    expect(textOf(saves.readFile("game.srm"))).toBe("third");
    expect(textOf(saves.readFile("game.slot2.state"))).toBe("state");
  });

  it("keeps the disk file untouched when a state slot was deleted after an external edit", async () => {
    const saveId = newSaveId();
    await writeMeta(saveId, { slots: {} });
    await saveEmulatorStateSlot({ data: text("state-2"), gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await saveEmulatorStateSlot({ data: text("state-3"), gameId: saveId, gameName: saveId, label: "Game", slot: 3 });
    const cursor2 = await cursorFor("game.slot2.state", text("state-2"));
    const cursor3 = await cursorFor("game.slot3.state", text("state-3"));
    saves.addFile("game.slot2.state", text("state-2"));
    saves.addFile("game.slot3.state", text("changed-externally"));
    await writeMeta(saveId, { slots: { 2: cursor2, 3: cursor3 } });
    ensureLocalFolderSaveSyncStarted();

    await deleteEmulatorStateSlot(saveId, 2);
    await deleteEmulatorStateSlot(saveId, 3);
    await flushLocalFolderSyncQueue(saveId);

    expect(saves.getFileNode("game.slot2.state")).toBeUndefined();
    expect(textOf(saves.readFile("game.slot3.state"))).toBe("changed-externally");
    const meta = await readLocalFolderSyncMeta(saveId);
    expect(meta?.slots?.[2]).toBeUndefined();
    expect(meta?.slots?.[3]).toBeUndefined();
  });

  it("migrates sync metadata when a disc save adopts a shared ID", async () => {
    const ownId = newSaveId();
    const sharedId = newSaveId();
    await saveEmulatorSram({ data: text("disc-save"), gameId: ownId, gameName: ownId, label: "Game.chd" });
    await writeMeta(ownId, { romRelativePath: "Game.chd", saveBasePath: "Game" });
    ensureLocalFolderSaveSyncStarted();

    expect(await adoptEmulatorSave(sharedId, [ownId])).toBe(sharedId);
    await flushLocalFolderSyncQueue(sharedId);

    expect(await readLocalFolderSyncMeta(ownId)).toBeNull();
    expect(await readLocalFolderSyncMeta(sharedId)).toMatchObject({
      romRelativePath: "Game.chd",
      saveBasePath: "Game",
      saveId: sharedId,
    });
  });

  it("skips preview sessions and warns on conflicting-copy saves without touching disk", async () => {
    const previewId = newSaveId();
    await writeMeta(previewId);
    const stopPreview = ensureLocalFolderSaveSyncStarted();
    setEmulatorSavePreview(previewId, text("preview"));
    const previewSession = registerBridgeSession(previewId);
    previewSession.send({ kind: "save-state", data: text("preview-state"), slot: 2 });
    await vi.waitFor(async () => {
      expect(await readEmulatorStateSlot(previewId, 2)).toBeDefined();
    });
    previewSession.send({ kind: "save-sram", data: text("preview-sram") });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flushLocalFolderSyncQueue(previewId);
    expect(saves.getFileNode("game.srm")).toBeUndefined();
    expect(saves.getFileNode("game.slot2.state")).toBeUndefined();
    previewSession.unregister();
    clearEmulatorSavePreview(previewId);
    stopPreview();

    const saveId = newSaveId();
    await writeMeta(saveId);
    await saveEmulatorSram({ data: text("loaded-save"), gameId: saveId, gameName: saveId, label: "Game" });
    const session = registerBridgeSession(saveId);
    await loadSessionSave(session);
    await saveEmulatorSram({ data: text("changed-elsewhere"), gameId: saveId, gameName: saveId, label: "Game" });
    clearLocalFolderSyncNotice();
    ensureLocalFolderSaveSyncStarted();
    session.send({ kind: "save-sram", data: text("conflicting-save") });
    await vi.waitFor(() => expect(readLocalFolderSyncNotice()?.kind).toBe("conflict"));
    await flushLocalFolderSyncQueue(saveId);
    expect(saves.entryNames()).toEqual([]);
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("changed-elsewhere");
    expect((await listEmulatorSaves()).some((record) => record.gameId.startsWith(`${saveId}-conflict`))).toBe(true);

    session.send({ kind: "save-sram", data: text("second-conflicting-save") });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await flushLocalFolderSyncQueue(saveId);
    expect(saves.entryNames()).toEqual([]);
    expect(readLocalFolderSyncNotice()?.kind).toBe("conflict");
    session.unregister();
  });

  it("waits for an in-flight final save before reading browser saves to reconcile", async () => {
    const saveId = newSaveId();
    await saveEmulatorSram({ data: text("loaded-save"), gameId: saveId, gameName: saveId, label: "Game" });
    const session = registerBridgeSession(saveId);
    await loadSessionSave(session);
    session.source.__romWeaverTakeSave = () => ({
      data: text("final-save"),
      gameId: saveId,
      gameLabel: "Game",
      gameName: saveId,
      kind: "save-sram",
      source: "rom-weaver-emulator",
    });
    globals.indexedDb.delayNextOpen(60, "rom-weaver-emulator-saves");
    session.unregister();

    let finished = false;
    const reconciliation = launch(saveId).then((result) => {
      finished = true;
      return result;
    });
    await Promise.resolve();
    expect(finished).toBe(false);

    const result = await reconciliation;
    expect(result).toMatchObject({ pulledSram: false, status: "synced" });
    expect(textOf((await readEmulatorSave(saveId))?.sram)).toBe("final-save");
    expect(textOf(saves.readFile("game.srm"))).toBe("final-save");
  });

  it("syncs all mapped saves and reports the count", async () => {
    const first = newSaveId();
    const second = newSaveId();
    saves.addFile("first.srm", text("first-save"));
    saves.addFile("second.srm", text("second-save"));
    await writeMeta(first, { romRelativePath: "first.gb", saveBasePath: "first" });
    await writeMeta(second, { romRelativePath: "second.gb", saveBasePath: "second" });

    const result = await syncAllMappedLocalFolderSaves();

    expect(result).toEqual({ conflictFiles: [], status: "synced", syncedCount: 2 });
    expect(textOf((await readEmulatorSave(first))?.sram)).toBe("first-save");
    expect(textOf((await readEmulatorSave(second))?.sram)).toBe("second-save");
    expect(readLocalFolderSyncNotice()).toMatchObject({ kind: "synced" });
    expect(await listLocalFolderSyncMeta()).toHaveLength(2);
  });

  it("preserves a non-empty invalid PS2 memory card on disk as a conflict instead of overwriting it", async () => {
    const validCard = ps2Card();
    await saveEmulatorSram({
      data: validCard,
      gameId: PS2_MEMORY_CARD_ID,
      gameName: PS2_MEMORY_CARD_ID,
      label: "PS2",
    });
    const eccLessCard = new Uint8Array(8_388_608);
    eccLessCard[0] = 0x55;
    saves.addFile("ps2-memory-card.ps2", eccLessCard);

    const result = await launch(PS2_MEMORY_CARD_ID, {
      core: PS2_CORE,
      fileName: "game.iso",
      relativePath: "game.iso",
    });

    expect(result).toMatchObject({
      conflictFiles: ["ps2-memory-card.ps2"],
      pulledSram: false,
      status: "conflict",
    });
    expect(saves.readFile("ps2-memory-card.ps2")?.byteLength).toBe(8_388_608);
    expect(saves.readFile("ps2-memory-card.ps2")?.[0]).toBe(0x55);
    expect((await readEmulatorSave(PS2_MEMORY_CARD_ID))?.sram?.byteLength).toBe(PS2_CARD_BYTES);
  });

  it("does not clobber a concurrent SRAM cursor update while Sync now reconciles save slots", async () => {
    const saveId = newSaveId();
    const sramV1 = text("sram-v1");
    const sramV2 = text("sram-v2");
    const sramV3 = text("sram-v3");
    const slot1 = text("slot1-v1");
    saves.addFile("game.srm", sramV1);
    saves.addFile("game.slot1.state", slot1);
    await saveEmulatorSram({ data: sramV1, gameId: saveId, gameName: saveId, label: "Game" });
    await saveEmulatorStateSlot({ data: slot1, gameId: saveId, gameName: saveId, label: "Game", slot: 1 });
    await writeMeta(saveId, {
      slots: { 1: await cursorFor("game.slot1.state", slot1) },
      sram: await cursorFor("game.srm", sramV1),
    });

    const originalGetFileHandle = saves.handle.getFileHandle.bind(saves.handle);
    let injected = false;
    vi.spyOn(saves.handle, "getFileHandle").mockImplementation(async (name, options) => {
      if (name === "game.slot1.state" && !injected) {
        injected = true;
        saves.addFile("game.srm", sramV2);
        const latest = await readLocalFolderSyncMeta(saveId);
        if (latest) {
          await writeLocalFolderSyncMeta({
            ...latest,
            sram: await cursorFor("game.srm", sramV2),
            updatedAt: Date.now(),
          });
        }
      }
      return originalGetFileHandle(name, options);
    });

    await syncAllMappedLocalFolderSaves();
    expect((await readLocalFolderSyncMeta(saveId))?.sram?.sha256).toBe(await sha256Hex(sramV2));

    ensureLocalFolderSaveSyncStarted();
    await saveEmulatorSram({ data: sramV3, gameId: saveId, gameName: saveId, label: "Game" });
    await flushLocalFolderSyncQueue(saveId);
    expect(textOf(saves.readFile("game.srm"))).toBe("sram-v3");
    expect(saves.entryNames().filter((name) => name.includes(".conflict-"))).toEqual([]);
  });

  it("syncs a state-only backup without rewriting the in-game save", async () => {
    const gameId = newSaveId();
    const game = { gameId, gameName: gameId, label: "Game" };
    const sram = text("local-progress");
    await writeMeta(gameId);
    ensureLocalFolderSaveSyncStarted();
    await saveEmulatorSram({ ...game, data: sram });
    await flushLocalFolderSyncQueue(gameId);
    const cursor = (await readLocalFolderSyncMeta(gameId))?.sram;
    expect(cursor?.size).toBe(sram.byteLength);
    const handle = saves.getFileNode("game.srm")?.handle as FileSystemFileHandle;
    const writes = vi.spyOn(handle, "createWritable");

    await importEmulatorSave(createEmulatorSaveExport({ ...game, state: text("state"), updatedAt: 1 }).blob);
    await flushLocalFolderSyncQueue(gameId);
    expect(textOf(saves.readFile("game.slot1.state"))).toBe("state");
    expect(writes).not.toHaveBeenCalled();
    expect(saves.readFile("game.srm")).toEqual(sram);
    expect((await readLocalFolderSyncMeta(gameId))?.sram).toEqual(cursor);
    expect((await readEmulatorSave(gameId))?.sram).toEqual(sram);
  });

  it("keeps the synced slot 1 disk file when a slotless SRAM-only backup replaces the game save", async () => {
    const saveId = newSaveId();
    ensureLocalFolderSaveSyncStarted();
    await writeMeta(saveId);
    await saveEmulatorStateSlot({
      data: text("slot1-before-import"),
      gameId: saveId,
      gameName: saveId,
      label: "Game",
      slot: 1,
    });
    await flushLocalFolderSyncQueue(saveId);
    expect(textOf(saves.readFile("game.slot1.state"))).toBe("slot1-before-import");

    const backup = new Blob(
      [
        JSON.stringify({
          format: "rom-weaver-emulator-save",
          gameId: saveId,
          gameName: saveId,
          label: "Game",
          sram: btoa("sram-only"),
          version: 3,
        }),
      ],
      { type: "application/json" },
    );
    await importEmulatorSave(backup);
    await flushLocalFolderSyncQueue(saveId);

    expect(textOf(saves.readFile("game.slot1.state"))).toBe("slot1-before-import");
    expect((await readLocalFolderSyncMeta(saveId))?.slots?.[1]?.fileName).toBe("game.slot1.state");
    expect(textOf(saves.readFile("game.srm"))).toBe("sram-only");

    const relaunch = await launch(saveId);
    expect(relaunch).toMatchObject({ pulledSlots: [], status: "synced" });
    expect((await readEmulatorSave(saveId))?.state).toEqual(text("slot1-before-import"));
  });
});

const pspStick = (value: string) => createStoredZip([{ bytes: text(value), path: "GAME/DATA.BIN" }]);
const readDisk = async (name: string) => {
  const handle = await saves.handle.getFileHandle(name).catch(() => null);
  return handle ? new Uint8Array(await (await handle.getFile()).arrayBuffer()) : undefined;
};
const writeDisk = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
  const writable = await (await saves.handle.getFileHandle(name, { create: true })).createWritable();
  await writable.write(bytes);
  await writable.close();
};
const launchGameCube = (saveId: string) =>
  launch(saveId, { core: "dolphin", fileName: "g.rvz", relativePath: "g.rvz" });
const launchPsp = (saveId: string) => launch(saveId, { core: "psp", fileName: "p.iso", relativePath: "p.iso" });

describe("GameCube and PSP saves", () => {
  it("writes a GameCube card to the folder", async () => {
    const card = gameCubeCard({ save: "RWSE00", writes: 1 });
    const saveId = newSaveId();
    await saveSram(saveId, card);
    await launchGameCube(saveId);
    expect(await readDisk("g.srm")).toEqual(card);
  });

  it("brings a GameCube card in the folder to a device without one", async () => {
    await writeDisk("g.srm", gameCubeCard({ save: "RWSE00", writes: 1 }));
    const saveId = newSaveId();
    await launchGameCube(saveId);
    expect((await readEmulatorSave(saveId))?.sram).toEqual(gameCubeCard({ save: "RWSE00", writes: 1 }));
  });

  it("does not take a new GameCube card as a save, but takes one whose saves were deleted", async () => {
    const saveId = newSaveId();
    await writeDisk("g.srm", gameCubeCard({ writes: 0 }));
    await launchGameCube(saveId);
    expect(await readEmulatorSave(saveId)).toBeUndefined();

    ensureLocalFolderSaveSyncStarted();
    await saveSram(saveId, gameCubeCard({ save: "RWSE00", writes: 1 }));
    await writeDisk("g.srm", gameCubeCard({ save: "RWSE00", writes: 1 }));
    await launchGameCube(saveId);
    await saveSram(saveId, gameCubeCard({ writes: 2 }));
    await flushLocalFolderSyncQueue();
    expect(await readDisk("g.srm")).toEqual(gameCubeCard({ writes: 2 }));
  });

  it("keeps a card that only the player's storage has when the folder holds another", async () => {
    vi.stubGlobal("IDBKeyRange", { bound: () => undefined });
    const saveId = newSaveId();
    const card = gameCubeCard({ save: "RWSE00", writes: 1 });
    globals.indexedDb.seed("/data/saves", "FILE_DATA", {
      key: `/data/saves/dolphin-emu/${saveId}.srm`,
      value: { contents: card },
    });
    await writeDisk("g.srm", gameCubeCard({ save: "RWSE01", writes: 2 }));
    expect((await launchGameCube(saveId)).status).toBe("conflict");
    expect((await readEmulatorSave(saveId))?.sram).toEqual(card);
  });

  it("does not store the new card that a GameCube player starts with", async () => {
    const saveId = newSaveId();
    const session = registerBridgeSession(saveId);
    await loadSessionSave(session);
    session.send({ data: gameCubeCard({ writes: 0 }), kind: "save-sram" });
    await waitForPendingEmulatorSave();
    expect(await readEmulatorSave(saveId)).toBeUndefined();
    session.unregister();
  });

  it("writes the PSP memory stick at launch, and brings it to a device without one", async () => {
    await saveSram(PSP_MEMORY_STICK_ID, pspStick("one"));
    await launchPsp(newSaveId());
    expect(await readDisk("psp-memory-stick.zip")).toEqual(pspStick("one"));
  });

  it("pulls a memory stick, and no other file, from the folder", async () => {
    await writeDisk("psp-memory-stick.zip", new Uint8Array(text("not a zip")));
    await launchPsp(newSaveId());
    expect(await readEmulatorSave(PSP_MEMORY_STICK_ID)).toBeUndefined();

    await writeDisk("psp-memory-stick.zip", pspStick("theirs"));
    await launchPsp(newSaveId());
    expect((await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram).toEqual(pspStick("theirs"));
  });

  it("replaces the memory stick under a running PSP game only for the launch that replaces that game", async () => {
    await saveSram(PSP_MEMORY_STICK_ID, pspStick("one"));
    await syncAllMappedLocalFolderSaves();
    await writeDisk("psp-memory-stick.zip", pspStick("theirs"));
    vi.spyOn(navigator.locks, "query").mockResolvedValue({ held: [{ name: "rom-weaver-psp-player" }] });
    await syncAllMappedLocalFolderSaves();
    expect((await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram).toEqual(pspStick("one"));
    await launchPsp(newSaveId());
    expect((await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram).toEqual(pspStick("theirs"));
  });

  it("keeps the memory stick's label when Sync now pulls it", async () => {
    await saveSram(PSP_MEMORY_STICK_ID, pspStick("one"));
    await syncAllMappedLocalFolderSaves();
    await writeDisk("psp-memory-stick.zip", pspStick("theirs"));
    await syncAllMappedLocalFolderSaves();
    expect(await readEmulatorSave(PSP_MEMORY_STICK_ID)).toMatchObject({
      label: "PlayStation Portable memory stick",
      sram: pspStick("theirs"),
    });
  });

  it("sends a memory stick with Sync now before any PSP game has launched", async () => {
    await saveSram(PSP_MEMORY_STICK_ID, pspStick("one"));
    await syncAllMappedLocalFolderSaves();
    expect(await readDisk("psp-memory-stick.zip")).toEqual(pspStick("one"));
  });
});

describe("Sync now while a game runs", () => {
  const ps2CardWith = (value: number) => {
    const card = ps2Card();
    card[1_000] = value;
    return card;
  };
  const cardWith = (value: number) => gameCubeCard({ save: `RWSE0${value}`, writes: value });
  const ps2Meta = { romRelativePath: "", saveBasePath: PS2_MEMORY_CARD_ID };
  const kinds = [
    { core: "gb", file: "game.srm", kind: "plain save", make: (value: number) => text(`save-${value}`), meta: {} },
    { core: "dolphin", file: "game.srm", kind: "GameCube card", make: cardWith, meta: {} },
    { core: PS2_CORE, file: "ps2-memory-card.ps2", kind: "PS2 card", make: ps2CardWith, meta: ps2Meta },
  ];

  /** A game that runs with save 1, which the folder holds too. */
  const startSynced = async ({ core, make, meta }: (typeof kinds)[number]) => {
    const saveId = core === PS2_CORE ? PS2_MEMORY_CARD_ID : newSaveId();
    await writeMeta(saveId, meta);
    await saveSram(saveId, make(1));
    ensureLocalFolderSaveSyncStarted();
    await syncAllMappedLocalFolderSaves();
    const session = registerBridgeSession(saveId);
    await loadSessionSave(session);
    return { saveId, session };
  };
  const play = async (session: BridgeSession, data: Uint8Array) => {
    session.send({ data, kind: "save-sram" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await waitForPendingEmulatorSave();
  };
  type Make = (value: number) => Uint8Array;
  /** Which of the saves 1 to 3 these bytes are. Comparing a whole PS2 card with `toEqual` takes seconds. */
  const numberOf = (make: Make, bytes: Uint8Array | undefined) =>
    [1, 2, 3].find((value) => bytes && Buffer.from(make(value)).equals(bytes));
  const storedSave = async (make: Make, saveId: string) => numberOf(make, (await readEmulatorSave(saveId))?.sram);
  const diskSave = async (make: Make, file: string) => numberOf(make, await readDisk(file));
  const conflictFiles = () => saves.entryNames().filter((name) => name.includes(".conflict-"));

  it.each(kinds)("leaves the running game's $kind alone, and brings the folder's at the next launch", async (kind) => {
    const { core, file, make } = kind;
    const { saveId, session } = await startSynced(kind);
    await writeDisk(file, make(2));
    expect(await syncAllMappedLocalFolderSaves()).toMatchObject({ status: "synced", syncedCount: 0 });
    expect(await storedSave(make, saveId)).toBe(1);
    session.unregister();
    await launch(saveId, { core });
    expect(await storedSave(make, saveId)).toBe(2);
  });

  it.each(kinds)("brings the folder's $kind at a launch while the old game still runs", async (kind) => {
    const { core, file, make } = kind;
    const { saveId, session } = await startSynced(kind);
    await writeDisk(file, make(2));
    await launch(saveId, { core });
    expect(await storedSave(make, saveId)).toBe(2);
    session.unregister();
  });

  it.each(kinds)("keeps what the game saves after the sync in its own $kind, not in a second copy", async (kind) => {
    const { file, make } = kind;
    const { saveId, session } = await startSynced(kind);
    await writeDisk(file, make(2));
    await syncAllMappedLocalFolderSaves();
    await play(session, make(3));
    await flushLocalFolderSyncQueue();
    expect(await storedSave(make, saveId)).toBe(3);
    expect((await listEmulatorSaves()).some(({ gameId }) => gameId.startsWith(`${saveId}-conflict`))).toBe(false);
    expect(await diskSave(make, file)).toBe(2);
    expect(conflictFiles()).toHaveLength(1);
    // The difference is still reported.
    expect((await syncAllMappedLocalFolderSaves()).status).toBe("conflict");
    session.unregister();
  });

  it.each(kinds)("keeps a $kind that the game stores while the sync reads the folder", async (kind) => {
    const { core, file, make } = kind;
    const { saveId, session } = await startSynced(kind);
    await writeDisk(file, make(2));
    const handle = await saves.handle.getFileHandle(file);
    const getFile = handle.getFile.bind(handle);
    const reads = vi.spyOn(handle, "getFile").mockImplementationOnce(async () => {
      const read = await getFile();
      await play(session, make(3));
      return read;
    });
    await syncAllMappedLocalFolderSaves();
    await flushLocalFolderSyncQueue();
    expect(reads).toHaveBeenCalled();
    session.unregister();
    await waitForPendingEmulatorSave();
    await launch(saveId, { core });
    expect(await storedSave(make, saveId)).toBe(3);
    expect(await diskSave(make, file)).toBe(2);
    expect(conflictFiles()).toHaveLength(1);
  });

  it("still writes the running game's save to a folder that has not changed", async () => {
    const [kind] = kinds;
    if (!kind) throw new Error("Expected a kind of save.");
    const { session } = await startSynced(kind);
    ensureLocalFolderSaveSyncStarted()();
    await play(session, kind.make(3));
    await syncAllMappedLocalFolderSaves();
    expect(await readDisk(kind.file)).toEqual(kind.make(3));
    session.unregister();
  });
});
