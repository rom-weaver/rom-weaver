import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
  deleteEmulatorSave,
  readEmulatorSave,
  readEmulatorStateSlot,
  saveEmulatorSram,
  saveEmulatorStateSlot,
} from "../../src/storage/browser/emulator-saves.ts";
import { listKeptRoms } from "../../src/storage/browser/kept-roms.ts";
import { indexLocalFolderRoms, searchLocalFolderEntries } from "../../src/storage/browser/local-folder-index.ts";
import {
  clearLocalFolderSyncNotice,
  ensureLocalFolderSaveSyncStarted,
  flushLocalFolderSyncQueue,
  reconcileLocalFolderSavesOnLaunch,
} from "../../src/storage/browser/local-folder-save-sync.ts";
import { isLocalFolderSupported } from "../../src/storage/browser/local-folder-support.ts";
import {
  forgetLocalFolderMount,
  readLocalFolderMount,
  readLocalFolderMountStatus,
  readLocalFolderSyncMeta,
  saveRomsDirectoryHandle,
  saveSavesDirectoryHandle,
} from "../../src/storage/browser/local-folder-store.ts";

vi.mock("../../src/public/react/components/emulator-load-rom.ts", () => ({
  loadEmulatorRom: async (blob, fileName) => ({ blob, checksum: "b".repeat(40), fileName }),
  releaseLoadedEmulatorRom: () => undefined,
}));

vi.mock("../../src/public/react/components/emulator-document.ts", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createEmulatorDocument: (_dataUrl, _gameUrl, _gameName, _core, options) => {
      const saveId = JSON.stringify(options?.saveId);
      return `<!doctype html><html><body><script>
        const report = () => parent.postMessage({ source: "rom-weaver-emulator", kind: "game-started", gameId: ${saveId} }, "*");
        window.addEventListener("message", (event) => {
          if (event.data?.source === "rom-weaver-emulator") report();
        });
        setTimeout(report, 100);
      </script></body></html>`;
    },
  };
});

const ROM_BYTES = new Uint8Array([0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const SAVE_ID = "c".repeat(40);

let root;
let baseName;
let baseDir;
let romsDir;
let savesDir;
let stopObserver;

const directoryAt = async (directory, path, create = false) => {
  let current = directory;
  for (const part of path.split("/").filter(Boolean)) {
    current = await current.getDirectoryHandle(part, { create });
  }
  return current;
};

const writeBytes = async (directory, path, bytes) => {
  const parts = path.split("/");
  const name = parts.pop();
  const parent = await directoryAt(directory, parts.join("/"), true);
  const handle = await parent.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();
};

const readBytes = async (directory, path) => {
  const parts = path.split("/");
  const name = parts.pop();
  const parent = await directoryAt(directory, parts.join("/"));
  const handle = await parent.getFileHandle(name);
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
};

const exists = async (directory, path) => {
  try {
    await readBytes(directory, path);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return false;
    throw error;
  }
};

const listNames = async (directory) => {
  const names = [];
  for await (const entry of directory.values()) names.push(entry.name);
  return names.sort((left, right) => left.localeCompare(right));
};

const launchInput = (saveId = SAVE_ID) => ({
  core: "gb",
  fileName: "Test Game.gb",
  relativePath: "games/Test Game.gb",
  saveId,
  stemCollision: false,
});

beforeEach(async () => {
  root = await navigator.storage.getDirectory();
  baseName = `local-folder-test-${crypto.randomUUID()}`;
  baseDir = await root.getDirectoryHandle(baseName, { create: true });
  romsDir = await baseDir.getDirectoryHandle("roms", { create: true });
  savesDir = await romsDir.getDirectoryHandle("saves", { create: true });
  await writeBytes(romsDir, "games/Test Game.gb", ROM_BYTES);
  await writeBytes(romsDir, "games/Readme.txt", new TextEncoder().encode("not a ROM"));
  await writeBytes(romsDir, "games/.hidden.gb", new Uint8Array([1]));
  await writeBytes(romsDir, "games/._Test Game.gb", new Uint8Array([2]));
  await writeBytes(savesDir, "NotARom.gb", new Uint8Array([3]));
  await forgetLocalFolderMount().catch(() => undefined);
  await deleteEmulatorSave(SAVE_ID).catch(() => undefined);
  configureEmulatorSaveStorage(true);
  clearLocalFolderSyncNotice();
  await saveRomsDirectoryHandle(romsDir);
  await saveSavesDirectoryHandle(savesDir);
  stopObserver = ensureLocalFolderSaveSyncStarted();
});

afterEach(async () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  stopObserver?.();
  stopObserver = undefined;
  vi.restoreAllMocks();
  await flushLocalFolderSyncQueue().catch(() => undefined);
  await forgetLocalFolderMount().catch(() => undefined);
  await deleteEmulatorSave(SAVE_ID).catch(() => undefined);
  clearLocalFolderSyncNotice();
  configureEmulatorSaveStorage(true);
  await root?.removeEntry(baseName, { recursive: true }).catch(() => undefined);
});

test("persists real directory handles in IndexedDB and indexes playable ROMs while skipping hidden entries and saves", async () => {
  expect(isLocalFolderSupported()).toBe(true);
  expect((await indexedDB.databases()).map((database) => database.name)).toContain("rom-weaver-local-folder");

  const mount = await readLocalFolderMount();
  expect(mount?.romsFolderName).toBe("roms");
  expect(mount?.savesFolderName).toBe("saves");
  expect(await mount.romsHandle.isSameEntry(romsDir)).toBe(true);
  expect(await mount.savesHandle.isSameEntry(savesDir)).toBe(true);
  expect(await readLocalFolderMountStatus()).toMatchObject({
    kind: "mounted",
    romsPermission: "granted",
    savesPermission: "granted",
  });

  const indexed = await indexLocalFolderRoms(romsDir, { savesHandle: savesDir });
  expect(indexed.entries.map((entry) => entry.relativePath)).toEqual(["games/Test Game.gb"]);
  expect(indexed.entries[0].stemCollision).toBe(false);
  expect(searchLocalFolderEntries(indexed.entries, "test game").map((entry) => entry.name)).toEqual(["Test Game.gb"]);
  const file = await indexed.entries[0].handle.getFile();
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(ROM_BYTES);
});

test("launches a local-folder ROM without creating a kept-roms OPFS entry", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({});
  render(
    createElement(
      RomWeaverSettingsProvider,
      { settings: { keepTestedRomsEnabled: true } },
      createElement(EmulatorTestView),
    ),
  );
  const heading = await screen.findByRole("heading", { name: "Local folder" });
  const panel = heading.closest("section");
  fireEvent.click(await within(panel).findByRole("button", { name: "Play" }));
  await expect.poll(() => document.querySelector("iframe")).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 500));

  expect(await listKeptRoms()).toEqual([]);
  await expect(root.getDirectoryHandle("rom-weaver-kept-roms")).rejects.toMatchObject({ name: "NotFoundError" });
  expect(document.querySelector("iframe")?.getAttribute("title")).toContain("Test Game.gb");
});

test("round-trips SRAM and state slots to a saves subfolder and latches conflict-safe write-back", async () => {
  expect(await reconcileLocalFolderSavesOnLaunch(launchInput())).toMatchObject({ status: "synced" });

  const sram = new Uint8Array([1, 2, 3, 4]);
  await saveEmulatorSram({ data: sram, gameId: SAVE_ID, gameName: SAVE_ID, label: "Test Game.gb" });
  await flushLocalFolderSyncQueue(SAVE_ID);
  expect(await readBytes(savesDir, "games/Test Game.srm")).toEqual(sram);

  const state = new Uint8Array([9, 8, 7]);
  await saveEmulatorStateSlot({ data: state, gameId: SAVE_ID, gameName: SAVE_ID, label: "Test Game.gb", slot: 2 });
  await flushLocalFolderSyncQueue(SAVE_ID);
  expect(await readBytes(savesDir, "games/Test Game.slot2.state")).toEqual(state);

  await deleteEmulatorSave(SAVE_ID);
  const pulled = await reconcileLocalFolderSavesOnLaunch(launchInput());
  expect(pulled).toMatchObject({ pulledSram: true, status: "synced" });
  expect(pulled.pulledSlots).toContain(2);
  expect((await readEmulatorSave(SAVE_ID))?.sram).toEqual(sram);
  expect(await readEmulatorStateSlot(SAVE_ID, 2)).toEqual(state);

  const external = new Uint8Array([7, 8, 9, 10]);
  await writeBytes(savesDir, "games/Test Game.srm", external);
  const browserFirst = new Uint8Array([5, 6, 7]);
  await saveEmulatorSram({ data: browserFirst, gameId: SAVE_ID, gameName: SAVE_ID, label: "Test Game.gb" });
  await flushLocalFolderSyncQueue(SAVE_ID);
  expect(await readBytes(savesDir, "games/Test Game.srm")).toEqual(external);
  const gamesDir = await savesDir.getDirectoryHandle("games");
  const firstNames = (await listNames(gamesDir)).filter((name) => /^Test Game\.conflict-\d{8}-\d{6}\.srm$/.test(name));
  expect(firstNames).toHaveLength(1);
  expect(await readBytes(savesDir, `games/${firstNames[0]}`)).toEqual(browserFirst);
  expect((await readLocalFolderSyncMeta(SAVE_ID))?.sram?.conflictFileName).toBe(firstNames[0]);

  const browserSecond = new Uint8Array([6, 7, 8]);
  await saveEmulatorSram({ data: browserSecond, gameId: SAVE_ID, gameName: SAVE_ID, label: "Test Game.gb" });
  await flushLocalFolderSyncQueue(SAVE_ID);
  expect(await readBytes(savesDir, "games/Test Game.srm")).toEqual(external);
  const secondNames = (await listNames(gamesDir)).filter((name) => /^Test Game\.conflict-\d{8}-\d{6}\.srm$/.test(name));
  expect(secondNames).toEqual(firstNames);
  expect(await readBytes(savesDir, `games/${firstNames[0]}`)).toEqual(browserSecond);
  expect(await exists(savesDir, "games/Test Game.slot2.state")).toBe(true);
});
