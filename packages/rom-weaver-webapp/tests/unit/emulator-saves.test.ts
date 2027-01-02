import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  adoptEmulatorSave,
  createEmulatorSaveExport,
  configureEmulatorSaveStorage,
  clearPendingTestSave,
  clearEmulatorSavePreview,
  copyEmulatorSaveSram,
  undoEmulatorSaveCopy,
  listEmulatorRecentSaves,
  deleteEmulatorSave,
  findSavesOfOtherVersions,
  importEmulatorSave,
  importEmulatorSavePart,
  importPs2MemoryCard,
  registerEmulatorSaveBridge,
  listEmulatorSaveSha1s,
  listEmulatorSaves,
  loadDroppedSram,
  parseSerializedEmulatorSave,
  readPendingTestSave,
  readPendingTestSaves,
  rememberEmulatorGameKey,
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  stagePendingTestSave,
  serializeEmulatorSave,
  writeEmulatorSave,
  type EmulatorSaveRecord,
} from "../../src/storage/browser/emulator-saves.ts";

const psxCard = (firstBlockState: number) => {
  const card = new Uint8Array(128 * 1024);
  card.set([0x4d, 0x43]);
  for (let block = 1; block <= 15; block += 1) card[block * 128] = 0xa0;
  card[128] = firstBlockState;
  return card;
};

type FakeRequest = {
  error: Error | null;
  onerror: (() => void) | null;
  onsuccess: (() => void) | null;
  onupgradeneeded: (() => void) | null;
  result: unknown;
};

type FakeCursor = {
  continue: () => void;
  update: (value: unknown) => void;
  value: unknown;
};

type FakeCursorRequest = {
  error: Error | null;
  onerror: (() => void) | null;
  onsuccess: (() => void) | null;
  result: FakeCursor | null;
};

type FakeTransaction = {
  abort: () => void;
  aborted: boolean;
  pendingRequests: number;
  /** Set on a serialized transaction: its requests wait for `ready`, and completing calls `settle`. */
  ready?: Promise<void>;
  settle?: () => void;
  error: Error | null;
  onabort: (() => void) | null;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  objectStore: (name: string) => FakeObjectStore;
};

class FakeObjectStore {
  constructor(
    private readonly values: Map<string, unknown>,
    private readonly transaction: FakeTransaction,
  ) {}

  get(key: string): FakeRequest {
    return this.finish(() => this.values.get(key));
  }

  getKey(key: string): FakeRequest {
    return this.finish(() => (this.values.has(key) ? key : undefined));
  }

  getAllKeys(): FakeRequest {
    return this.finish(() => [...this.values.keys()]);
  }

  getAll(): FakeRequest {
    return this.finish(() => [...this.values.values()]);
  }

  put(value: unknown, key: string): FakeRequest {
    return this.finish(() => {
      this.values.set(key, value);
      return key;
    });
  }

  openCursor(): FakeCursorRequest {
    const entries = [...this.values.entries()];
    const request: FakeCursorRequest = { error: null, onerror: null, onsuccess: null, result: null };
    let index = 0;
    const step = () => {
      queueMicrotask(() => {
        const entry = entries[index];
        index += 1;
        if (!entry) {
          request.result = null;
          request.onsuccess?.();
          return;
        }
        const [key, value] = entry;
        request.result = {
          continue: step,
          update: (next: unknown) => this.values.set(key, next),
          value,
        };
        request.onsuccess?.();
      });
    };
    step();
    return request;
  }

  delete(key: string): FakeRequest {
    return this.finish(() => {
      this.values.delete(key);
      return undefined;
    });
  }

  private finish(result: () => unknown): FakeRequest {
    const request: FakeRequest = {
      error: null,
      onerror: null,
      onsuccess: null,
      onupgradeneeded: null,
      result: undefined,
    };
    this.transaction.pendingRequests += 1;
    const run = () => {
      request.result = result();
      request.onsuccess?.();
      this.transaction.pendingRequests -= 1;
      if (!this.transaction.aborted && this.transaction.pendingRequests === 0) {
        this.transaction.oncomplete?.();
        this.transaction.settle?.();
      }
    };
    if (this.transaction.ready) void this.transaction.ready.then(run);
    else queueMicrotask(run);
    return request;
  }
}

class FakeDatabase {
  readonly objectStoreNames = { contains: (name: string) => this.stores.has(name) };
  private readonly stores = new Map<string, Map<string, unknown>>([["games", new Map()]]);

  createObjectStore(name: string) {
    const values = new Map<string, unknown>();
    this.stores.set(name, values);
    return new FakeObjectStore(values, this.createTransaction(name, "readwrite"));
  }

  seed(key: string, value: unknown) {
    this.stores.get("games")?.set(key, value);
  }

  keys(name: string) {
    return [...(this.stores.get(name)?.keys() ?? [])];
  }

  stored(key: string) {
    return this.stores.get("games")?.get(key);
  }

  transaction(name: string | string[] = "games", mode: IDBTransactionMode = "readonly") {
    return this.createTransaction(name, mode);
  }

  private createTransaction(name: string | string[], _mode: IDBTransactionMode): FakeTransaction {
    const transaction = {} as FakeTransaction;
    transaction.error = null;
    transaction.aborted = false;
    transaction.pendingRequests = 0;
    transaction.abort = () => {
      transaction.aborted = true;
      queueMicrotask(() => transaction.onabort?.());
    };
    transaction.onabort = null;
    transaction.onerror = null;
    transaction.oncomplete = null;
    transaction.objectStore = (storeName) => {
      const values = this.stores.get(storeName ?? [name].flat()[0] ?? "");
      if (!values) throw new Error(`Missing fake object store: ${String(storeName ?? name)}`);
      return new FakeObjectStore(values, transaction);
    };
    return transaction;
  }

  close() {
    // The fake database has no resources to release.
  }
}

/** Runs `readwrite` transactions one at a time in the order they were opened, as IndexedDB does for one store. */
class SerialFakeDatabase extends FakeDatabase {
  private lastWrite = Promise.resolve();

  override transaction(name: string | string[] = "games", mode: IDBTransactionMode = "readonly") {
    const transaction = super.transaction(name, mode);
    if (mode !== "readwrite") return transaction;
    transaction.ready = this.lastWrite;
    this.lastWrite = new Promise((resolve) => {
      transaction.settle = resolve;
    });
    return transaction;
  }
}

// `upgrade: false` stands in for a database already on the current version, so
// the open runs without the migration the upgrade would otherwise perform.
const createFakeIndexedDb = (database = new FakeDatabase(), { upgrade = true } = {}) => {
  const factory = {
    databases() {
      if (this !== factory) throw new Error("IDBFactory.databases requires its receiver.");
      return Promise.resolve([]);
    },
    open: () => {
      const request: FakeRequest & { transaction: FakeTransaction } = {
        error: null,
        onerror: null,
        onsuccess: null,
        onupgradeneeded: null,
        result: database,
        transaction: database.transaction(),
      };
      queueMicrotask(() => {
        if (upgrade) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  return factory as unknown as IDBFactory;
};

const record: EmulatorSaveRecord = {
  gameId: "rom-weaver-nes",
  gameName: "rom-weaver-nes",
  label: "Some Game (USA).nes",
  sram: new Uint8Array([4, 5, 6]),
  state: new Uint8Array([1, 2, 3]),
  updatedAt: 1,
};

const sha1 = "0123456789abcdef0123456789abcdef01234567";

beforeEach(() => {
  vi.stubGlobal("indexedDB", createFakeIndexedDb());
});

describe("emulator saves", () => {
  it("migrates suffixed CHD saves without losing bytes or metadata", async () => {
    const database = new FakeDatabase();
    const legacy = { ...record, gameId: `${sha1}.chd`, gameName: `${sha1}.chd` };
    database.seed(legacy.gameId, legacy);
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));
    expect((await listEmulatorSaves()).find((save) => save.gameId === sha1)).toEqual({
      ...legacy,
      gameId: sha1,
      gameName: sha1,
    });
    expect(database.stored(legacy.gameId)).toBeUndefined();
  });

  it("preserves conflicting CHD saves while filling missing canonical parts", async () => {
    const database = new FakeDatabase();
    const legacy = { ...record, gameId: `${sha1}.chd`, gameName: `${sha1}.chd` };
    const canonical = {
      ...record,
      gameId: sha1,
      gameName: sha1,
      sram: undefined,
      state: new Uint8Array([9]),
      label: "Canonical",
      updatedAt: 5,
    };
    database.seed(legacy.gameId, legacy);
    database.seed(sha1, canonical);
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));
    expect((await listEmulatorSaves()).find((save) => save.gameId === sha1)).toEqual({
      ...canonical,
      sram: legacy.sram,
    });
    expect(database.stored(`${sha1}.chd-conflict`)).toEqual({ ...legacy, gameId: `${sha1}.chd-conflict` });
    database.seed(legacy.gameId, { ...legacy, label: "Another legacy save" });
    await listEmulatorSaves();
    expect(database.stored(`${sha1}.chd-conflict`)).toEqual({ ...legacy, gameId: `${sha1}.chd-conflict` });
    expect(database.stored(`${sha1}.chd-conflict-1`)).toEqual({
      ...legacy,
      gameId: `${sha1}.chd-conflict-1`,
      label: "Another legacy save",
    });
    await deleteEmulatorSave(sha1);
    expect((await listEmulatorSaves()).find((save) => save.gameId === sha1)).toBeUndefined();
  });

  it("stages and reads a defensive copy of one pending test save", async () => {
    const data = new Uint8Array([1, 2, 3]);
    const staged = await stagePendingTestSave({
      data,
      fileName: "  Zelda.srm  ",
      platform: " nes ",
      gameId: " zelda ",
      romSha1: ` ${sha1.toUpperCase()} `,
    });
    data[0] = 9;
    staged.bytes[1] = 9;

    expect(staged).toMatchObject({ fileName: "Zelda.srm", platform: "nes", gameId: "zelda", romSha1: sha1 });
    expect((await readPendingTestSave())?.bytes).toEqual(new Uint8Array([1, 2, 3]));

    const read = await readPendingTestSave();
    if (!read) throw new Error("Expected a staged pending test save.");
    read.bytes[2] = 9;
    expect((await readPendingTestSave())?.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("stages a dropped save that names no game", async () => {
    const staged = await stagePendingTestSave({ data: new Uint8Array([5]), fileName: "game.sav" });

    expect(staged).not.toHaveProperty("platform");
    expect(staged).not.toHaveProperty("gameId");
    expect(await readPendingTestSave()).toMatchObject({ bytes: new Uint8Array([5]), fileName: "game.sav" });
    await expect(
      stagePendingTestSave({ data: new Uint8Array([5]), fileName: "game.sav", platform: "nes" }),
    ).rejects.toThrow("requires a game ID");
  });

  it("stores a dropped SRAM only when its ROM has none stored", async () => {
    expect(await loadDroppedSram(sha1.toUpperCase(), new Uint8Array([1, 2]), "game.nes")).toBe("stored");
    expect(await loadDroppedSram(sha1, new Uint8Array([3]), "game.nes")).toBe("preview");
    expect((await listEmulatorSaves()).find((save) => save.gameId === sha1)).toMatchObject({
      label: "game.nes",
      sram: new Uint8Array([1, 2]),
    });
    clearEmulatorSavePreview(sha1);
  });

  it.each([
    { stored: "a new card", card: 0xa0, dropped: "a save", data: 0x51, outcome: "stored" },
    { stored: "a new card", card: 0xa0, dropped: "a new card", data: 0xa0, outcome: "preview" },
    { stored: "a new card", card: 0xa0, dropped: "a deleted save", data: 0xa1, outcome: "preview" },
    { stored: "a save", card: 0x51, dropped: "a save", data: 0x51, outcome: "preview" },
    { stored: "a deleted save", card: 0xa1, dropped: "a save", data: 0x51, outcome: "preview" },
  ])("with $stored stored, a dropped card with $dropped ends as $outcome", async ({ card, data, outcome }) => {
    const state = new Uint8Array([7]);
    const stored = psxCard(card);
    const dropped = psxCard(data);
    // Tells the two cards apart, also when both hold the same kind of content.
    dropped[8192] = 1;
    await writeEmulatorSave({ gameId: sha1, gameName: sha1, label: "game.cue", sram: stored, state, updatedAt: 1 });
    try {
      expect(await loadDroppedSram(sha1, dropped, "game.cue")).toBe(outcome);
      const [save] = await listEmulatorSaves();
      expect(save?.sram).toEqual(outcome === "stored" ? dropped : stored);
      expect(save?.state).toEqual(state);
    } finally {
      clearEmulatorSavePreview(sha1);
    }
  });

  it("previews a dropped SRAM when storage cannot keep it", async () => {
    vi.stubGlobal("indexedDB", undefined);
    try {
      expect(await loadDroppedSram(sha1, new Uint8Array([1]), "game.nes")).toBe("preview");
    } finally {
      clearEmulatorSavePreview(sha1);
    }
  });

  it("only previews a dropped SRAM while save storage is off", async () => {
    configureEmulatorSaveStorage(false);
    try {
      expect(await loadDroppedSram(sha1, new Uint8Array([1]), "game.nes")).toBe("preview");
    } finally {
      configureEmulatorSaveStorage(true);
      clearEmulatorSavePreview(sha1);
    }
    expect(await listEmulatorSaves()).toEqual([]);
  });

  it("keeps a held save only in this page while save storage is off", async () => {
    await stagePendingTestSave({ data: new Uint8Array([4]), fileName: "older.sav" });
    configureEmulatorSaveStorage(false);
    try {
      const staged = await stagePendingTestSave({ data: new Uint8Array([5]), fileName: "game.sav" });

      expect(staged.memoryOnly).toBe(true);
      expect(await readPendingTestSave()).toMatchObject({ fileName: "game.sav", memoryOnly: true });
      vi.resetModules();
      const reloaded = await import("../../src/storage/browser/emulator-saves.ts");
      expect(await reloaded.readPendingTestSave()).toBeUndefined();
    } finally {
      configureEmulatorSaveStorage(true);
    }
    await clearPendingTestSave();
    expect(await readPendingTestSave()).toBeUndefined();
  });

  it("holds a save in memory while storage is off even when IndexedDB is missing", async () => {
    configureEmulatorSaveStorage(false);
    vi.stubGlobal("indexedDB", undefined);
    try {
      await stagePendingTestSave({ data: new Uint8Array([5]), fileName: "game.sav" });
      expect(await readPendingTestSave()).toMatchObject({ bytes: new Uint8Array([5]), memoryOnly: true });
    } finally {
      configureEmulatorSaveStorage(true);
      vi.stubGlobal("indexedDB", createFakeIndexedDb());
      await clearPendingTestSave();
    }
  });

  it.each(["missing", "denied"])("consumes a memory-only held save when IndexedDB is %s", async (availability) => {
    configureEmulatorSaveStorage(false);
    vi.stubGlobal(
      "indexedDB",
      availability === "missing"
        ? undefined
        : {
            open: () => {
              throw new Error("IndexedDB denied");
            },
          },
    );
    try {
      await stagePendingTestSave({ data: new Uint8Array([5]), fileName: "game.sav", slot: "dropped" });
      await expect(clearPendingTestSave("dropped")).resolves.toBeUndefined();
      expect(await readPendingTestSaves()).toEqual([]);
      vi.stubGlobal("indexedDB", createFakeIndexedDb());
    } finally {
      configureEmulatorSaveStorage(true);
      vi.stubGlobal("indexedDB", createFakeIndexedDb());
      await clearPendingTestSave();
    }
  });

  it("keeps a replacement save when an earlier discard finishes", async () => {
    const database = new FakeDatabase();
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));
    configureEmulatorSaveStorage(false);
    let releaseDeletion: () => void = vi.fn();
    let deletionReached: () => void = vi.fn();
    const deletionPending = new Promise<void>((resolve) => {
      deletionReached = resolve;
    });
    const originalTransaction = database.transaction.bind(database);
    let holdNextWrite = false;
    const transactionSpy = vi.spyOn(database, "transaction").mockImplementation((name, mode) => {
      const transaction = originalTransaction(name, mode);
      if (mode === "readwrite" && holdNextWrite) {
        holdNextWrite = false;
        let oncomplete: (() => void) | null = null;
        Object.defineProperty(transaction, "oncomplete", {
          get: () => () => {
            releaseDeletion = () => oncomplete?.();
            deletionReached();
          },
          set: (callback: (() => void) | null) => {
            oncomplete = callback;
          },
        });
      }
      return transaction;
    });
    try {
      await stagePendingTestSave({ data: new Uint8Array([65]), fileName: "A.sav", slot: "dropped" });
      holdNextWrite = true;
      const discard = clearPendingTestSave("dropped");
      await deletionPending;
      await stagePendingTestSave({ data: new Uint8Array([66]), fileName: "B.sav", slot: "dropped" });
      releaseDeletion();
      await discard;
      expect(await readPendingTestSaves()).toMatchObject([{ fileName: "B.sav", bytes: new Uint8Array([66]) }]);
    } finally {
      releaseDeletion();
      transactionSpy.mockRestore();
      configureEmulatorSaveStorage(true);
      await clearPendingTestSave();
    }
  });

  it("keeps a dropped save and a Save editor hand-off in separate slots, newest first", async () => {
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(10);
      await stagePendingTestSave({ data: new Uint8Array([1]), fileName: "edit.sav", gameId: "g", platform: "gba" });
      now.mockReturnValue(20);
      await stagePendingTestSave({ data: new Uint8Array([2]), fileName: "drop.srm", slot: "dropped" });
      expect((await readPendingTestSaves()).map((save) => [save.fileName, save.slot])).toEqual([
        ["drop.srm", "dropped"],
        ["edit.sav", "handoff"],
      ]);

      await clearPendingTestSave("handoff");
      expect((await readPendingTestSaves()).map((save) => save.fileName)).toEqual(["drop.srm"]);
      await clearPendingTestSave();
      expect(await readPendingTestSaves()).toEqual([]);
    } finally {
      now.mockRestore();
    }
  });

  it("replaces and clears the fixed pending test save", async () => {
    await stagePendingTestSave({ data: new Uint8Array([1]), fileName: "first.sav", platform: "gba", gameId: "first" });
    await stagePendingTestSave({
      data: new Blob([new Uint8Array([7, 8])]),
      fileName: "second.sav",
      platform: "gba",
      gameId: "second",
    });

    expect(await readPendingTestSave()).toMatchObject({
      bytes: new Uint8Array([7, 8]),
      fileName: "second.sav",
      gameId: "second",
    });
    await clearPendingTestSave();
    expect(await readPendingTestSave()).toBeUndefined();
  });

  it("adds pending-save storage without changing existing game records", async () => {
    const database = new FakeDatabase();
    database.seed(record.gameId, record);
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));

    await stagePendingTestSave({ data: new Uint8Array([7]), fileName: "save.srm", platform: "nes", gameId: "game" });

    expect(await listEmulatorSaves()).toEqual([record]);
    expect(database.stored(record.gameId)).toEqual(record);
  });

  it("rejects invalid pending test saves before writing", async () => {
    await expect(
      stagePendingTestSave({ data: new Uint8Array(), fileName: "save.srm", platform: "nes", gameId: "game" }),
    ).rejects.toThrow("uploaded emulator save is empty");
    await expect(
      stagePendingTestSave({ data: new Uint8Array([1]), fileName: " ", platform: "nes", gameId: "game" }),
    ).rejects.toThrow("requires a file name");
    await expect(
      stagePendingTestSave({
        data: new Uint8Array([1]),
        fileName: "save.srm",
        platform: "nes",
        gameId: "game",
        romSha1: "invalid",
      }),
    ).rejects.toThrow("40-character SHA-1 checksum");
  });

  it("round-trips the export format and app-owned IndexedDB record", async () => {
    const serialized = serializeEmulatorSave(record);
    const parsed = parseSerializedEmulatorSave(serialized);
    expect(parsed.state).toEqual(record.state);
    expect(parsed.sram).toEqual(record.sram);

    await writeEmulatorSave(record);
    expect(await listEmulatorSaves()).toEqual([{ ...record, updatedAt: expect.any(Number) }]);

    const exported = createEmulatorSaveExport(record);
    const imported = await importEmulatorSave(exported.blob);
    expect(imported.gameId).toBe(record.gameId);
    expect(imported.state).toEqual(record.state);
    expect(imported.sram).toEqual(record.sram);
  });

  it("exports a conflicting copy as its game's own save, so an import puts it in place", async () => {
    await writeEmulatorSave({ ...record, gameId: sha1, gameName: sha1 });
    for (const [index, suffix] of ["-conflict", "-conflict-1", ".chd-conflict"].entries()) {
      const gameId = `${sha1}${suffix}`;
      const { blob } = createEmulatorSaveExport({ ...record, gameId, gameName: gameId, sram: new Uint8Array([index]) });
      expect(await importEmulatorSave(blob)).toMatchObject({ gameId: sha1, gameName: sha1 });
      expect((await listEmulatorSaves()).map(({ gameId: id, sram }) => [id, sram])).toEqual([
        [sha1, new Uint8Array([index])],
      ]);
    }
  });

  it("stores display metadata beside the derived key", async () => {
    await writeEmulatorSave(record);
    const [stored] = await listEmulatorSaves();
    expect(Object.keys(stored || {}).sort()).toEqual(["gameId", "gameName", "label", "sram", "state", "updatedAt"]);
    expect(JSON.parse(serializeEmulatorSave(record))).toHaveProperty("label", record.label);
  });

  it("replaces only SRAM and preserves the selected record metadata and state", async () => {
    await writeEmulatorSave(record);
    const replaced = await replaceEmulatorSaveSram(record.gameId, new Uint8Array([8, 9]), record.sram);
    expect(replaced).toMatchObject({ gameId: record.gameId, gameName: record.gameName, label: record.label });
    expect(replaced.sram).toEqual(new Uint8Array([8, 9]));
    expect(replaced.state).toEqual(record.state);
  });

  it("rejects a stale SRAM replacement", async () => {
    await writeEmulatorSave(record);
    await replaceEmulatorSaveSram(record.gameId, new Uint8Array([8, 9]), record.sram);
    await expect(replaceEmulatorSaveSram(record.gameId, new Uint8Array([7]), record.sram)).rejects.toThrow(
      "stored SRAM changed",
    );
    expect((await listEmulatorSaves())[0]?.sram).toEqual(new Uint8Array([8, 9]));
  });

  it("keeps the ROM name a version 1 record carries", async () => {
    const database = new FakeDatabase();
    database.seed(record.gameId, { ...record, label: "Some Game (USA).nes" });
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));

    await listEmulatorSaves();
    await vi.waitFor(() => {
      expect(database.stored(record.gameId)).toMatchObject({ gameId: record.gameId });
      expect(database.stored(record.gameId)).toHaveProperty("label", "Some Game (USA).nes");
    });
  });

  it("keeps the ROM name without an upgrade", async () => {
    const database = new FakeDatabase();
    database.seed(record.gameId, { ...record, label: "Some Game (USA).nes" });
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database, { upgrade: false }));

    await listEmulatorSaves();
    await vi.waitFor(() => {
      expect(database.stored(record.gameId)).toMatchObject({ gameId: record.gameId });
      expect(database.stored(record.gameId)).toHaveProperty("label", "Some Game (USA).nes");
    });
  });

  it("lists the most recently saved game first", async () => {
    const database = new FakeDatabase();
    // Seeded rather than written so the timestamps differ; `writeEmulatorSave`
    // stamps `Date.now()`, which ties within a single millisecond.
    database.seed("rom-weaver-a", { ...record, gameId: "rom-weaver-a", gameName: "rom-weaver-a", updatedAt: 10 });
    database.seed("rom-weaver-z", { ...record, gameId: "rom-weaver-z", gameName: "rom-weaver-z", updatedAt: 20 });
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database, { upgrade: false }));

    const listed = await listEmulatorSaves();
    expect(listed.map((entry) => entry.gameId)).toEqual(["rom-weaver-z", "rom-weaver-a"]);
  });

  it("restores the ROM name from a version 1 export", async () => {
    const legacy = JSON.stringify({
      ...JSON.parse(serializeEmulatorSave(record)),
      label: "Some Game (USA).nes",
      version: 1,
    });
    const imported = await importEmulatorSave(new Blob([legacy]));
    expect(imported).toHaveProperty("label", "Some Game (USA).nes");
    expect(imported.state).toEqual(record.state);
  });

  it("limits imported display names", () => {
    const serialized = JSON.stringify({
      ...JSON.parse(serializeEmulatorSave(record)),
      label: "x".repeat(256),
    });
    expect(parseSerializedEmulatorSave(serialized).label).toHaveLength(255);
  });

  it("imports raw SRAM and save-state bytes with a normalized SHA-1", async () => {
    const importedSram = await importEmulatorSavePart({
      data: new Blob([new Uint8Array([7, 8, 9])]),
      part: "sram",
      sha1: `  ${sha1.toUpperCase()}  `,
    });
    expect(importedSram).toMatchObject({ gameId: sha1, gameName: sha1, label: "Imported save" });
    expect(importedSram.sram).toEqual(new Uint8Array([7, 8, 9]));

    const importedState = await importEmulatorSavePart({
      data: new Uint8Array([1, 2, 3]),
      part: "state",
      sha1,
    });
    expect(importedState.sram).toEqual(new Uint8Array([7, 8, 9]));
    expect(importedState.state).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("rejects invalid direct-import SHA-1 and data", async () => {
    await expect(
      importEmulatorSavePart({ data: new Uint8Array([1]), part: "sram", sha1: "not-a-sha-1" }),
    ).rejects.toThrow("40-character SHA-1 checksum");
    await expect(importEmulatorSavePart({ data: new Uint8Array(), part: "state", sha1 })).rejects.toThrow(
      "uploaded emulator save is empty",
    );

    const arrayBuffer = vi.fn();
    // A state can be larger than an in-game save, as a GameCube or Wii state is about 159 MB.
    for (const [part, mebibytes] of [
      ["state", 256],
      ["sram", 128],
    ] as const) {
      const oversized = { arrayBuffer, size: mebibytes * 1024 * 1024 + 1 } as unknown as Blob;
      await expect(importEmulatorSavePart({ data: oversized, part, sha1 })).rejects.toThrow(
        "uploaded emulator save is too large",
      );
    }
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it("merges a direct import with existing save parts and metadata", async () => {
    const existing: EmulatorSaveRecord = {
      ...record,
      gameId: sha1,
      gameName: sha1,
      label: "Known ROM.nes",
    };
    await writeEmulatorSave(existing);

    const imported = await importEmulatorSavePart({
      data: new Uint8Array([10, 11]),
      part: "state",
      sha1: sha1.toUpperCase(),
    });

    expect(imported).toMatchObject({ gameId: sha1, gameName: sha1, label: existing.label });
    expect(imported.sram).toEqual(existing.sram);
    expect(imported.state).toEqual(new Uint8Array([10, 11]));
  });

  it("rejects malformed save files and deletes a whole game record", async () => {
    expect(() => parseSerializedEmulatorSave("{}")).toThrow("The selected file is not a ROM Weaver EmulatorJS save.");

    await writeEmulatorSave(record);
    await deleteEmulatorSave(record.gameId);
    expect(await listEmulatorSaves()).toEqual([]);
  });

  it.each(["lists its databases", "cannot list its databases"])(
    "deletes RetroArch's own copy with a save, and no other game's, in a browser that %s",
    async (browser) => {
      const otherSha1 = "f".repeat(40);
      const saves = new FakeDatabase();
      const retroArch = new FakeDatabase();
      const files = [sha1, otherSha1].flatMap((name) => [`/data/saves/${name}.srm`, `/data/saves/${name}.rtc`]);
      const folder = retroArch.createObjectStore("FILE_DATA");
      for (const path of ["/data/saves/User", ...files]) folder.put({ contents: new Uint8Array([7]) }, path);
      const opened = (database: FakeDatabase, version?: number) =>
        createFakeIndexedDb(database, { upgrade: version !== undefined }).open("", version);
      const factory = {
        ...(browser === "lists its databases" ? { databases: async () => [{ name: "/data/saves", version: 21 }] } : {}),
        open: (name: string, version?: number) => {
          if (name === "/data/saves") return opened(retroArch, version);
          return opened(name === "rom-weaver-emulator-saves" ? saves : new FakeDatabase(), version);
        },
      };
      vi.stubGlobal("indexedDB", factory);
      // An old record can carry any name. Other games' files MUST NOT match it.
      for (const gameId of [sha1, `${otherSha1}-conflict`])
        await writeEmulatorSave({ ...record, gameId, gameName: "s" });

      await deleteEmulatorSave(`${otherSha1}-conflict`);
      const left = () => retroArch.keys("FILE_DATA");
      expect(left()).toEqual(["/data/saves/User", ...files]);
      await deleteEmulatorSave(sha1);
      expect(left()).toEqual(["/data/saves/User", ...files.slice(2)]);
    },
  );

  it("rejects malformed payloads and unsupported import parts", async () => {
    const database = new FakeDatabase();
    database.seed("invalid", { gameId: "invalid", gameName: "invalid", state: { nope: true } });
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database, { upgrade: false }));
    expect(await listEmulatorSaves()).toEqual([]);
    expect(() => parseSerializedEmulatorSave("not json")).toThrow("selected file is not valid JSON");
    expect(() =>
      parseSerializedEmulatorSave(JSON.stringify({ format: "wrong", version: 3, gameId: "id", gameName: "name" })),
    ).toThrow("not a ROM Weaver EmulatorJS save");
    expect(() =>
      parseSerializedEmulatorSave(
        JSON.stringify({ format: "rom-weaver-emulator-save", version: 3, gameId: "id", gameName: "name" }),
      ),
    ).toThrow("contains no save-state or SRAM data");
    expect(() =>
      parseSerializedEmulatorSave(
        JSON.stringify({
          format: "rom-weaver-emulator-save",
          version: 3,
          gameId: "id",
          gameName: "name",
          state: "no!",
        }),
      ),
    ).toThrow("Invalid save-state data");
    await expect(importEmulatorSavePart({ data: new Uint8Array([1]), part: "other" as never, sha1 })).rejects.toThrow(
      "save part is not supported",
    );
    await expect(importEmulatorSavePart({ data: {} as never, part: "state", sha1 })).rejects.toThrow(
      "not valid byte data",
    );
    const oversized = { size: 128 * 1024 * 1024 + 1, text: vi.fn() } as never;
    await expect(importEmulatorSave(oversized)).rejects.toThrow("save file is too large");
    vi.stubGlobal("indexedDB", undefined);
    await expect(listEmulatorSaves()).rejects.toThrow("save storage is unavailable");
  });

  it("answers emulator save requests with the persisted SRAM", async () => {
    const source = { postMessage: vi.fn() };
    const listeners: Array<(event: MessageEvent<unknown>) => void> = [];
    const host = {
      origin: "https://app.test",
      location: { origin: "https://app.test" },
      removeEventListener: vi.fn(),
      addEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) => {
        listeners.push(listener);
      },
    };
    const frame = {
      ownerDocument: { defaultView: host },
      contentWindow: source,
      isConnected: true,
      hasAttribute: () => false,
    } as unknown as HTMLIFrameElement;
    await writeEmulatorSave(record);
    const unregister = registerEmulatorSaveBridge(frame, record.gameId);

    listeners[0]?.({
      data: {
        gameId: record.gameId,
        kind: "request-load-sram",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);

    await vi.waitFor(() => expect(source.postMessage).toHaveBeenCalled());
    expect(source.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        data: record.sram,
        gameId: record.gameId,
        kind: "load-sram",
        source: "rom-weaver-emulator",
      }),
      host.location.origin,
    );

    const preview = new Uint8Array([4, 5]);
    setEmulatorSavePreview(record.gameId, preview);
    preview[0] = 99;
    source.postMessage.mockClear();
    listeners[0]?.({
      data: { gameId: record.gameId, kind: "request-load-sram", source: "rom-weaver-emulator" },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    await vi.waitFor(() =>
      expect(source.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ data: new Uint8Array([4, 5]), kind: "load-sram" }),
        host.location.origin,
      ),
    );
    listeners[0]?.({
      data: {
        data: new Uint8Array([1, 2]),
        gameId: record.gameId,
        kind: "save-sram",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    expect((await listEmulatorSaves())[0]?.sram).toEqual(record.sram);
    clearEmulatorSavePreview(record.gameId);

    source.postMessage.mockClear();
    listeners[0]?.({
      data: {
        data: new Uint8Array([9, 8]),
        gameId: record.gameId,
        gameName: "Game",
        kind: "save-state",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    await vi.waitFor(async () => expect((await listEmulatorSaves())[0]?.state).toEqual(new Uint8Array([9, 8])));
    listeners[0]?.({
      data: {
        data: new Uint8Array([6, 7]),
        gameId: record.gameId,
        gameName: "Game",
        kind: "save-sram",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    await vi.waitFor(async () => expect((await listEmulatorSaves())[0]?.sram).toEqual(new Uint8Array([6, 7])));
    source.postMessage.mockClear();
    listeners[0]?.({
      data: {
        gameId: record.gameId,
        kind: "request-load-state",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    await vi.waitFor(() =>
      expect(source.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "load-state" }),
        host.location.origin,
        [expect.any(ArrayBuffer)],
      ),
    );
    listeners[0]?.({ data: { source: "other", kind: "save-state", gameId: record.gameId } });
    listeners[0]?.({ data: { source: "rom-weaver-emulator", kind: "save-state", gameId: record.gameId, data: null } });
    listeners[0]?.({ data: { source: "rom-weaver-emulator", kind: "other", gameId: record.gameId } });

    source.postMessage.mockClear();
    configureEmulatorSaveStorage(false);
    listeners[0]?.({
      data: {
        gameId: record.gameId,
        kind: "request-load-sram",
        source: "rom-weaver-emulator",
      },
      source,
      origin: host.location.origin,
    } as unknown as MessageEvent<unknown>);
    expect(source.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ data: null, kind: "load-sram" }),
      host.location.origin,
    );
    configureEmulatorSaveStorage(true);
    unregister();
  });
});

describe("PS2 memory card", () => {
  const origin = "https://app.test";
  // PCSX2's .ps2 file: 16,384 pages of 512 data bytes and 16 ECC bytes.
  const CARD_BYTES = 16_384 * 528;
  const card = (fill: number) => new Uint8Array(CARD_BYTES).fill(fill);
  const setup = () => {
    const listeners = new Set<(event: MessageEvent<unknown>) => void>();
    const host = {
      origin,
      addEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) =>
        listeners.delete(listener),
    };
    const postMessage = vi.fn();
    const source = { postMessage };
    const frame = {
      contentWindow: source,
      hasAttribute: () => false,
      isConnected: true,
      ownerDocument: { defaultView: host },
    } as unknown as HTMLIFrameElement;
    const send = (message: Record<string, unknown>, overrides: Record<string, unknown> = {}) => {
      const data = { gameId: "ps2-memory-card", gameLabel: "Game.iso", source: "rom-weaver-emulator", ...message };
      for (const listener of listeners)
        listener({ data, origin, source, ...overrides } as unknown as MessageEvent<unknown>);
    };
    const post = (bytes: unknown, overrides: Record<string, unknown> = {}) =>
      send({ data: bytes, kind: "save-sram" }, overrides);
    // The card the player gets when it asks the bridge.
    const bootCard = async () => {
      const replies = postMessage.mock.calls.length;
      send({ kind: "request-load-sram" });
      await vi.waitFor(() => expect(postMessage.mock.calls.length).toBeGreaterThan(replies));
      return postMessage.mock.calls.at(-1)?.[0].data as Uint8Array;
    };
    const firstByte = async () => (await bootCard())[0];
    return { bootCard, firstByte, frame, post, postMessage, send };
  };
  // The fake IndexedDB settles only in microtasks, so one macrotask turn lets every write a post queued finish.
  const drainMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("boots with an erased card, then with each card the player posts, in order, from its own frame only", async () => {
    const { bootCard, firstByte, frame, post, send } = setup();
    registerEmulatorSaveBridge(frame, "ps2-memory-card");
    expect(await bootCard()).toEqual(card(0xff));

    post(card(1));
    post(card(2));
    await vi.waitFor(async () => expect(await firstByte()).toBe(2));
    post(card(3), { source: {} });
    post(card(4), { origin: "https://other.test" });
    post(new Uint8Array(CARD_BYTES - 1).fill(5));
    send({ data: card(6), kind: "something-else" });
    await drainMicrotasks();
    expect(await firstByte()).toBe(2);
    expect((await listEmulatorSaves()).map(({ gameId, label }) => ({ gameId, label }))).toEqual([
      { gameId: "ps2-memory-card", label: "PlayStation 2 memory card" },
    ]);
  });

  it("answers the player's request with the card", async () => {
    const { frame, postMessage, send } = setup();
    registerEmulatorSaveBridge(frame, "ps2-memory-card");
    send({ kind: "request-load-sram" });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
    expect(postMessage.mock.calls[0]?.[0]).toMatchObject({ gameId: "ps2-memory-card", kind: "load-sram" });
    expect(postMessage.mock.calls[0]?.[0].data).toEqual(card(0xff));
  });

  it("plays a dropped card as a preview while one is stored, and stores none of the preview's saves", async () => {
    const { firstByte, frame, post } = setup();
    registerEmulatorSaveBridge(frame, "ps2-memory-card");
    expect(await loadDroppedSram("ps2-memory-card", card(1), "Game.iso")).toBe("stored");
    expect(await loadDroppedSram("ps2-memory-card", card(2), "Game.iso")).toBe("preview");
    try {
      expect(await firstByte()).toBe(2);
      post(card(3));
      await drainMicrotasks();
    } finally {
      clearEmulatorSavePreview("ps2-memory-card");
    }
    expect(await firstByte()).toBe(1);
    await expect(loadDroppedSram("ps2-memory-card", new Uint8Array(8), "Game.iso")).rejects.toThrow(
      "A PS2 memory card has 8650752 bytes; this file has 8.",
    );
  });

  it("neither reads nor stores the card while save storage is off", async () => {
    expect(await importPs2MemoryCard(new Blob([card(1)]))).toMatchObject({ gameId: "ps2-memory-card" });
    const { firstByte, frame, post } = setup();
    registerEmulatorSaveBridge(frame, "ps2-memory-card");
    configureEmulatorSaveStorage(false);
    try {
      expect(await firstByte()).toBe(0xff);
      post(card(2));
      await drainMicrotasks();
    } finally {
      configureEmulatorSaveStorage(true);
    }
    expect(await firstByte()).toBe(1);
  });

  it("keeps a stored card of the wrong size aside, and stores the game's saves on a new card", async () => {
    await writeEmulatorSave({
      ...record,
      gameId: "ps2-memory-card",
      gameName: "ps2-memory-card",
      sram: card(1).slice(1),
    });
    const { firstByte, frame, post } = setup();
    const onCardSetAside = vi.fn();
    registerEmulatorSaveBridge(frame, "ps2-memory-card", { onCardSetAside });
    expect(await firstByte()).toBe(0xff);
    expect(onCardSetAside).toHaveBeenCalledOnce();
    post(card(2));
    await drainMicrotasks();
    const saves = await listEmulatorSaves();
    const sizeAndFill = (gameId: string) => {
      const sram = saves.find((save) => save.gameId === gameId)?.sram;
      return [sram?.byteLength, sram?.[0]];
    };
    expect(sizeAndFill("ps2-memory-card-conflict")).toEqual([CARD_BYTES - 1, 1]);
    expect(sizeAndFill("ps2-memory-card")).toEqual([CARD_BYTES, 2]);
    await expect(importPs2MemoryCard(new Blob([new Uint8Array(3)]))).rejects.toThrow("this file has 3.");
  });

  it("refuses a backup whose card has the wrong size", async () => {
    const { blob: backup } = createEmulatorSaveExport({
      ...record,
      gameId: "ps2-memory-card",
      gameName: "ps2-memory-card",
      sram: new Uint8Array(3),
    });
    await expect(importEmulatorSave(backup)).rejects.toThrow("this file has 3.");
  });
});

describe("saves that the formats of a disc share", () => {
  const shared = "a".repeat(40);
  const own = "b".repeat(40);
  const otherOwn = "c".repeat(40);
  const saveOf = (gameId: string, bytes: number[]) => ({
    ...record,
    gameId,
    gameName: gameId,
    sram: new Uint8Array(bytes),
  });
  const seed = (...saves: EmulatorSaveRecord[]) => {
    const database = new FakeDatabase();
    for (const save of saves) database.seed(save.gameId, save);
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));
    return database;
  };

  it("lists the SHA-1 of every save, an old CHD one included, and leaves the PS2 card out", async () => {
    seed(saveOf(own, [1]), saveOf(`${own}.chd`, [2]), saveOf(`${otherOwn}.chd`, [3]), saveOf("ps2-memory-card", [4]));
    expect(await listEmulatorSaveSha1s()).toEqual([own, otherOwn]);
  });

  it("moves a disc's only save to the shared ID with its data, name and time", async () => {
    const database = seed(saveOf(own, [1, 2]));
    await expect(adoptEmulatorSave(shared, [own])).resolves.toBe(shared);
    expect(database.stored(shared)).toEqual({ ...saveOf(shared, [1, 2]) });
    expect(database.stored(own)).toBeUndefined();
  });

  it("gives two loads of one disc at once the ID that the save moved to", async () => {
    const database = new SerialFakeDatabase();
    database.seed(own, saveOf(own, [1, 2]));
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database, { upgrade: false }));
    await expect(Promise.all([adoptEmulatorSave(shared, [own]), adoptEmulatorSave(shared, [own])])).resolves.toEqual([
      shared,
      shared,
    ]);
    expect(database.stored(shared)).toEqual(saveOf(shared, [1, 2]));
    expect(database.stored(own)).toBeUndefined();
  });

  it("moves an old CHD record too", async () => {
    const database = seed(saveOf(`${own}.chd`, [1, 2]));
    await expect(adoptEmulatorSave(shared, [own])).resolves.toBe(shared);
    expect(database.stored(shared)).toEqual({ ...saveOf(shared, [1, 2]) });
    expect(await listEmulatorSaveSha1s()).toEqual([shared]);
  });

  it("keeps both saves when another format already has one under the shared ID", async () => {
    const database = seed(saveOf(shared, [1]), saveOf(own, [2]));
    await expect(adoptEmulatorSave(shared, [own])).resolves.toBe(own);
    expect(database.stored(shared)).toEqual(saveOf(shared, [1]));
    expect(database.stored(own)).toEqual(saveOf(own, [2]));
  });

  it("moves neither of two saves that one file had", async () => {
    const database = seed(saveOf(own, [1]), saveOf(otherOwn, [2]));
    await expect(adoptEmulatorSave(shared, [own, otherOwn])).resolves.toBe(own);
    expect(database.stored(shared)).toBeUndefined();
    expect(database.stored(otherOwn)).toEqual(saveOf(otherOwn, [2]));
  });

  it("uses the shared ID when the file had no save", async () => {
    seed(saveOf(shared, [1]));
    await expect(adoptEmulatorSave(shared, [])).resolves.toBe(shared);
  });
});

describe("copies between versions of a game", () => {
  const original = "a".repeat(40);
  const hack = "b".repeat(40);
  const otherGame = "c".repeat(40);
  const saveOf = (gameId: string, fields: Partial<EmulatorSaveRecord> = {}): EmulatorSaveRecord => ({
    gameId,
    gameName: gameId,
    label: `${gameId[0]}.gba`,
    sram: new Uint8Array([1, 2, 3]),
    updatedAt: 5,
    ...fields,
  });
  const seed = (...saves: EmulatorSaveRecord[]) => {
    const database = new FakeDatabase();
    for (const save of saves) database.seed(save.gameId, save);
    vi.stubGlobal("indexedDB", createFakeIndexedDb(database));
    return database;
  };
  const search = { gameId: hack, gameKey: "gba:AXV" };

  beforeEach(() => configureEmulatorSaveStorage(true));

  it("adds the game's key to a save that the ROM already has, and to each save it stores later", async () => {
    const database = seed(saveOf(original));
    await rememberEmulatorGameKey(original, "gba:AXV");
    expect(database.stored(original)).toEqual(saveOf(original, { gameKey: "gba:AXV" }));

    await rememberEmulatorGameKey(otherGame, "gba:BPE");
    expect(database.stored(otherGame)).toBeUndefined();
    await loadDroppedSram(otherGame, new Uint8Array([9]), "c.gba");
    expect(database.stored(otherGame)).toMatchObject({ gameKey: "gba:BPE", sram: new Uint8Array([9]) });
  });

  it("finds the saves of the same game only, newest first", async () => {
    const revision = "d".repeat(40);
    seed(
      saveOf(original, { gameKey: "gba:AXV" }),
      saveOf(revision, { gameKey: "gba:AXV", updatedAt: 9 }),
      saveOf(otherGame, { gameKey: "gba:BPE" }),
      saveOf("e".repeat(40)),
    );
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([
      { gameId: revision, label: "d.gba", updatedAt: 9 },
      { gameId: original, label: "a.gba", updatedAt: 5 },
    ]);
    await expect(findSavesOfOtherVersions({ gameId: hack })).resolves.toEqual([]);
  });

  it("finds the save of the ROM that a hack was made from without a key", async () => {
    seed(saveOf(original), saveOf(otherGame));
    const found = await findSavesOfOtherVersions({ gameId: hack, sourceId: original });
    expect(found.map(({ gameId }) => gameId)).toEqual([original]);
  });

  it("finds nothing when the game has a save of its own, unless that save is empty", async () => {
    const other = saveOf(original, { gameKey: "gba:AXV" });
    seed(other, saveOf(hack));
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([]);
    for (const sram of [new Uint8Array(64), new Uint8Array(64).fill(0xff), psxCard(0xa0)]) {
      seed(other, saveOf(hack, { sram }));
      await expect(findSavesOfOtherVersions(search)).resolves.toHaveLength(1);
    }
    seed(other, saveOf(hack, { sram: psxCard(0x51) }));
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([]);
  });

  it("does not offer an empty save, a save state alone, or anything while save storage is off", async () => {
    seed(saveOf(original, { gameKey: "gba:AXV", sram: psxCard(0xa0) }));
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([]);
    seed(saveOf(original, { gameKey: "gba:AXV", sram: undefined, state: new Uint8Array([1]) }));
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([]);
    seed(saveOf(original, { gameKey: "gba:AXV" }));
    configureEmulatorSaveStorage(false);
    await expect(findSavesOfOtherVersions(search)).resolves.toEqual([]);
  });

  it("copies the in-game save and leaves the source and its save state alone", async () => {
    const source = saveOf(original, { gameKey: "gba:AXV", state: new Uint8Array([7]) });
    const database = seed(source);
    await rememberEmulatorGameKey(hack, "gba:AXV");
    await expect(copyEmulatorSaveSram({ from: original, label: "b.gba", to: hack })).resolves.toMatchObject({
      gameId: hack,
    });
    expect(database.stored(original)).toEqual(source);
    const recent = [{ copied: true, key: expect.any(String), savedAt: expect.any(Number) }];
    expect(database.stored(hack)).toEqual(
      saveOf(hack, { gameKey: "gba:AXV", label: "b.gba", recent, updatedAt: expect.any(Number) }),
    );
  });

  it("replaces a save of the game, listing it, and keeps its save state", async () => {
    const own = saveOf(hack, { sram: new Uint8Array([8, 9]), state: new Uint8Array([6]) });
    const database = seed(saveOf(original), own);
    const copy = { from: original, label: "b.gba", to: hack };
    await expect(copyEmulatorSaveSram(copy)).resolves.toMatchObject({ previous: own });
    expect(database.stored(hack)).toMatchObject({ sram: new Uint8Array([1, 2, 3]), state: new Uint8Array([6]) });
    expect(database.stored(hack)?.recent).toHaveLength(2);
  });

  const copyOver = async () => {
    return copyEmulatorSaveSram({ from: original, label: "b.gba", to: hack });
  };

  it("keeps the save-state slots that the game filled after a copy when it undoes the copy", async () => {
    const slots = [{ key: "slot-2", savedAt: 6, size: 1, slot: 2 }];
    for (const before of [[saveOf(hack, { sram: new Uint8Array([8, 9]) })], []]) {
      const database = seed(saveOf(original), ...before);
      const copied = await copyOver();
      database.seed(hack, { ...(database.stored(hack) as EmulatorSaveRecord), slots });
      await undoEmulatorSaveCopy(copied);
      expect(database.stored(hack)).toMatchObject({ gameId: hack, slots });
    }
  });

  it("undoes a copy, with the save state that the game made since", async () => {
    const state = new Uint8Array([6]);
    const own = saveOf(hack, { sram: new Uint8Array([8, 9]) });
    for (const { before, expected, made } of [
      { before: [own], expected: own, made: undefined },
      { before: [own], expected: { ...own, state }, made: state },
      // The copy stays in the list of recent saves, so the record stays for it.
      { before: [], expected: { gameId: hack }, made: undefined },
      { before: [], expected: { gameId: hack, state }, made: state },
    ]) {
      const database = seed(saveOf(original), ...before);
      const copied = await copyOver();
      if (made) await writeEmulatorSave({ ...(database.stored(hack) as EmulatorSaveRecord), state: made });
      await undoEmulatorSaveCopy(copied);
      if (expected) expect(database.stored(hack)).toMatchObject(expected);
      else expect(database.stored(hack)).toBeUndefined();
      if (!before.length) expect(database.stored(hack)).not.toHaveProperty("sram");
      expect(database.stored(original)).toEqual(saveOf(original));
      expect(database.stored(`${hack}-conflict`)).toBeUndefined();
    }
  });

  it("undoes only the in-game save, so slots stored since or without one stay", async () => {
    const slot = (number: number) => ({ slot: number, size: 1, savedAt: number, key: `k${number}` });
    const database = seed(saveOf(original), {
      gameId: hack,
      gameName: hack,
      label: "b.gba",
      slots: [slot(2)],
      updatedAt: 5,
    });
    const copied = await copyOver();
    database.seed(hack, { ...(database.stored(hack) as EmulatorSaveRecord), slots: [slot(2), slot(3)] });
    await undoEmulatorSaveCopy(copied);
    expect(database.stored(hack)).toMatchObject({ slots: [slot(2), slot(3)] });
    expect(database.stored(hack)).not.toHaveProperty("sram");
  });

  it("keeps the progress made since a copy when the copy is undone", async () => {
    const own = saveOf(hack, { sram: new Uint8Array([8, 9]) });
    const database = seed(saveOf(original), own);
    const copied = await copyOver();
    const progress = new Uint8Array([1, 2, 4]);
    await writeEmulatorSave({ ...(database.stored(hack) as EmulatorSaveRecord), sram: progress });
    await undoEmulatorSaveCopy(copied);
    expect(database.stored(hack)).toMatchObject(own);
    expect((await listEmulatorRecentSaves(hack)).map(({ data }) => [...data])).toContainEqual([...progress]);
    expect(database.stored(`${hack}-conflict`)).toBeUndefined();
  });

  it("fails when the source was deleted meanwhile", async () => {
    const database = seed(saveOf(hack));
    await expect(copyEmulatorSaveSram({ from: original, label: "b.gba", to: hack })).rejects.toThrow(
      "no longer exists",
    );
    expect(database.stored(hack)).toEqual(saveOf(hack));
  });
});

describe("emulator save bridge session isolation", () => {
  const gameId = "a".repeat(40);
  const otherGameId = "b".repeat(40);
  const origin = "https://app.test";
  const setup = (opaque = false) => {
    const listeners = new Set<(event: MessageEvent<unknown>) => void>();
    const host = {
      origin,
      location: { origin },
      addEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MessageEvent<unknown>) => void) =>
        listeners.delete(listener),
    };
    const source = { postMessage: vi.fn() };
    const frame = {
      ownerDocument: { defaultView: host },
      contentWindow: source,
      isConnected: true,
      hasAttribute: () => opaque,
      sandbox: { contains: () => false },
    };
    const register = (id = gameId) => registerEmulatorSaveBridge(frame as unknown as HTMLIFrameElement, id);
    const send = (overrides: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => {
      const event = {
        source,
        origin: opaque ? "null" : origin,
        data: { source: "rom-weaver-emulator", gameId, kind: "request-load-sram", ...data },
        ...overrides,
      } as unknown as MessageEvent<unknown>;
      for (const listener of listeners) listener(event);
    };
    return { frame, source, listeners, register, send };
  };

  it("rejects foreign sources, origins, mismatched games, and disconnected frames before storage access", () => {
    const session = setup();
    const unregister = session.register();
    setEmulatorSavePreview(gameId, new Uint8Array([17, 42, 99]));
    const open = vi.spyOn(indexedDB, "open");
    const foreign = { postMessage: vi.fn() };
    for (const kind of ["request-load-sram", "request-load-state", "save-sram", "save-state"]) {
      const data = { kind, data: new Uint8Array([9]) };
      session.send({ source: foreign }, data);
      session.send({ source: null }, data);
      session.send({ origin: "https://untrusted.invalid" }, data);
      session.send({ origin: "null" }, data);
      session.send({}, { ...data, gameId: otherGameId });
    }
    expect(open).not.toHaveBeenCalled();
    expect(foreign.postMessage).not.toHaveBeenCalled();
    expect(session.source.postMessage).not.toHaveBeenCalled();
    session.frame.isConnected = false;
    session.send();
    expect(session.source.postMessage).not.toHaveBeenCalled();
    session.frame.isConnected = true;
    session.send();
    expect(session.source.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ data: new Uint8Array([17, 42, 99]) }),
      origin,
    );
    unregister();
    clearEmulatorSavePreview(gameId);
  });

  it("revokes disposed sessions even if an already queued listener runs after remount", () => {
    const old = setup();
    const unregister = old.register();
    const queued = [...old.listeners][0];
    setEmulatorSavePreview(gameId, new Uint8Array([1]));
    unregister();
    const current = setup();
    const disposeCurrent = current.register();
    queued?.({
      source: old.source,
      origin,
      data: { source: "rom-weaver-emulator", gameId, kind: "request-load-sram" },
    } as unknown as MessageEvent<unknown>);
    current.send({ source: old.source });
    expect(old.source.postMessage).not.toHaveBeenCalled();
    expect(current.source.postMessage).not.toHaveBeenCalled();
    current.send();
    expect(current.source.postMessage).toHaveBeenCalledOnce();
    disposeCurrent();
    clearEmulatorSavePreview(gameId);
  });

  it("does not deliver an in-flight stored save read to a disposed session", async () => {
    await writeEmulatorSave({ gameId, gameName: gameId, label: "Synthetic", updatedAt: 1, sram: new Uint8Array([3]) });
    const session = setup();
    const unregister = session.register();
    const read = vi.spyOn(indexedDB, "open");
    session.send();
    expect(read).toHaveBeenCalled();
    unregister();
    // Drain the same asynchronous database work before checking the old reply.
    await listEmulatorSaves();
    expect(session.source.postMessage).not.toHaveBeenCalled();
  });

  it("supports exact opaque-origin iframe sources without accepting other null-origin windows", () => {
    const session = setup(true);
    const unregister = session.register();
    setEmulatorSavePreview(gameId, new Uint8Array([2]));
    session.send({ source: { postMessage: vi.fn() } });
    session.send({ origin });
    expect(session.source.postMessage).not.toHaveBeenCalled();
    session.send();
    expect(session.source.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ data: new Uint8Array([2]) }),
      "*",
    );
    unregister();
    clearEmulatorSavePreview(gameId);
  });

  it("keeps simultaneous session registrations and cleanup independent", () => {
    const one = setup();
    const two = setup();
    const disposeOne = one.register();
    const disposeTwo = two.register(otherGameId);
    setEmulatorSavePreview(gameId, new Uint8Array([1]));
    setEmulatorSavePreview(otherGameId, new Uint8Array([2]));
    one.send({}, { gameId: otherGameId });
    two.send();
    expect(one.source.postMessage).not.toHaveBeenCalled();
    expect(two.source.postMessage).not.toHaveBeenCalled();
    disposeOne();
    two.send({}, { gameId: otherGameId });
    expect(two.source.postMessage).toHaveBeenCalledWith(expect.objectContaining({ data: new Uint8Array([2]) }), origin);
    disposeTwo();
    clearEmulatorSavePreview(gameId);
    clearEmulatorSavePreview(otherGameId);
  });
});
