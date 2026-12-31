import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmulatorSaveExport,
  deleteEmulatorSave,
  deleteEmulatorStateSlot,
  importEmulatorSave,
  importEmulatorSavePart,
  listEmulatorRecentSaves,
  listEmulatorSaves,
  listEmulatorStateSlots,
  loadEmulatorSaveSlots,
  registerEmulatorSaveBridge,
  rememberEmulatorGameKey,
  saveEmulatorStateSlot,
  writeEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import { EMULATOR_STATES_CHANGED_EVENT } from "../../src/storage/browser/emulator-state-slots.ts";

const gameId = "a".repeat(40);
const stores = new Map<string, Map<string, unknown>>();
const reads: string[] = [];

/** IndexedDB with several stores per transaction, which settles each request in a later task. */
const createDatabase = () => {
  const transaction = (names: string | string[]) => {
    let pending = 0;
    let aborted = false;
    const events = {
      abort: () => {
        aborted = true;
        setTimeout(() => events.onabort?.());
      },
      error: null,
      objectStore: (name: string) => {
        if (![names].flat().includes(name)) throw new Error(`${name} is not in this transaction`);
        const values = stores.get(name);
        if (!values) throw new Error(`Missing store ${name}`);
        return {
          delete: (key: string) => request(() => values.delete(key)),
          get: (key: string) =>
            request(() => {
              reads.push(key);
              return structuredClone(values.get(key));
            }),
          getAll: () => request(() => structuredClone([...values.values()])),
          getAllKeys: () => request(() => [...values.keys()]),
          put: (value: unknown, key: string) => request(() => values.set(key, structuredClone(value))),
        };
      },
      onabort: undefined as (() => void) | undefined,
      oncomplete: undefined as (() => void) | undefined,
    };
    const request = (operation: () => unknown) => {
      const result = { onsuccess: undefined as (() => void) | undefined, result: undefined as unknown };
      pending += 1;
      setTimeout(() => {
        if (aborted) return;
        result.result = operation();
        result.onsuccess?.();
        pending -= 1;
        if (!pending) events.oncomplete?.();
      });
      return result;
    };
    return events;
  };
  const database = {
    close: () => undefined,
    createObjectStore: (name: string) => stores.set(name, new Map()),
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    transaction,
  };
  return {
    open: () => {
      const request = {
        onsuccess: undefined as (() => void) | undefined,
        onupgradeneeded: undefined as (() => void) | undefined,
        result: database,
      };
      setTimeout(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  } as unknown as IDBFactory;
};

const blobCount = () => stores.get("state-slots")?.size ?? 0;

/** Sends the messages a mounted player sends, and waits for each state to be stored. */
const createPlayer = () => {
  const host = new EventTarget() as EventTarget & { origin: string };
  host.origin = "http://app";
  const replies: { slot?: number; data: Uint8Array | null }[] = [];
  const source = { postMessage: (message: { slot?: number; data: Uint8Array | null }) => replies.push(message) };
  const frame = {
    contentWindow: source,
    hasAttribute: () => false,
    isConnected: true,
    ownerDocument: { defaultView: host },
  } as unknown as HTMLIFrameElement;
  const dispose = registerEmulatorSaveBridge(frame, gameId);
  const post = (data: Record<string, unknown>) => {
    const event = new Event("message");
    Object.assign(event, { data: { gameId, source: "rom-weaver-emulator", ...data }, origin: "http://app", source });
    Object.defineProperty(event, "source", { value: source });
    Object.defineProperty(event, "origin", { value: "http://app" });
    Object.defineProperty(event, "data", { value: { gameId, source: "rom-weaver-emulator", ...data } });
    host.dispatchEvent(event);
  };
  const save = async (bytes: number[], extra: { slot?: number; thumbnail?: Uint8Array } = {}) => {
    const stored = new Promise((resolve) =>
      host.addEventListener(EMULATOR_STATES_CHANGED_EVENT, resolve, { once: true }),
    );
    post({ data: new Uint8Array(bytes), gameLabel: "Game", gameName: gameId, kind: "save-state", ...extra });
    await stored;
  };
  const load = async (slot?: number) => {
    const count = replies.length;
    post({ kind: "request-load-state", ...(slot ? { slot } : {}) });
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(count));
    return replies.at(-1)?.data;
  };
  return { dispose, load, replies, save };
};

const record = async () => (await listEmulatorSaves()).find((save) => save.gameId === gameId);

beforeEach(() => {
  reads.length = 0;
  stores.clear();
  // A database from before state slots. The upgrade adds the new store and keeps this record.
  stores.set(
    "games",
    new Map([[gameId, { gameId, gameName: gameId, label: "Game", state: new Uint8Array([1]), updatedAt: 5 }]]),
  );
  vi.stubGlobal("indexedDB", createDatabase());
});

describe("emulator state slots", () => {
  it("tells the player when a slot cannot be read, rather than that it is empty", async () => {
    const player = createPlayer();
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new Error("Connection to Indexed Database server lost");
      },
    });
    await player.load(2);
    expect(player.replies).toEqual([expect.objectContaining({ kind: "load-failed", slot: 2 })]);
    player.dispose();
  });

  it("shows a state saved before slots existed as slot 1", async () => {
    expect(await listEmulatorStateSlots(gameId)).toEqual([{ slot: 1, size: 1 }]);
    expect(stores.has("state-slots")).toBe(true);
  });

  it("stores and loads each slot on its own, with its thumbnail", async () => {
    const player = createPlayer();
    await player.save([2, 2], { slot: 3, thumbnail: new Uint8Array([9]) });
    await player.save([4], { slot: 9 });
    expect(await player.load(3)).toEqual(new Uint8Array([2, 2]));
    expect(await player.load(9)).toEqual(new Uint8Array([4]));
    expect(await player.load(1)).toEqual(new Uint8Array([1]));
    expect(await player.load()).toEqual(new Uint8Array([1]));
    expect(await player.load(2)).toBeNull();
    const slots = await listEmulatorStateSlots(gameId);
    expect(slots.map(({ slot, size }) => [slot, size])).toEqual([
      [1, 1],
      [3, 2],
      [9, 1],
    ]);
    expect(slots[1]?.thumbnail).toEqual(new Uint8Array([9]));
    player.dispose();
  });

  it("deletes a replaced or removed slot's stored bytes", async () => {
    const player = createPlayer();
    await player.save([2], { slot: 3 });
    await player.save([3], { slot: 3 });
    // The new state and its thumbnail copy.
    expect(blobCount()).toBe(2);
    await deleteEmulatorStateSlot(gameId, 3);
    expect(blobCount()).toBe(0);
    await player.save([5], { slot: 4 });
    await deleteEmulatorSave(gameId);
    expect(blobCount()).toBe(0);
    player.dispose();
  });

  const backup = { gameId, gameName: gameId, label: "Game", updatedAt: 1, sram: new Uint8Array([9]) };

  it("keeps omitted slots in both SRAM-only and slotted backups", async () => {
    const player = createPlayer();
    await player.save([3], { slot: 3 });
    await importEmulatorSave(createEmulatorSaveExport(backup).blob);
    expect.soft(await player.load(1)).toEqual(new Uint8Array([1]));
    await player.save([8], { slot: 2 });
    const slotData = [{ slot: 2, savedAt: 1, state: new Uint8Array([2]) }];
    await importEmulatorSave(createEmulatorSaveExport({ ...backup, slotData }).blob);
    expect(await player.load(2)).toEqual(new Uint8Array([2]));
    expect(await player.load(3)).toEqual(new Uint8Array([3]));
    player.dispose();
  });

  it.each([
    [10, 20, 1],
    [20, 10, 2],
    [0, 10, 1],
    [10, 0, 1],
  ])("compares conflict time %i with device time %i per slot", async (savedAt, deviceTime, expected) => {
    const player = createPlayer();
    const state = new Uint8Array([2]);
    const slotData = [
      { slot: 1, savedAt },
      { slot: 2, savedAt, state },
    ];
    const copy = createEmulatorSaveExport({ ...backup, gameId: gameId + "-conflict", state, slotData });
    for (const slot of [1, 2]) {
      await saveEmulatorStateSlot({ ...backup, slot, data: new Uint8Array([1]), savedAt: deviceTime });
    }
    await importEmulatorSave(copy.blob);
    expect((await record())?.sram).toEqual(backup.sram);
    for (const slot of [1, 2]) expect.soft(await player.load(slot)).toEqual(new Uint8Array([expected]));
    player.dispose();
  });

  it("recognizes an old conflict label but allows an ordinary backup with that label to replace slot 1", async () => {
    const player = createPlayer();
    const save = { ...backup, label: "Game (conflicting copy)", state: new Uint8Array([2]) };
    const { blob } = createEmulatorSaveExport(save);
    const legacy = JSON.parse(await blob.text());
    delete legacy.conflictCopy;
    await importEmulatorSave(new Blob([JSON.stringify(legacy)]));
    expect(await player.load(1)).toEqual(new Uint8Array([1]));
    await importEmulatorSave(blob);
    expect(await player.load(1)).toEqual(save.state);
    player.dispose();
  });

  it("replaces slot 1 of a conflict record from an old Export all entry that kept its ID", async () => {
    const conflictId = `${gameId}-conflict`;
    await saveEmulatorStateSlot({ ...backup, gameId: conflictId, slot: 1, data: new Uint8Array([1]), savedAt: 10 });
    const state = new Uint8Array([2]);
    const copy = { ...backup, gameId: conflictId, label: "Game (conflicting copy)", state };
    const legacy = JSON.parse(await createEmulatorSaveExport(copy, conflictId).blob.text());
    delete legacy.conflictCopy;
    expect(legacy.version).toBe(3);
    await importEmulatorSave(new Blob([JSON.stringify(legacy)]));
    expect((await listEmulatorSaves()).find((save) => save.gameId === conflictId)?.state).toEqual(state);
  });

  const localSave = { ...backup, sram: new Uint8Array([9, 0]) };

  it.each(["ordinary", "version 1", "conflicting"])("keeps local SRAM for a state-only backup (%s)", async (kind) => {
    stores.get("games")?.set(gameId, localSave);
    const state = new Uint8Array([2, 3]);
    const id = kind === "conflicting" ? gameId + "-conflict" : gameId;
    const { blob } = createEmulatorSaveExport({
      ...backup,
      gameId: id,
      sram: undefined,
      state,
      slotData: [{ slot: 1, savedAt: 42 }],
    });
    const legacy = { ...JSON.parse(await blob.text()), version: 1, slots: undefined };
    await importEmulatorSave(kind === "version 1" ? new Blob([JSON.stringify(legacy)]) : blob);
    expect(await record()).toMatchObject({ state, sram: localSave.sram, updatedAt: localSave.updatedAt });
    expect(await listEmulatorRecentSaves(gameId)).toEqual([]);
  });

  it("lists the old in-game save when the backup replaces it", async () => {
    stores.get("games")?.set(gameId, localSave);
    const sram = new Uint8Array([4, 5]);
    await importEmulatorSave(createEmulatorSaveExport({ ...backup, sram }).blob);
    expect((await record())?.sram).toEqual(sram);
    expect(await listEmulatorRecentSaves(gameId)).toMatchObject([
      { data: localSave.sram, savedAt: localSave.updatedAt },
    ]);
  });

  it("keeps the game key of the record an import replaces", async () => {
    await writeEmulatorSave(backup);
    await rememberEmulatorGameKey(gameId, "game-key");
    await importEmulatorSave(createEmulatorSaveExport(backup).blob);
    expect((await record())?.gameKey).toBe("game-key");
  });

  it("exports every slot and restores them on import", async () => {
    const player = createPlayer();
    await player.save([7, 7], { slot: 2, thumbnail: new Uint8Array([8]) });
    const save = await record();
    if (!save) throw new Error("missing save");
    const { blob } = createEmulatorSaveExport(await loadEmulatorSaveSlots(save));
    expect(JSON.parse(await blob.text()).version).toBe(4);
    await deleteEmulatorSave(gameId);

    await importEmulatorSave(blob);

    expect(await player.load(2)).toEqual(new Uint8Array([7, 7]));
    expect(await player.load(1)).toEqual(new Uint8Array([1]));
    expect((await listEmulatorStateSlots(gameId))[1]?.thumbnail).toEqual(new Uint8Array([8]));
    player.dispose();
  });

  it("lists thumbnails without reading the state bytes", async () => {
    const player = createPlayer();
    await player.save([7, 7], { slot: 2, thumbnail: new Uint8Array([8]) });
    await player.save([6], { slot: 3 });
    const stateKeys = () =>
      [...(stores.get("state-slots") ?? [])].flatMap(([key, value]) =>
        (value as { data?: unknown }).data ? [key] : [],
      );

    reads.length = 0;
    expect((await listEmulatorStateSlots(gameId)).map((slot) => slot.thumbnail)).toEqual([
      undefined,
      new Uint8Array([8]),
      undefined,
    ]);
    expect(reads.filter((key) => stateKeys().includes(key))).toEqual([]);

    // A state stored before thumbnails had their own entry is read once to make one.
    for (const key of stores.get("state-slots")?.keys() ?? []) {
      if (key.endsWith("#thumbnail")) stores.get("state-slots")?.delete(key);
    }
    expect((await listEmulatorStateSlots(gameId))[1]?.thumbnail).toEqual(new Uint8Array([8]));
    reads.length = 0;
    expect((await listEmulatorStateSlots(gameId))[1]?.thumbnail).toEqual(new Uint8Array([8]));
    expect(reads.filter((key) => stateKeys().includes(key))).toEqual([]);
    expect(await player.load(2)).toEqual(new Uint8Array([7, 7]));

    await deleteEmulatorSave(gameId);
    expect([...(stores.get("state-slots")?.keys() ?? [])]).toEqual([]);
    player.dispose();
  });

  it("keeps the later slots when a save without a slot list replaces the record", async () => {
    const player = createPlayer();
    await player.save([7], { slot: 2 });
    await writeEmulatorSave({
      gameId,
      gameName: gameId,
      label: "Older backup",
      state: new Uint8Array([3]),
      updatedAt: 1,
    });
    expect(await player.load(1)).toEqual(new Uint8Array([3]));
    expect(await player.load(2)).toEqual(new Uint8Array([7]));
    player.dispose();
  });

  it("imports a raw save state into the chosen slot", async () => {
    await importEmulatorSavePart({ data: new Uint8Array([6]), part: "state", sha1: gameId, slot: 5 });
    expect((await listEmulatorStateSlots(gameId)).map(({ slot }) => slot)).toEqual([1, 5]);
    expect((await record())?.label).toBe("Game");
  });
});
