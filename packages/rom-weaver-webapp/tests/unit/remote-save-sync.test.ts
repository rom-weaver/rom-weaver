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
  deleteEmulatorStateSlot,
  readEmulatorSave,
  readEmulatorStateSlot,
  saveEmulatorSram,
  saveEmulatorStateSlot,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  readEmulatorSettings,
  resetEmulatorSettingsCacheForTests,
  setEmulatorAudio,
} from "../../src/storage/browser/emulator-settings.ts";
import {
  decideSync,
  flushRemoteSaveSync,
  stopRemoteSaveSync,
  syncAllRemoteSaves,
  syncRemoteSavesOnLaunch,
} from "../../src/storage/browser/remote-save-sync.ts";
import { createFakeIndexedDb } from "./local-folder-fixture.ts";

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
  writes.length = 0;
  reads.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  resetEmulatorSettingsCacheForTests();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.alphaToolsEnabled;
});

describe("deciding which copy to keep", () => {
  const cursor = { sha256: "old", stamp: null };
  it.each([
    [null, null, undefined, "none"],
    ["a", null, cursor, "push"],
    [null, "a", undefined, "pull"],
    [null, "old", cursor, "pull"],
    [null, "old", { ...cursor, deleted: true as const }, "none"],
    [null, "new", { ...cursor, deleted: true as const }, "pull"],
    ["a", "a", undefined, "record"],
    ["a", "old", cursor, "push"],
    ["old", "a", cursor, "pull"],
    ["a", "b", cursor, "conflict"],
    ["a", "b", undefined, "conflict"],
  ])("here %s and server %s", (local, server, seen, decision) => {
    expect(decideSync(local, server, seen)).toBe(decision);
  });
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
});
