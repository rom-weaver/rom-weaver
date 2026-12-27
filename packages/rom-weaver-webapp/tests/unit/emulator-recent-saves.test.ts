// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEmulatorRecentSave,
  configureEmulatorSaveStorage,
  copyEmulatorSaveSram,
  deleteEmulatorRecentSave,
  deleteEmulatorSave,
  importEmulatorSavePart,
  listEmulatorRecentSaves,
  listEmulatorSaves,
  PS2_MEMORY_CARD_ID,
  readEmulatorRecentSaveTime,
  readEmulatorSave,
  readEmulatorStopState,
  replaceEmulatorSaveSram,
  saveEmulatorStopState,
  setEmulatorRecentSaveLimit,
  undoEmulatorSaveCopy,
  writeEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import { createMemoryIndexedDb } from "./emulator-player-fixture.ts";

const gameId = "a".repeat(40);
let savedAt = 0;

/** The game saves and the save stays unchanged, which puts it on the list. */
const play = async (value: number) => {
  const data = new Uint8Array([value, 0]);
  await importEmulatorSavePart({ data, part: "sram", sha1: gameId });
  savedAt = Math.max(Date.now(), savedAt + 1);
  await addEmulatorRecentSave(gameId, { data, move: true, savedAt }, { onlyInUse: true });
};
const listed = async () => (await listEmulatorRecentSaves(gameId)).map(({ data }) => data[0]);
const inUse = async () => (await readEmulatorSave(gameId))?.sram?.[0];
const stopState = (data: number) =>
  saveEmulatorStopState({ data: new Uint8Array([data]), gameId, gameName: gameId, label: "game.nes" });

let database: ReturnType<typeof createMemoryIndexedDb>;

beforeEach(() => {
  setEmulatorRecentSaveLimit(10);
  database = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", database.factory);
});

describe("recent in-game saves", () => {
  it("keeps as many as the visitor chose, from page load on", async () => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ savesKept: 20 }) });
    vi.resetModules();
    // A page that only loaded the storage, as the Save editor and an import do.
    const storage = await import("../../src/storage/browser/emulator-saves.ts");
    for (let value = 1; value <= 12; value += 1) {
      await storage.importEmulatorSavePart({ data: new Uint8Array([value, 0]), part: "sram", sha1: gameId });
    }
    expect((await storage.readEmulatorSave(gameId))?.recent).toHaveLength(11);
    vi.unstubAllGlobals();
  });

  it("copies nothing over a save while save storage is off", async () => {
    const from = "b".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([2, 0]), part: "sram", sha1: from });
    await play(1);
    configureEmulatorSaveStorage(false);
    await expect(copyEmulatorSaveSram({ from, label: "game.nes", to: gameId })).rejects.toThrow("Save storage is off");
    configureEmulatorSaveStorage(true);
    expect(await inUse()).toBe(1);
  });

  it("reads no other game's records when an old save drops off", async () => {
    setEmulatorRecentSaveLimit(3);
    const other = "c".repeat(40);
    for (const value of [8, 9]) {
      await importEmulatorSavePart({ data: new Uint8Array([value, 0]), part: "sram", sha1: other });
    }
    await saveEmulatorStopState({ data: new Uint8Array([1]), gameId: other, gameName: other, label: "other.nes" });
    for (const value of [1, 2, 3]) await play(value);
    database.reads.length = 0;
    await play(4);
    await stopState(5);
    await stopState(6);
    expect(await listed()).toEqual([4, 3, 2]);
    expect(database.reads.filter(({ key }) => key.startsWith(other))).toEqual([]);
  });

  it("gives the newest save's time without reading a listed save", async () => {
    await play(1);
    await play(2);
    database.reads.length = 0;
    expect(await readEmulatorRecentSaveTime(gameId)).toBe(savedAt);
    expect(database.reads.filter(({ store }) => store === "recent-saves")).toEqual([]);
  });

  it("keeps the newest ten, and the eleventh drops the oldest", async () => {
    for (let value = 1; value <= 11; value += 1) await play(value);
    expect(await listed()).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  });

  it("keeps the save in use, however old it is", async () => {
    setEmulatorRecentSaveLimit(3);
    for (const value of [1, 2, 3]) await play(value);
    // The save that the pick replaces is new to the list. Listing it would push the picked one off.
    await importEmulatorSavePart({ data: new Uint8Array([4, 0]), part: "sram", sha1: gameId });
    await replaceEmulatorSaveSram(gameId, new Uint8Array([1, 0]));
    expect(await listed()).toEqual([4, 3, 2, 1]);
    expect((await listEmulatorRecentSaves(gameId)).find((save) => save.inUse)?.data[0]).toBe(1);
  });

  it("lists the save that a picked one replaces, so the pick can be undone", async () => {
    await play(1);
    await importEmulatorSavePart({ data: new Uint8Array([2, 0]), part: "sram", sha1: gameId });
    await replaceEmulatorSaveSram(gameId, new Uint8Array([1, 0]));
    expect([await inUse(), await listed()]).toEqual([1, [2, 1]]);
  });

  it("lists the save that an import replaces and carries the stop state through it", async () => {
    await play(1);
    await stopState(7);
    await writeEmulatorSave({
      gameId,
      gameName: gameId,
      label: "game.nes",
      sram: new Uint8Array([2, 0]),
      updatedAt: 1,
    });
    expect(await listed()).toEqual([1]);
    expect((await readEmulatorStopState(gameId))?.data).toEqual(new Uint8Array([7]));
  });

  it("removes one save from the list and leaves the one in use", async () => {
    await play(1);
    await play(2);
    const [, older] = await listEmulatorRecentSaves(gameId);
    await deleteEmulatorRecentSave(gameId, older?.key ?? "");
    expect([await inUse(), await listed()]).toEqual([2, [2]]);
  });

  it("removes a record that its last listed save leaves empty, and Undo brings both back", async () => {
    const from = "b".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([2, 0]), part: "sram", sha1: from });
    await undoEmulatorSaveCopy(await copyEmulatorSaveSram({ from, label: "game.nes", to: gameId }));
    const [only] = await listEmulatorRecentSaves(gameId);
    if (!only) throw new Error("The undone copy was not listed.");
    const emptied = await deleteEmulatorRecentSave(gameId, only.key);
    expect(await readEmulatorSave(gameId)).toBeUndefined();
    await addEmulatorRecentSave(gameId, only, { emptied });
    expect(await listed()).toEqual([2]);
  });

  it("keeps no hidden copy of a PlayStation 2 memory card", async () => {
    const card = (value: number) => ({
      gameId: PS2_MEMORY_CARD_ID,
      gameName: PS2_MEMORY_CARD_ID,
      label: "card",
      sram: new Uint8Array([value, 0]),
      updatedAt: value,
    });
    await writeEmulatorSave(card(1));
    await writeEmulatorSave(card(2));
    expect(await listEmulatorRecentSaves(PS2_MEMORY_CARD_ID)).toEqual([]);
  });

  it("goes with its game", async () => {
    await play(1);
    await deleteEmulatorSave(gameId);
    expect([await readEmulatorSave(gameId), await listed()]).toEqual([undefined, []]);
  });
});

describe("the stop state", () => {
  it("is a save of its own, which the next Stop replaces", async () => {
    await stopState(1);
    await stopState(2);
    expect((await listEmulatorSaves()).map((save) => save.gameId)).toEqual([gameId]);
    expect((await readEmulatorStopState(gameId))?.data).toEqual(new Uint8Array([2]));
  });
});

describe("a database that an earlier build left at version 5", () => {
  it("gets the recent saves store", async () => {
    vi.stubGlobal(
      "indexedDB",
      createMemoryIndexedDb({ storeNames: ["games", "pending-test-save", "state-slots"], version: 5 }).factory,
    );
    await play(1);
    await play(2);
    expect(await listed()).toEqual([2, 1]);
  });
});
