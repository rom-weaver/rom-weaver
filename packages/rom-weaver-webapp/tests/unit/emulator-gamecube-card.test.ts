import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import {
  clearEmulatorSavePreview,
  configureEmulatorSaveStorage,
  stageEmulatorCardFiles,
} from "../../src/storage/browser/emulator-saves.ts";

const GAME_ID = "a".repeat(40);
const CARD_DIR = "/data/saves/dolphin-emu/User/GC/USA/Card A";

const gci = (name: string, fill: number) => {
  const bytes = new Uint8Array(0x40).fill(fill, 0x28);
  bytes.set(new TextEncoder().encode("GALE01"));
  bytes.set(new TextEncoder().encode(name), 8);
  return bytes;
};

/** The parts of Emscripten's file system that the player's script uses. A mount hides what was below it. */
class FakeFs {
  filesystems = {
    IDBFS: {
      reconcile: (_from: unknown, _to: unknown, done: (error: null) => void) => this.store(done),
      syncfs: (_mount: unknown, _populate: boolean, done: (error: null) => void) => this.store(done),
    },
    MEMFS: "memory",
  };
  /** What the browser keeps. IDBFS writes whatever the folder holds then, whichever file system is mounted. */
  stored = new Map<string, Uint8Array>();
  store = (done: (error: null) => void) => {
    this.stored = new Map(this.files);
    done(null);
  };
  files = new Map<string, Uint8Array>();
  dirs = new Set(["/", "/data", "/data/saves"]);
  mounts = ["browser storage"];
  analyzePath = (path: string) => ({ exists: this.dirs.has(path) || this.files.has(path) });
  mkdir = (path: string) => {
    if (!this.dirs.has(path.slice(0, path.lastIndexOf("/")) || "/")) throw new Error(`no parent of ${path}`);
    this.dirs.add(path);
  };
  readdir = (path: string) => [
    ".",
    "..",
    ...[...this.files.keys()].filter((file) => file.startsWith(`${path}/`)).map((file) => file.slice(path.length + 1)),
  ];
  readFile = (path: string) => this.files.get(path);
  writeFile = (path: string, bytes: Uint8Array) => {
    if (!this.dirs.has(path.slice(0, path.lastIndexOf("/")))) throw new Error(`no folder for ${path}`);
    this.files.set(path, bytes);
  };
  unmount = () => {
    this.mounts.pop();
    this.files.clear();
    this.dirs = new Set(["/", "/data", "/data/saves"]);
  };
  mount = (type: string) => this.mounts.push(type);
}

/** Runs the card script of a real player document against `fs`, as EmulatorJS does before the core starts. */
const startPlayer = (fs: FakeFs, headless = false) => {
  const html = createEmulatorDocument("/data/", "blob:game", GAME_ID, "dolphin", { headless, saveId: GAME_ID });
  const script = html.match(/<script>(?=[^<]*__romWeaverEmulatorCardFiles)([\s\S]*?)<\/script>/)?.[1];
  if (!script) return undefined;
  const postMessage = vi.fn();
  const window: Record<string, unknown> = {
    parent: Object.assign(Object.create(null), {
      __romWeaverEmulatorCardFiles: Reflect.get(globalThis, "__romWeaverEmulatorCardFiles"),
      postMessage,
    }),
  };
  runInNewContext(script, { console, window });
  const listeners: ((fs: FakeFs) => void)[] = [];
  window.EJS_emulator = { on: (_event: string, listener: (fs: FakeFs) => void) => listeners.push(listener) };
  for (const listener of listeners) listener(fs);
  return postMessage.mock.calls.map(([message]) => message as { kind: string; preview: boolean });
};

const stage = (bytes: Uint8Array, isPreview = false) =>
  stageEmulatorCardFiles(GAME_ID, [{ bytes, path: "USA/Card A/01-GALE-melee.gci" }], isPreview);

beforeEach(() => configureEmulatorSaveStorage(true));
afterEach(() => clearEmulatorSavePreview(GAME_ID));

describe("GameCube card saves", () => {
  it("puts a save on the card in the browser's storage, once", () => {
    const fs = new FakeFs();
    const save = gci("melee", 1);
    stage(save);
    expect(startPlayer(fs)).toEqual([
      expect.objectContaining({ gameId: GAME_ID, kind: "sram-loaded", preview: false }),
    ]);
    expect([...fs.files]).toEqual([[`${CARD_DIR}/01-GALE-melee.gci`, save]]);
    expect(fs.mounts).toEqual(["browser storage"]);
    // The next start plays the stored card, with whatever the game saved to it since.
    fs.files.set(`${CARD_DIR}/01-GALE-melee.gci`, gci("melee", 2));
    expect(startPlayer(fs)).toEqual([]);
    expect(fs.files.get(`${CARD_DIR}/01-GALE-melee.gci`)?.[0x30]).toBe(2);
  });

  it("keeps a save the card already has and plays the dropped one from memory", () => {
    const fs = new FakeFs();
    stage(gci("other", 1));
    startPlayer(fs);
    // The same save under a name Dolphin did not choose.
    fs.files.set(`${CARD_DIR}/renamed.gci`, gci("melee", 1));
    const save = gci("melee", 2);
    stage(save);
    expect(startPlayer(fs)).toEqual([expect.objectContaining({ kind: "sram-loaded", preview: true })]);
    expect(fs.mounts).toEqual(["memory"]);
    expect([...fs.files.values()]).toEqual([save]);
  });

  it("keeps every stored save when the write that a restore queued runs after a preview started", () => {
    const fs = new FakeFs();
    fs.dirs.add("/data/saves/dolphin-emu").add("/data/saves/dolphin-emu/User").add("/data/saves/dolphin-emu/User/GC");
    fs.dirs.add("/data/saves/dolphin-emu/User/GC/USA").add(CARD_DIR);
    fs.files.set(`${CARD_DIR}/melee.gci`, gci("melee", 1)).set("/data/saves/PPSSPP/save.bin", new Uint8Array([1]));
    const stored = new Map(fs.files);
    fs.stored = stored;
    const { reconcile } = fs.filesystems.IDBFS;
    stage(gci("melee", 2));
    expect(startPlayer(fs)?.[0]?.preview).toBe(true);
    // The queued write starts now, or had started and gets to its second step now.
    fs.filesystems.IDBFS.syncfs({}, false, () => undefined);
    fs.filesystems.IDBFS.reconcile({}, {}, () => undefined);
    expect(fs.stored).toBe(stored);
    expect(fs.filesystems.IDBFS.reconcile).not.toBe(reconcile);
  });

  it("stores nothing for an edit under test or while save storage is off", () => {
    const edited = new FakeFs();
    stage(gci("melee", 1), true);
    expect(startPlayer(edited)?.[0]?.preview).toBe(true);
    expect(edited.mounts).toEqual(["memory"]);

    configureEmulatorSaveStorage(false);
    const unstored = new FakeFs();
    stage(gci("melee", 1));
    expect(startPlayer(unstored)?.[0]?.preview).toBe(true);
    expect(unstored.mounts).toEqual(["memory"]);
  });

  it("keeps a stored save whose name gives the same file name", () => {
    const fs = new FakeFs();
    const path = `${CARD_DIR}/01-GALE-melee.gci`;
    const stored = gci("mel:e", 1);
    fs.dirs = new Set([...fs.dirs, CARD_DIR]);
    fs.files.set(path, stored);
    const added = gci("melee", 2);
    stage(added);
    expect(startPlayer(fs)?.[0]?.preview).toBe(false);
    expect(fs.files.get(path)).toBe(stored);
    expect(fs.files.get(`${CARD_DIR}/01-GALE-melee-2.gci`)).toEqual(added);
  });

  it("reports a card it cannot write instead of stopping the game", () => {
    const fs = new FakeFs();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fs.writeFile = () => {
      throw new Error("no space");
    };
    stage(gci("melee", 1));
    expect(startPlayer(fs)).toEqual([expect.objectContaining({ kind: "sram-load-failed" })]);
  });

  it("leaves the card out of an unattended boot check", () => {
    stage(gci("melee", 1));
    expect(startPlayer(new FakeFs(), true)).toBeUndefined();
  });
});
