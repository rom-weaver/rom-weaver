// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEmulatorRecentSave,
  deleteEmulatorRecentSave,
  deleteEmulatorSave,
  importEmulatorSavePart,
  listEmulatorRecentSaves,
  listEmulatorSaves,
  readEmulatorSave,
  readEmulatorStopState,
  replaceEmulatorSaveSram,
  saveEmulatorStopState,
  setEmulatorRecentSaveLimit,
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

beforeEach(() => {
  setEmulatorRecentSaveLimit(10);
  vi.stubGlobal("indexedDB", createMemoryIndexedDb().factory);
});

describe("recent in-game saves", () => {
  it("keeps the newest ten, and the eleventh drops the oldest", async () => {
    for (let value = 1; value <= 11; value += 1) await play(value);
    expect(await listed()).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  });

  it("keeps the save in use, however old it is", async () => {
    setEmulatorRecentSaveLimit(3);
    for (const value of [1, 2, 3]) await play(value);
    // The save that the pick replaces is new to the list, which would push the picked one off.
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
