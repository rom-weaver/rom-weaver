import { runInNewContext } from "node:vm";
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureEmulatorSaveStorage,
  continueEmulatorPlace,
  deleteEmulatorSave,
  importEmulatorSavePart,
  keepEmulatorPlace,
  keepEmulatorPlaceApart,
  listEmulatorSaves,
  prepareEmulatorPlaces,
  readEmulatorEarlierPlace,
  readEmulatorSave,
  readEmulatorStopState,
  registerEmulatorSaveBridge,
  releaseEmulatorPlace,
  saveEmulatorStopState,
} from "../../src/storage/browser/emulator-saves.ts";
import { createMemoryIndexedDb } from "./emulator-player-fixture.ts";

const gameId = "a".repeat(40);
const names = { gameId, gameName: gameId, label: "game.nes" };
let database: ReturnType<typeof createMemoryIndexedDb>;

const bytes = (...values: number[]) => new Uint8Array(values);
/** The one connection that the fake database gives every time. */
const connect = () =>
  new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("rom-weaver-emulator-saves", 6);
    request.onsuccess = () => resolve(request.result);
  });
const keep = (value: number, options: Partial<Parameters<typeof keepEmulatorPlace>[0]> = {}) =>
  keepEmulatorPlace({ ...names, data: bytes(value), saveId: gameId, ...options });
const stop = (value: number) => saveEmulatorStopState({ ...names, data: bytes(value) });
const importSave = (...values: number[]) =>
  importEmulatorSavePart({ data: bytes(...values), part: "sram", sha1: gameId });
const last = async () => (await readEmulatorStopState(gameId))?.data[0];
const earlier = async () => (await readEmulatorEarlierPlace(gameId))?.data[0];

/** A page that closes writes its place, and never gets to move it into the game's record. */
const leave = async (value: number, options?: Parameters<typeof keep>[1]) => {
  await prepareEmulatorPlaces();
  const kept = keep(value, options);
  database.failOpens(1);
  await expect(kept).rejects.toThrow("Connection to Indexed Database server lost.");
};

/** The same, in a browser that drops what the closing page handed to IndexedDB. */
const leaveUnstored = async (value: number, options?: Parameters<typeof keep>[1]) => {
  await prepareEmulatorPlaces();
  database.refuseWrites("state-slots");
  await expect(keep(value, { isLeaving: true, ...options })).rejects.toThrow();
  database.refuseWrites("");
};

/** A mounted player that holds `memory` and read `stored`. */
const mountPlayer = async (memory: Uint8Array) => {
  const frame = document.createElement("iframe");
  frame.srcdoc = "<p></p>";
  document.body.append(frame);
  const unregister = registerEmulatorSaveBridge(frame, gameId);
  const source = frame.contentWindow as Window & Record<string, unknown>;
  source.__romWeaverTakeSave = () => ({ ...names, data: memory, kind: "save-sram", source: "rom-weaver-emulator" });
  const send = async (kind: string) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { gameId, kind, source: "rom-weaver-emulator" },
        origin: window.location.origin,
        source,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  };
  await send("request-load-sram");
  return unregister;
};

beforeEach(() => {
  database = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", database.factory);
  vi.stubGlobal("origin", window.location.origin);
  releaseEmulatorPlace(gameId);
});

afterEach(async () => {
  // The browser closes the connection that is held open for a page that leaves.
  (await connect()).onclose?.(new Event("close"));
  configureEmulatorSaveStorage(true);
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("a place kept without a Stop", () => {
  it("is the one that Resume offers, and says that no Stop took it", async () => {
    await keep(1, { thumbnail: bytes(9) });
    expect(await readEmulatorStopState(gameId)).toMatchObject({
      data: bytes(1),
      isAuto: true,
      isOtherBuild: false,
      isOutdated: false,
      thumbnail: bytes(9),
    });
    await stop(2);
    expect(await readEmulatorStopState(gameId)).toMatchObject({ data: bytes(2), isAuto: false });
  });

  it("is there on the next visit when the page closed right after it wrote it", async () => {
    await leave(1);
    expect((await readEmulatorSave(gameId))?.stop).toBeUndefined();
    expect(await last()).toBe(1);
    // The second read finds it in the record.
    expect(await last()).toBe(1);
    expect((await readEmulatorSave(gameId))?.stop?.auto).toBe(true);
  });

  it("is there when the browser dropped what the closing page wrote to IndexedDB", async () => {
    await importSave(1, 2);
    const unregister = await mountPlayer(bytes(3, 4));
    await leaveUnstored(1, { thumbnail: bytes(9) });
    unregister();
    expect(await readEmulatorStopState(gameId)).toMatchObject({
      data: bytes(1),
      isAuto: true,
      isOutdated: false,
      thumbnail: bytes(9),
    });
    expect(Object.keys(localStorage)).toEqual([]);
    expect(await last()).toBe(1);
  });

  it("brings back a dropped one whose bytes came from the player's frame", async () => {
    // A frame has its own Uint8Array, which is not an instance of the page's.
    const data = runInNewContext("new Uint8Array([7, 8])") as Uint8Array;
    expect(data instanceof Uint8Array).toBe(false);
    await leaveUnstored(1, { data });
    expect((await readEmulatorStopState(gameId))?.data).toEqual(bytes(7, 8));
  });

  it("leaves no second copy once IndexedDB has it, and none of a large state", async () => {
    const kept = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) => void kept.set(key, value));
    vi.stubGlobal("localStorage", {
      clear: () => kept.clear(),
      getItem: (key: string) => kept.get(key) ?? null,
      removeItem: (key: string) => kept.delete(key),
      setItem,
    });
    await keep(1, { isLeaving: true });
    expect(setItem).toHaveBeenCalledOnce();
    expect(kept.size).toBe(0);
    await keep(2, { data: new Uint8Array(3 * 1024 * 1024), isLeaving: true });
    expect(setItem).toHaveBeenCalledOnce();
  });

  it("does not bring back a dropped one over a newer Stop, another game's, or deleted saves", async () => {
    await leaveUnstored(1);
    expect(await readEmulatorStopState("b".repeat(40))).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await stop(2);
    expect(await last()).toBe(2);
    await leaveUnstored(3);
    await deleteEmulatorSave(gameId);
    expect(await last()).toBeUndefined();
  });

  it("does not replace a Stop that came after it", async () => {
    await leave(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await stop(2);
    expect(await last()).toBe(2);
    expect(await earlier()).toBeUndefined();
  });

  it("is an older place when another tab stored a newer in-game save before the next visit", async () => {
    await importSave(1, 2);
    const unregister = await mountPlayer(bytes(1, 2));
    await leave(1);
    unregister();
    await importSave(9, 8);
    expect((await readEmulatorStopState(gameId))?.isOutdated).toBe(true);
  });

  it("is as new as the in-game save that it was taken with", async () => {
    await importSave(1, 2);
    const unregister = await mountPlayer(bytes(3, 4));
    await keep(1);
    unregister();
    expect((await readEmulatorSave(gameId))?.sram).toEqual(bytes(3, 4));
    expect((await readEmulatorStopState(gameId))?.isOutdated).toBe(false);
    await importSave(9, 8);
    expect((await readEmulatorStopState(gameId))?.isOutdated).toBe(true);
  });

  it("leaves the in-game save's age alone", async () => {
    await importSave(1, 2);
    const before = (await readEmulatorSave(gameId))?.updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await keep(1);
    expect((await readEmulatorSave(gameId))?.updatedAt).toBe(before);
  });

  it("gives way to a newer place while it waits for its picture", async () => {
    await prepareEmulatorPlaces();
    let finish: (picture: undefined) => void = () => undefined;
    const picture = new Promise<undefined>((resolve) => (finish = resolve));
    const waiting = keep(1, { picture });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = keep(2);
    finish(undefined);
    await Promise.all([waiting, newer]);
    expect(await last()).toBe(2);
  });

  it("is not kept while save storage is off", async () => {
    configureEmulatorSaveStorage(false);
    await keep(1);
    expect(database.writes()).toBe(0);
  });

  it("goes with the game's saves, also when no record names it yet", async () => {
    await leave(1);
    await deleteEmulatorSave(gameId);
    expect(await last()).toBeUndefined();
    expect(await listEmulatorSaves()).toEqual([]);
  });

  it("says when another build of the emulator made it", async () => {
    vi.stubGlobal("__EMULATORJS_BUILD__", "old");
    await keep(1);
    expect((await readEmulatorStopState(gameId))?.isOtherBuild).toBe(false);
    vi.stubGlobal("__EMULATORJS_BUILD__", "new");
    expect((await readEmulatorStopState(gameId))?.isOtherBuild).toBe(true);
  });
});

describe("the place before a game was started over", () => {
  it("stays until the game is started over again", async () => {
    await stop(1);
    releaseEmulatorPlace(gameId);
    await keep(2);
    await keep(3);
    expect([await last(), await earlier()]).toEqual([3, 1]);
    releaseEmulatorPlace(gameId);
    await keep(4);
    expect([await last(), await earlier()]).toEqual([4, 3]);
  });

  it("is not made by a game that went on from its place", async () => {
    await stop(1);
    releaseEmulatorPlace(gameId);
    continueEmulatorPlace(gameId, (await readEmulatorStopState(gameId))?.key ?? "");
    await keep(2);
    expect([await last(), await earlier()]).toEqual([2, undefined]);
  });

  it("deletes the states that no place names any more", async () => {
    await stop(1);
    releaseEmulatorPlace(gameId);
    for (const value of [2, 3, 4]) await keep(value);
    const request = (await connect()).transaction("state-slots").objectStore("state-slots").getAllKeys();
    const keys = await new Promise((resolve) => {
      request.onsuccess = () => resolve(request.result);
    });
    expect(keys).toHaveLength(2);
  });

  it("keeps later saves apart once the in-game save is newer", async () => {
    await importSave(1, 2);
    await stop(1);
    releaseEmulatorPlace(gameId);
    await keep(2);
    await importSave(9, 8);
    const unregister = await mountPlayer(bytes(9, 8));
    expect(await keepEmulatorPlaceApart(gameId, bytes(1))).toBe(true);
    unregister();
  });
});
