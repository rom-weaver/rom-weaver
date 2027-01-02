// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../src/lib/remote/remote-server.ts";
import {
  isSaveSyncEnabled,
  readSaveSyncNotice,
  readSaveSyncQuestion,
  setSaveSyncEnabled,
  type SaveSyncChoice,
  subscribeSaveSyncQuestion,
} from "../../src/lib/remote/save-sync-state.ts";
import {
  configureEmulatorSaveStorage,
  copyEmulatorSaveSram,
  deleteEmulatorStateSlot,
  readEmulatorSave,
  saveEmulatorStopState,
  readEmulatorStateSlot,
  saveEmulatorSram,
  saveEmulatorStateSlot,
  undoEmulatorSaveCopy,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  readEmulatorSettings,
  resetEmulatorSettingsCacheForTests,
  setEmulatorAudio,
} from "../../src/storage/browser/emulator-settings.ts";
import {
  flushRemoteSaveSync,
  stopRemoteSaveSync,
  syncAllRemoteSaves,
  syncRemoteSavesOnLaunch,
} from "../../src/storage/browser/remote-save-sync.ts";
import { createStoredZip } from "../../src/storage/shared/stored-zip.ts";
import { createFakeIndexedDb, gameCubeCard } from "./local-folder-fixture.ts";

const inPlayer = vi.hoisted(() => new Set<string>());
import { PACK_FROM_BYTES } from "../../src/storage/browser/emulator-packed-states.ts";
import { FakeZstdWorker, largeState, resetCodec } from "./zstd-worker-fixture.ts";

vi.mock("../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/storage/browser/emulator-saves.ts")>()),
  isEmulatorSaveInPlayer: (saveId: string) => inPlayer.has(saveId),
}));

const ROOT = "https://host.example/dav/";
const MODIFIED = "Wed, 30 Dec 2026 04:00:00 GMT";
const bytes = (value: string) => new TextEncoder().encode(value);
const text = (value: Uint8Array | undefined) => (value ? new TextDecoder().decode(value) : undefined);

/** A WebDAV server in memory, keyed by the path below the server address. */
const files = new Map<string, Uint8Array>();
const writes: string[] = [];
const reads: string[] = [];

const childrenOf = (folder: string) => {
  const names = new Set<string>();
  for (const path of files.keys()) {
    if (!path.startsWith(folder)) continue;
    const [name, ...rest] = path.slice(folder.length).split("/");
    names.add(rest.length ? `${name}/` : (name as string));
  }
  return [...names];
};

const serve = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const path = decodeURIComponent(new URL(String(input)).pathname.replace("/dav/", ""));
  const method = init?.method ?? "GET";
  if (method === "MKCOL") return new Response(null, { status: 201 });
  if (method === "PUT") {
    const body = init?.body as Blob;
    files.set(path, new Uint8Array(await body.arrayBuffer()));
    writes.push(path);
    return new Response(null, { status: 201 });
  }
  if (method === "PROPFIND") {
    const children = childrenOf(path);
    if (path && !children.length) return new Response(null, { status: 404 });
    const responses = children.map((name) => {
      // Like the container's storage: a date and a size, and no ETag.
      const details = name.endsWith("/")
        ? "<d:resourcetype><d:collection/></d:resourcetype>"
        : `<d:getcontentlength>${files.get(path + name)?.byteLength}</d:getcontentlength><d:getlastmodified>${MODIFIED}</d:getlastmodified>`;
      return `<d:response><d:href>/dav/${path}${name}</d:href><d:propstat><d:prop>${details}</d:prop></d:propstat></d:response>`;
    });
    return new Response(`<d:multistatus xmlns:d="DAV:">${responses.join("")}</d:multistatus>`, { status: 207 });
  }
  reads.push(path);
  const file = files.get(path);
  return file ? new Response(new Uint8Array(file)) : new Response(null, { status: 404 });
};

let saveCounter = 0;
const newSaveId = () => {
  saveCounter += 1;
  return saveCounter.toString(16).padStart(40, "0");
};

const remote = (saveId: string, name: string) => `rom-weaver-sync/${saveId}/${name}`;
const storeSram = (saveId: string, value: string) =>
  saveEmulatorSram({ data: bytes(value), gameId: saveId, gameName: saveId, label: "Game" });
const localSram = async (saveId: string) => text((await readEmulatorSave(saveId))?.sram);
const launch = (saveId: string) => syncRemoteSavesOnLaunch({ core: "gb", name: "Game.gb", saveId });
const conflictCopies = () => [...files.keys()].filter((path) => path.includes(".conflict-"));

/** Answers each question as it is asked. */
const answerWith = (choice: SaveSyncChoice) =>
  subscribeSaveSyncQuestion(() => queueMicrotask(() => readSaveSyncQuestion()?.answer(choice)));

/** Both copies in step, then changed on both sides. */
const diverge = async () => {
  const saveId = newSaveId();
  await storeSram(saveId, "first");
  await launch(saveId);
  stopRemoteSaveSync();
  await storeSram(saveId, "device");
  files.set(remote(saveId, "save.srm"), bytes("server"));
  writes.length = 0;
  return saveId;
};

beforeEach(() => {
  vi.stubGlobal("indexedDB", createFakeIndexedDb().factory);
  vi.stubGlobal("fetch", vi.fn(serve));
  document.documentElement.dataset.alphaToolsEnabled = "true";
  configureEmulatorSaveStorage(true);
  saveRemoteServer({ kind: "webdav", rootUrl: ROOT, username: "me" }, "secret");
  setSaveSyncEnabled(true);
});

afterEach(async () => {
  stopRemoteSaveSync();
  await flushRemoteSaveSync();
  files.clear();
  inPlayer.clear();
  writes.length = 0;
  reads.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  resetEmulatorSettingsCacheForTests();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.alphaToolsEnabled;
});

describe("syncing with a WebDAV server", () => {
  it("is off for another account or without alpha tools", () => {
    expect(isSaveSyncEnabled()).toBe(true);
    saveRemoteServer({ kind: "webdav", rootUrl: ROOT, username: "you" }, "secret");
    expect(isSaveSyncEnabled()).toBe(false);
    saveRemoteServer({ kind: "webdav", rootUrl: ROOT, username: "me" }, "secret");
    delete document.documentElement.dataset.alphaToolsEnabled;
    expect(isSaveSyncEnabled()).toBe(false);
  });

  it("sends this device's saves to an empty server", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "sram");
    await saveEmulatorStateSlot({ data: bytes("state"), gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await launch(saveId);
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("sram");
    expect(text(files.get(remote(saveId, "save.slot2.state")))).toBe("state");
  });

  it("brings the server's saves to a new device without sending them back", async () => {
    const saveId = newSaveId();
    files.set(remote(saveId, "save.srm"), bytes("sram"));
    files.set(remote(saveId, "save.slot3.state"), bytes("state"));
    await launch(saveId);
    await flushRemoteSaveSync();
    expect(await localSram(saveId)).toBe("sram");
    expect(text(await readEmulatorStateSlot(saveId, 3))).toBe("state");
    expect(writes).toEqual([]);
  });

  it("takes the server's newer copy when nothing changed here", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "first");
    await launch(saveId);
    files.set(remote(saveId, "save.srm"), bytes("second"));
    await launch(saveId);
    expect(await localSram(saveId)).toBe("second");
  });

  it("sends a packed state as the core gave it", async () => {
    const saveId = newSaveId();
    resetCodec();
    vi.stubGlobal("Worker", FakeZstdWorker);
    await launch(saveId);
    await saveEmulatorStateSlot({ data: largeState(3), gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await vi.waitFor(() => expect(files.get(remote(saveId, "save.slot2.state"))?.length).toBe(PACK_FROM_BYTES));
    expect(files.get(remote(saveId, "save.slot2.state"))?.[0]).toBe(3);
  });

  it("takes a state file larger than an in-game save from the server", async () => {
    const saveId = newSaveId();
    files.set(remote(saveId, "save.slot2.state"), new Uint8Array(129 * 1024 * 1024));
    await launch(saveId);
    expect((await readEmulatorStateSlot(saveId, 2))?.length).toBe(129 * 1024 * 1024);
  });

  it("does not download an unchanged save state again, but reads the small in-game save", async () => {
    const saveId = newSaveId();
    files.set(remote(saveId, "save.srm"), bytes("sram"));
    files.set(remote(saveId, "save.slot2.state"), bytes("state"));
    await launch(saveId);
    reads.length = 0;
    await launch(saveId);
    expect(reads).toEqual([remote(saveId, "save.srm")]);
  });

  it("sends an in-game save as it is stored", async () => {
    const saveId = newSaveId();
    await launch(saveId);
    await storeSram(saveId, "played");
    await flushRemoteSaveSync();
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("played");
  });

  it("marks the place kept by Stop as older once a newer save arrives", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "first");
    await launch(saveId);
    await saveEmulatorStopState({ data: bytes("first"), gameId: saveId, gameName: saveId, label: "Game" });
    await launch(saveId);
    expect((await readEmulatorSave(saveId))?.stop?.outdated).toBeUndefined();
    files.set(remote(saveId, "save.srm"), bytes("second"));
    await launch(saveId);
    expect((await readEmulatorSave(saveId))?.stop?.outdated).toBe(true);
  });

  it("does not overwrite a server copy that changed during play", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "first");
    await launch(saveId);
    files.set(remote(saveId, "save.srm"), bytes("other device"));
    await storeSram(saveId, "played");
    await flushRemoteSaveSync();
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("other device");
    expect(readSaveSyncNotice()).toMatchObject({ kind: "conflict", saveId });
  });

  it("changes nothing when the choice is left for later", async () => {
    const saveId = await diverge();
    const stop = answerWith("later");
    await launch(saveId);
    stop();
    expect(writes).toEqual([]);
    expect(await localSram(saveId)).toBe("device");
  });

  it("keeps this device's copy and sets the server's aside", async () => {
    const saveId = await diverge();
    const stop = answerWith("device");
    await launch(saveId);
    stop();
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("device");
    expect(conflictCopies().map((path) => text(files.get(path)))).toEqual(["server"]);
  });

  it("takes the server's copy and sets this device's aside", async () => {
    const saveId = await diverge();
    const stop = answerWith("server");
    await launch(saveId);
    stop();
    expect(await localSram(saveId)).toBe("server");
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("server");
    expect(conflictCopies().map((path) => text(files.get(path)))).toEqual(["device"]);
  });

  it("does not bring back a state deleted here, and keeps the server's", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "sram");
    await saveEmulatorStateSlot({ data: bytes("state"), gameId: saveId, gameName: saveId, label: "Game", slot: 2 });
    await launch(saveId);
    await deleteEmulatorStateSlot(saveId, 2);
    await launch(saveId);
    expect(await readEmulatorStateSlot(saveId, 2)).toBeUndefined();
    expect(files.has(remote(saveId, "save.slot2.state"))).toBe(true);
  });

  it("shares emulator settings, and takes the server's on a new device", async () => {
    setEmulatorAudio({ volume: 0.3 });
    await syncAllRemoteSaves();
    expect(files.has("rom-weaver-sync/emulator-settings.json")).toBe(true);
    localStorage.removeItem("rom-weaver-emulator-settings");
    resetEmulatorSettingsCacheForTests();
    setSaveSyncEnabled(false);
    setSaveSyncEnabled(true);
    await syncAllRemoteSaves();
    expect(readEmulatorSettings().global.volume).toBe(0.3);
  });

  it("leaves a settings file it cannot read", async () => {
    files.set("rom-weaver-sync/emulator-settings.json", bytes("mine"));
    setEmulatorAudio({ volume: 0.3 });
    await syncAllRemoteSaves();
    expect(writes).toEqual([]);
    expect(readSaveSyncNotice()).toMatchObject({ kind: "error", messageId: "ui.saveSync.unreadable" });
  });

  it("keeps an undone copy from coming back", async () => {
    const [from, to] = [newSaveId(), newSaveId()];
    await storeSram(from, "other");
    await launch(to);
    const copy = await copyEmulatorSaveSram({ from, label: "Game", to });
    await flushRemoteSaveSync();
    await undoEmulatorSaveCopy(copy);
    await flushRemoteSaveSync();
    await launch(to);
    expect(await localSram(to)).toBeUndefined();
  });

  it("takes a PlayStation card that was erased on another device", async () => {
    const saveId = newSaveId();
    const card = (firstBlock: number) => {
      const value = new Uint8Array(128 * 1024);
      value.set([0x4d, 0x43]);
      value[128] = firstBlock;
      return value;
    };
    await saveEmulatorSram({ data: card(0x51), gameId: saveId, gameName: saveId, label: "Game" });
    await syncRemoteSavesOnLaunch({ core: "psx", name: "Game.cue", saveId });
    files.set(remote(saveId, "save.srm"), card(0xa1));
    writes.length = 0;
    await syncRemoteSavesOnLaunch({ core: "psx", name: "Game.cue", saveId });
    expect(writes).toEqual([]);
    expect((await readEmulatorSave(saveId))?.sram?.[128]).toBe(0xa1);
  });

  it("syncs the other files when one fails", async () => {
    const [broken, fine] = [newSaveId(), newSaveId()];
    await storeSram(broken, "one");
    await storeSram(fine, "two");
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PUT" && String(input).includes(broken)
        ? Promise.resolve(new Response(null, { status: 500 }))
        : serve(input, init),
    );
    await syncAllRemoteSaves();
    expect(text(files.get(remote(fine, "save.srm")))).toBe("two");
    expect(readSaveSyncNotice()?.kind).toBe("error");
  });

  it("leaves the save of the game in the player alone", async () => {
    const saveId = await diverge();
    files.set(remote(saveId, "save.srm"), bytes("first"));
    await syncAllRemoteSaves();
    files.set(remote(saveId, "save.srm"), bytes("newer"));
    inPlayer.add(saveId);
    await syncAllRemoteSaves();
    expect(await localSram(saveId)).toBe("device");
    inPlayer.delete(saveId);
    await syncAllRemoteSaves();
    expect(await localSram(saveId)).toBe("newer");
  });

  it("starts a game after 20 seconds while another sync still waits for the server", async () => {
    const saveId = newSaveId();
    await storeSram(saveId, "device");
    let release: () => void = () => undefined;
    const stalled = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      await stalled;
      return serve(input, init);
    });
    const deadline = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) => (ms === 20_000 ? deadline.signal : new AbortController().signal));
    const first = syncAllRemoteSaves();
    const second = launch(saveId);
    await new Promise((resolve) => setTimeout(resolve, 0));
    deadline.abort();
    await second;
    release();
    await first;
    timeout.mockRestore();
  });

  it("keeps the running game's save when the server's copy is chosen", async () => {
    const saveId = await diverge();
    const stop = answerWith("server");
    inPlayer.add(saveId);
    await syncAllRemoteSaves();
    stop();
    expect(await localSram(saveId)).toBe("device");
    expect(text(files.get(remote(saveId, "save.srm")))).toBe("server");
  });

  it("does not send a PlayStation 2 card of the wrong size", async () => {
    const card = new Uint8Array(1024);
    card.set(bytes("Sony PS2 Memory Card Format "));
    await saveEmulatorSram({ data: card, gameId: "ps2-memory-card", gameName: "ps2-memory-card", label: "Game" });
    await syncAllRemoteSaves();
    expect(writes).not.toContain(remote("ps2-memory-card", "ps2-memory-card.ps2"));
    expect((await readEmulatorSave("ps2-memory-card"))?.sram?.byteLength).toBe(1024);
  });
});

describe("GameCube and PSP saves", () => {
  const STICK = "psp-memory-stick";
  const STICK_PATH = remote(STICK, "psp-memory-stick.zip");
  const stick = (value: string) => createStoredZip([{ bytes: bytes(value), path: "GAME/DATA.BIN" }]);
  const storeStick = (value: string) =>
    saveEmulatorSram({ data: stick(value), gameId: STICK, gameName: STICK, label: "Stick" });
  const launchCore = (core: string, saveId: string) => syncRemoteSavesOnLaunch({ core, name: "Game.iso", saveId });

  it("sends a GameCube card at launch and with Sync now, but no Wii save memory", async () => {
    const card = gameCubeCard({ save: "RWSE00", writes: 1 });
    const saveId = newSaveId();
    await saveEmulatorSram({ data: card, gameId: saveId, gameName: saveId, label: "Game" });
    await launchCore("wii", saveId);
    expect(files.has(remote(saveId, "save.srm"))).toBe(false);
    await launchCore("dolphin", saveId);
    expect(files.get(remote(saveId, "save.srm"))).toEqual(card);
    files.delete(remote(saveId, "save.srm"));
    await syncAllRemoteSaves();
    expect(files.get(remote(saveId, "save.srm"))).toEqual(card);
  });

  it("asks before it replaces a card that only the player's storage has, at launch", async () => {
    vi.stubGlobal("IDBKeyRange", { bound: () => undefined });
    const saveId = newSaveId();
    const card = gameCubeCard({ save: "RWSE00", writes: 1 });
    const playerFs = createFakeIndexedDb();
    playerFs.seed("/data/saves", "FILE_DATA", {
      key: `/data/saves/dolphin-emu/${saveId}.srm`,
      value: { contents: card },
    });
    vi.stubGlobal("indexedDB", playerFs.factory);
    files.set(remote(saveId, "save.srm"), gameCubeCard({ save: "RWSE01", writes: 2 }));
    answerWith("later");
    await launchCore("dolphin", saveId);
    expect((await readEmulatorSave(saveId))?.sram).toEqual(card);
  });

  it("leaves the card of a mounted game to its player with Sync now", async () => {
    vi.stubGlobal("IDBKeyRange", { bound: () => undefined });
    const saveId = newSaveId();
    const playerFs = createFakeIndexedDb();
    playerFs.seed("/data/saves", "FILE_DATA", {
      key: `/data/saves/dolphin-emu/${saveId}.srm`,
      value: { contents: gameCubeCard({ save: "RWSE00", writes: 1 }) },
    });
    vi.stubGlobal("indexedDB", playerFs.factory);
    inPlayer.add(saveId);
    await syncAllRemoteSaves();
    inPlayer.delete(saveId);
    expect(await readEmulatorSave(saveId)).toBeUndefined();
  });

  it("sends a card that only the player's storage has with Sync now", async () => {
    vi.stubGlobal("IDBKeyRange", { bound: () => undefined });
    const saveId = newSaveId();
    const card = gameCubeCard({ save: "RWSE00", writes: 1 });
    const playerFs = createFakeIndexedDb();
    playerFs.seed("/data/saves", "FILE_DATA", {
      key: `/data/saves/dolphin-emu/${saveId}.srm`,
      value: { contents: card },
    });
    vi.stubGlobal("indexedDB", playerFs.factory);
    await syncAllRemoteSaves();
    expect(files.get(remote(saveId, "save.srm"))).toEqual(card);
  });

  it("sends the memory stick at a PSP launch, and brings it to a device without one", async () => {
    await storeStick("one");
    await launchCore("psp", newSaveId());
    expect(files.get(STICK_PATH)).toEqual(stick("one"));

    vi.stubGlobal("indexedDB", createFakeIndexedDb().factory);
    stopRemoteSaveSync();
    await launchCore("psp", newSaveId());
    expect((await readEmulatorSave(STICK))?.sram).toEqual(stick("one"));
  });

  it("sends the memory stick with Sync now, and leaves it out of other games' launches", async () => {
    await storeStick("one");
    await launch(newSaveId());
    expect(files.has(STICK_PATH)).toBe(false);
    await syncAllRemoteSaves();
    expect(files.get(STICK_PATH)).toEqual(stick("one"));
  });

  it("replaces the memory stick under a running PSP game only for the launch that replaces that game", async () => {
    await storeStick("one");
    await syncAllRemoteSaves();
    files.set(STICK_PATH, stick("server"));
    const held = { query: async () => ({ held: [{ name: "rom-weaver-psp-player" }] }) };
    // Web Locks takes the options before the action.
    const request = async (...[, second, third]: unknown[]) => ((third ?? second) as () => unknown)();
    vi.stubGlobal("navigator", { locks: { ...held, request } });
    await syncAllRemoteSaves();
    expect((await readEmulatorSave(STICK))?.sram).toEqual(stick("one"));
    await launchCore("psp", newSaveId());
    expect((await readEmulatorSave(STICK))?.sram).toEqual(stick("server"));
  });
});
