// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import {
  clearEmulatorSavePreview,
  copyEmulatorSaveSram,
  deleteEmulatorSave,
  flushEmulatorPlayerSave,
  importEmulatorSavePart,
  listEmulatorRecentSaves,
  keepEmulatorPlaceApart,
  markEmulatorStopStateOutdated,
  readEmulatorSave,
  readEmulatorStopState,
  registerEmulatorSaveBridge,
  replaceEmulatorSaveSram,
  saveEmulatorStopState,
  setEmulatorSavePreview,
  undoEmulatorSaveCopy,
  writeEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import { attachPlayer, createMemoryIndexedDb } from "./emulator-player-fixture.ts";

const SHA1 = "a".repeat(40);
const COPY = `${SHA1}-conflict`;
const BLANK = [0xff, 0xff];

let database: ReturnType<typeof createMemoryIndexedDb>;
const unregister: (() => void)[] = [];

const settle = () => vi.runAllTimersAsync();
const importSave = (bytes: number[]) =>
  importEmulatorSavePart({ data: new Uint8Array(bytes), part: "sram", sha1: SHA1 });
const stored = async (gameId = SHA1) => {
  const sram = (await readEmulatorSave(gameId))?.sram;
  return sram && Array.from(sram);
};
const listed = async (gameId = SHA1) => (await listEmulatorRecentSaves(gameId)).map((save) => Array.from(save.data));

/** A running player that has asked for its stored save and received the answer. */
const play = async ({
  core = "snes",
  /** The dolphin core runs a Wii disc. */
  wii = false,
  takeResumeState = undefined as (() => Uint8Array | undefined) | undefined,
  /** Runs before the game starts. */
  prepare = undefined as ((player: ReturnType<typeof attachPlayer>) => void) | undefined,
  /** Runs as the game starts, before the player has its stored save. */
  onStart = undefined as ((player: ReturnType<typeof attachPlayer>) => void) | undefined,
  /** The save memory the core makes itself. */
  blank = BLANK,
  browserStorage = new Map<string, string>(),
} = {}) => {
  const frame = document.createElement("iframe");
  frame.srcdoc = createEmulatorDocument("/emulatorjs/data/", "blob:game", SHA1, core, { saveId: SHA1, wii });
  document.body.append(frame);
  const player = attachPlayer(frame, blank, browserStorage);
  unregister.push(registerEmulatorSaveBridge(frame, SHA1, { takeResumeState }));
  prepare?.(player);
  player.start();
  onStart?.(player);
  await settle();
  const send = async (message: Record<string, unknown>) => {
    frame.contentWindow?.postMessage({ gameId: SHA1, source: "rom-weaver-emulator", ...message }, "*");
    await settle();
  };
  const checks = async (count = 1) => {
    for (let index = 0; index < count; index += 1) {
      player.check();
      await settle();
    }
  };
  return { ...player, checks, send };
};

beforeEach(() => {
  // Direct storage calls await their own timers. Drain the whole queue for messages without a reply.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }).setTimerTickMode("nextTimerAsync");
  database = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", database.factory);
  // happy-dom has no `window.origin`, which the save bridge checks on each message.
  vi.stubGlobal("origin", window.location.origin);
  // The fixture runs the player's bridge script, so the EmulatorJS loader stays out.
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
});

afterEach(async () => {
  for (const stop of unregister.splice(0)) stop();
  clearEmulatorSavePreview(SHA1);
  await settle();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the once-a-second save check", () => {
  it("stores a changed save, and lists it only once the next check finds it unchanged", async () => {
    await importSave([1, 2]);
    const player = await play();
    player.saveInGame([3, 4]);
    await player.checks();
    expect(await stored()).toEqual([3, 4]);
    expect(await listed()).toEqual([[1, 2]]);
    await player.checks();
    expect(await listed()).toEqual([
      [3, 4],
      [1, 2],
    ]);
    await player.checks(3);
    expect(player.posted("settle-sram")).toHaveLength(1);
  });

  it("logs a stored save by its size, not by its game", async () => {
    const steps: unknown[] = [];
    configureLogger({ level: "info", sink: ({ details, message }) => steps.push([message, details]) });
    // A size of its own, because the log leaves out a step that repeats within a minute.
    const player = await play({ blank: [0xff, 0xff, 0xff] });
    player.saveInGame([3, 4, 5]);
    await player.checks();
    configureLogger({ level: "warn", sink: null });
    expect(steps).toEqual([["stored the in-game save", { size: 3 }]]);
  });

  it.each([
    ["a stored save", [1, 2]],
    ["no stored save", undefined],
  ])("writes nothing over 10 checks of an unchanged save, with %s", async (_case, save) => {
    if (save) await importSave(save);
    const player = await play();
    const writes = database.writes();
    const copies = player.browserCopies();
    await player.checks(10);
    expect(database.writes()).toBe(writes);
    expect(player.browserCopies()).toBe(copies);
    expect(player.posted("save-sram")).toEqual([]);
  });

  it("posts no blank memory after a state older than the save is loaded", async () => {
    await importSave([1, 2]);
    const player = await play();
    await player.send({ data: new Uint8Array(BLANK), kind: "load-state" });
    expect(Array.from(player.memory())).toEqual(BLANK);
    await player.checks(2);
    player.gameManager.saveSaveFiles();
    await settle();
    expect(player.posted("save-sram")).toEqual([]);
    expect(await stored()).toEqual([1, 2]);
  });

  it("asks the Master System core for a state before it loads one", async () => {
    const calls: string[] = [];
    const player = await play({
      core: "segaMS",
      // This system's script takes its player as EmulatorJS sets it.
      prepare: ({ emulator, frameWindow }) => Object.assign(frameWindow, { EJS_emulator: emulator }),
    });
    Object.assign(player.gameManager, {
      getState: () => calls.push("getState"),
      loadState: () => calls.push("loadState"),
    });
    await player.send({ data: new Uint8Array([5, 6]), kind: "load-state" });
    expect(calls).toEqual(["getState", "loadState"]);
  });

  describe("on a core that loads states in its own way", () => {
    /** Resume on a PlayStation 2 game. The test says when the core runs, and ends the load. */
    const resumePs2 = async ({ isRunning = true } = {}) => {
      const core = { isRunning };
      let end: { resolve: () => void; reject: (reason: Error) => void } | undefined;
      const load = vi.fn(() => new Promise<void>((resolve, reject) => (end = { reject, resolve })));
      const player = await play({ core: "tabstationtoo" });
      Object.assign(player.frameWindow, { __romWeaverOwnStates: { isRunning: () => core.isRunning, load } });
      await player.send({ data: new Uint8Array([5, 6]), kind: "load-state", resume: true });
      return { core, end: () => end, load, player };
    };

    it("loads the place once the core runs, and takes no new one before that", async () => {
      const { core, end, load, player } = await resumePs2({ isRunning: false });
      expect(load).not.toHaveBeenCalled();
      expect(player.canStop()).toBe(false);
      core.isRunning = true;
      await player.checks();
      expect(Array.from(load.mock.lastCall?.at(0) as unknown as Uint8Array)).toEqual([5, 6]);
      expect(player.canStop()).toBe(false);
      end()?.resolve();
      await settle();
      expect(player.posted("resume-failed")).toEqual([]);
    });

    it("says so when the core refuses the place", async () => {
      vi.spyOn(console, "error").mockReturnValue();
      const { end, player } = await resumePs2();
      end()?.reject(new Error("refused"));
      await settle();
      expect(player.posted("resume-failed")).toHaveLength(1);
      expect(player.canStop()).toBe(true);
    });
  });

  it("keeps the stored save when a core without the check writes blank memory", async () => {
    await importSave([1, 2]);
    const player = await play({ core: "psp" });
    player.gameManager.loadState(new Uint8Array(BLANK));
    player.gameManager.saveSaveFiles();
    await settle();
    expect(player.posted("save-sram")).toHaveLength(1);
    expect(await stored()).toEqual([1, 2]);
    player.saveInGame([3, 4]);
    player.gameManager.saveSaveFiles();
    await settle();
    expect(await stored()).toEqual([3, 4]);
    expect(await stored(COPY)).toBeUndefined();
  });

  it("says that a state brought the save back, so the replaced one is listed first", async () => {
    await importSave([1, 2]);
    const player = await play();
    player.saveInGame([3, 4]);
    await player.checks();
    await player.send({ data: new Uint8Array([5, 6]), kind: "load-state" });
    await player.checks();
    expect(player.posted("save-sram").map((message) => message.replaced)).toEqual([undefined, true]);
    // The save from before the load had not settled, so only the load listed it.
    expect(await listed()).toContainEqual([3, 4]);
    player.saveInGame([7, 8]);
    await player.checks();
    expect(player.posted("save-sram").at(-1)?.replaced).toBeUndefined();
  });

  it("keeps a save made just before another one is picked", async () => {
    await importSave([1, 9]);
    const player = await play();
    player.saveInGame([2, 9]);
    await flushEmulatorPlayerSave(SHA1);
    await replaceEmulatorSaveSram(SHA1, new Uint8Array([3, 9]));
    await player.checks(2);
    expect(await listed()).toContainEqual([2, 9]);
    expect(await stored()).toEqual([3, 9]);
    expect(await stored(COPY)).toBeUndefined();
  });

  it("compares a save that arrives during a flush with the flushed one", async () => {
    await importSave([1, 9]);
    const player = await play();
    await vi.waitFor(() => expect(player.canStop()).toBe(true));
    player.saveInGame([2, 9]);
    // The flush is still writing when the next save arrives.
    database.delayNextOpen(30);
    const flush = flushEmulatorPlayerSave(SHA1);
    player.saveInGame([3, 9]);
    player.gameManager.saveSaveFiles();
    await flush;
    await vi.waitFor(async () => expect(await stored()).toEqual([3, 9]));
    expect(await stored(COPY)).toBeUndefined();
  });

  it("rejects a failed flush and still stores the save after it", async () => {
    await importSave([1, 9]);
    const player = await play();
    await vi.waitFor(() => expect(player.canStop()).toBe(true));
    player.saveInGame([2, 9]);
    database.failOpens(1);
    await expect(flushEmulatorPlayerSave(SHA1)).rejects.toThrow();
    player.gameManager.saveSaveFiles();
    await settle();
    expect(await stored()).toEqual([2, 9]);
  });

  it("lists a save stored just before the final one, which no check has listed", async () => {
    await importSave([1, 9]);
    const player = await play();
    await vi.waitFor(() => expect(player.canStop()).toBe(true));
    player.saveInGame([2, 9]);
    player.gameManager.saveSaveFiles();
    await settle();
    expect(await listed()).not.toContainEqual([2, 9]);
    await flushEmulatorPlayerSave(SHA1);
    expect(await listed()).toContainEqual([2, 9]);
  });

  it("sends a save again after a write that failed", async () => {
    await importSave([1, 2]);
    const player = await play();
    player.saveInGame([3, 4]);
    database.failOpens(1);
    await player.checks();
    expect(await stored()).toEqual([1, 2]);
    await player.checks();
    expect(await stored()).toEqual([3, 4]);
  });

  it("does not bring back a game that is deleted while it runs", async () => {
    await importSave([1, 2]);
    const player = await play();
    player.saveInGame([3, 4]);
    await player.checks(2);
    await deleteEmulatorSave(SHA1);
    const copies = player.browserCopies();
    const posts = player.posted("save-sram").length;
    await player.checks(3);
    expect(await readEmulatorSave(SHA1)).toBeUndefined();
    expect(player.posted("save-sram")).toHaveLength(posts);
    expect(player.browserCopies()).toBe(copies);
  });

  it("keeps the saves of two tabs that play one game apart", async () => {
    await importSave([1, 9]);
    const first = await play();
    const second = await play();
    first.saveInGame([2, 9]);
    await first.checks(2);
    const writes = database.writes();
    await second.checks(3);
    expect(database.writes()).toBe(writes);
    second.saveInGame([3, 9]);
    await second.checks(2);
    expect(await stored()).toEqual([2, 9]);
    expect(await stored(COPY)).toEqual([3, 9]);
    expect(await listed(COPY)).toContainEqual([3, 9]);
  });

  it("posts the save when the view hides, changed or not", async () => {
    await importSave([1, 2]);
    const player = await play();
    await player.send({ kind: "visibility-pause" });
    expect(player.posted("save-sram")).toHaveLength(1);
  });

  it.each([
    ["psp", { core: "psp" }],
    ["Wii", { core: "dolphin", wii: true }],
    ["3ds", { core: "3ds" }],
  ])("leaves a %s game on its present save path", async (_case, game) => {
    const player = await play(game);
    expect(player.posted("request-load-sram")[0]).not.toHaveProperty("history");
    expect(() => player.check()).toThrow("No save check is due");
    player.gameManager.saveSaveFiles();
    player.gameManager.saveSaveFiles();
    expect(player.posted("save-sram")).toHaveLength(2);
  });

  it("stores a changed GameCube card on the check, and lists no recent save", async () => {
    await importSave([1, 2]);
    const player = await play({ core: "dolphin" });
    player.saveInGame([3, 4]);
    await player.checks(3);
    expect(await stored()).toEqual([3, 4]);
    expect(player.posted("save-sram")).toHaveLength(1);
    expect(player.posted("settle-sram")).toEqual([]);
    expect(await listed()).not.toContainEqual([3, 4]);
  });

  it("waits for a GameCube save path for as long as the game is paused", async () => {
    await importSave([1, 2]);
    const player = await play({
      core: "dolphin",
      prepare: ({ emulator, gameManager }) => {
        emulator.paused = true;
        gameManager.getSaveFilePath = () => "";
      },
    });
    // Far more turns than a running game gets to name its save file.
    for (let turn = 0; turn < 300; turn += 1) {
      player.check();
      await Promise.resolve();
    }
    expect(player.posted("request-load-sram")).toEqual([]);

    player.emulator.paused = false;
    player.gameManager.getSaveFilePath = () => "/data/saves/game.srm";
    await player.checks();
    expect(player.posted("sram-load-failed")).toEqual([]);
    expect(Array.from(player.memory())).toEqual([1, 2]);
    expect(player.canStop()).toBe(true);
  });
});

describe("a page that goes away", () => {
  it("stores the in-game save, and keeps EmulatorJS from resetting the game first", async () => {
    await importSave([1, 2]);
    const player = await play();
    player.emulator.started = true;
    player.saveInGame([3, 4]);
    expect(player.leavePage()).toBe(false);
    await settle();
    expect(await stored()).toEqual([3, 4]);
  });
});

describe("a Resume", () => {
  it.each([
    ["a stored save", [1, 2]],
    ["no stored save", undefined],
  ])("loads its state after the save and tells the page once frames advance, with %s", async (_case, save) => {
    if (save) await importSave(save);
    const player = await play({ takeResumeState: () => new Uint8Array([7, 7]) });
    expect(Array.from(player.memory())).toEqual([7, 7]);
    expect(player.canStop()).toBe(false);
    player.runFrame();
    expect(player.posted("resumed")).toEqual([]);
    player.runFrame();
    expect(player.posted("resumed")).toHaveLength(1);
    expect(player.canStop()).toBe(true);
  });

  it("gives no state between its save and its place, which would hold the game's start", async () => {
    const posts = vi.fn();
    await importSave([1, 2]);
    const player = await play({
      prepare: () => {
        const source = document.querySelector("iframe")?.contentWindow as Window;
        const post = source.postMessage.bind(source) as (...args: unknown[]) => void;
        source.postMessage = (...args: unknown[]) => {
          posts(args[0]);
          post(...args);
        };
      },
      takeResumeState: () => new Uint8Array([7, 7]),
    });
    expect(posts.mock.calls.map(([message]) => message)).toMatchObject([
      { kind: "load-sram", returnsToPlace: true },
      { kind: "load-state", resume: true },
    ]);
    for (let frame = 0; frame < 2; frame += 1) player.runFrame();
    expect(player.canStop()).toBe(true);

    await player.send({ data: new Uint8Array([1, 2]), kind: "load-sram", returnsToPlace: true });
    expect(player.canStop()).toBe(false);
    await player.send({ data: new Uint8Array([7, 7]), kind: "load-state", resume: true });
    for (let frame = 0; frame < 2; frame += 1) player.runFrame();
    expect(player.canStop()).toBe(true);
  });

  it("takes auto saves again after a place that could not be read", async () => {
    await importSave([1, 2]);
    const player = await play();
    await player.send({ data: new Uint8Array([1, 2]), kind: "load-sram", returnsToPlace: true });
    expect(player.canStop()).toBe(false);
    await player.send({ data: null, kind: "load-state", resume: true });
    expect(player.canStop()).toBe(true);
    expect(player.posted("resume-failed")).toHaveLength(1);
  });

  const PLACE = new Uint8Array(64).fill(7);
  /** A core that gives its state, and drops this many of the states it gets. */
  const dropLoads = (count: number) => (player: ReturnType<typeof attachPlayer>) => {
    const load = player.gameManager.loadState;
    let drops = count;
    Object.assign(player.gameManager, {
      getState: () => new Uint8Array(PLACE.length).fill(player.memory()[0] ?? 0),
      loadState: (state: Uint8Array) => {
        drops -= 1;
        if (drops < 0) load(state);
      },
    });
  };

  it("loads its state again when the core dropped it, and tells the page only then", async () => {
    const player = await play({ prepare: dropLoads(2), takeResumeState: () => PLACE });
    for (let frame = 0; frame < 4; frame += 1) {
      player.runFrame();
      expect(player.canStop()).toBe(false);
    }
    expect(player.memory()).toEqual(PLACE);
    expect(player.posted("resumed")).toEqual([]);
    for (let frame = 0; frame < 2; frame += 1) player.runFrame();
    expect(player.posted("resumed")).toMatchObject([{ isSure: true }]);
    expect(player.canStop()).toBe(true);
  });

  it("says that it failed when the core never loads its state", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const player = await play({
      prepare: dropLoads(Number.POSITIVE_INFINITY),
      takeResumeState: () => PLACE,
    });
    for (let frame = 0; frame < 20; frame += 1) player.runFrame();
    expect(player.posted("resumed")).toEqual([]);
    expect(player.posted("resume-failed")).toHaveLength(1);
    expect(logged).toHaveBeenCalledOnce();
    expect(player.canStop()).toBe(true);
    logged.mockRestore();
  });

  it("takes a game that differs from its place by a few counters as resumed, without vouching for it", async () => {
    const player = await play({
      prepare: ({ gameManager }) =>
        Object.assign(gameManager, {
          // Counters go round, so they can match the state from before the load again.
          getState: () => new Uint8Array(64),
        }),
      takeResumeState: () => new Uint8Array(64).fill(9, 0, 8),
    });
    for (let frame = 0; frame < 2; frame += 1) player.runFrame();
    // The place can be still on its way, so it is loaded again first.
    expect(player.posted("resumed")).toEqual([]);
    expect(player.canStop()).toBe(false);
    for (let frame = 0; frame < 6; frame += 1) player.runFrame();
    expect(player.posted("resume-failed")).toEqual([]);
    expect(player.posted("resumed")).toMatchObject([{ isSure: false }]);
  });

  it("does not vouch for a core that gives no state to compare", async () => {
    const player = await play({ takeResumeState: () => new Uint8Array([7, 7]) });
    for (let frame = 0; frame < 2; frame += 1) player.runFrame();
    expect(player.posted("resumed")).toMatchObject([{ isSure: false }]);
  });

  it.each([
    ["imported", () => importSave([9, 8])],
    ["edited", () => replaceEmulatorSaveSram(SHA1, new Uint8Array([9, 8]))],
  ])("of a place older than an %s save does not overwrite it", async (_case, replace) => {
    await importSave([1, 2]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await replace();
    const player = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await player.checks(2);
    player.saveInGame([3, 4]);
    await player.checks(2);
    expect(await stored()).toEqual([9, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([3, 4]);
  });

  it.each([
    ["no save", undefined],
    ["a save", [5, 6]],
  ])("keeps the place current when a copy is undone for a game with %s", async (_case, save) => {
    const from = "b".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([9, 8]), part: "sram", sha1: from });
    if (save) await importSave(save);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    const copy = await copyEmulatorSaveSram({ from, label: "game.sfc", to: SHA1 });
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
    await undoEmulatorSaveCopy(copy);
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBeUndefined();
  });

  it("keeps a place stored after a copy readable when the copy is undone", async () => {
    const from = "b".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([9, 8]), part: "sram", sha1: from });
    await importSave([5, 6]);
    const copy = await copyEmulatorSaveSram({ from, label: "game.sfc", to: SHA1 });
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await undoEmulatorSaveCopy(copy);
    expect(Array.from((await readEmulatorStopState(SHA1))?.data ?? [])).toEqual([1, 2]);
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
  });

  it("marks the place outdated when a whole backup replaces the save", async () => {
    await importSave([1, 2]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await writeEmulatorSave({
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      sram: new Uint8Array([9, 8]),
      updatedAt: 1,
    });
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
  });

  it("leaves the place current when the imported save is the stored one", async () => {
    await importSave([1, 2]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await importSave([1, 2]);
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBeUndefined();
  });

  it("of a place that the game saved after keeps what it saves apart", async () => {
    const place = { data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" };
    await importSave([1, 2]);
    await saveEmulatorStopState(place);
    const first = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await first.checks(2);
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBeUndefined();
    first.saveInGame([9, 8]);
    await first.checks(2);
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
    const second = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await second.checks(2);
    second.saveInGame([3, 4]);
    await second.checks(2);
    expect(await stored()).toEqual([9, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([3, 4]);
  });

  it("of a place older than the stored save keeps what it saves apart", async () => {
    await importSave([1, 2]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await importSave([9, 8]);
    await markEmulatorStopStateOutdated(SHA1);
    const player = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await player.checks(2);
    player.saveInGame([3, 4]);
    await player.checks(2);
    expect(await stored()).toEqual([9, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([3, 4]);
  });

  it("stops a resumed older place as an older place again", async () => {
    const place = { data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" };
    await importSave([1, 2]);
    await saveEmulatorStopState(place);
    await importSave([9, 8]);
    await markEmulatorStopStateOutdated(SHA1);
    const first = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await first.checks(2);
    await saveEmulatorStopState(place);
    const second = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await second.checks(2);
    second.saveInGame([1, 2]);
    await second.checks(2);
    expect(await stored()).toEqual([9, 8]);
  });

  it("keeps apart what a running player saves after it loads an older place", async () => {
    await importSave([1, 2]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    await importSave([9, 8]);
    await markEmulatorStopStateOutdated(SHA1);
    const player = await play();
    await player.checks(2);
    await keepEmulatorPlaceApart(SHA1, new Uint8Array([1, 2]));
    player.saveInGame([3, 4]);
    await player.checks(2);
    expect(await stored()).toEqual([9, 8]);
  });

  it("saves to the same copy each time it resumes an older place", async () => {
    const place = { data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" };
    await importSave([1, 2]);
    await saveEmulatorStopState(place);
    await importSave([9, 8]);
    await markEmulatorStopStateOutdated(SHA1);
    const first = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await first.checks(2);
    first.saveInGame([1, 2]);
    await first.checks(2);
    await saveEmulatorStopState(place);
    const second = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await second.checks(2);
    second.saveInGame([1, 2]);
    await second.checks(2);
    second.saveInGame([3, 4]);
    await second.checks(2);
    expect(await stored()).toEqual([9, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([3, 4]);
    expect(await stored(`${SHA1}-conflict-1`)).toBeUndefined();
  });

  it("stops a player that has not seen a newer save as an older place", async () => {
    await importSave([1, 2]);
    const first = await play();
    await first.checks(2);
    await importSave([9, 8]);
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    const second = await play({ takeResumeState: () => new Uint8Array([1, 2]) });
    await second.checks(2);
    second.saveInGame([1, 2]);
    await second.checks(2);
    expect(await stored()).toEqual([9, 8]);
  });

  it("is refused a stop state before the stored save is loaded, and during a save preview", async () => {
    const frame = document.createElement("iframe");
    frame.srcdoc = createEmulatorDocument("/emulatorjs/data/", "blob:game", SHA1, "snes", { saveId: SHA1 });
    document.body.append(frame);
    const waiting = attachPlayer(frame, BLANK);
    waiting.start();
    expect(waiting.canStop()).toBe(false);
    setEmulatorSavePreview(SHA1, new Uint8Array([5, 5]));
    const previewed = await play();
    expect(previewed.canStop()).toBe(false);
  });
});

/** Save memory that a core formats before any game saves, as an N64 core does. */
const FORMATTED = [7, 0];

/** A 128 KiB PlayStation memory card whose first block has this state. */
const psxCard = (firstBlockState: number) => {
  const card = new Uint8Array(128 * 1024);
  card.set([0x4d, 0x43]);
  for (let block = 1; block <= 15; block += 1) card[block * 128] = 0xa0;
  card[128] = firstBlockState;
  return card;
};

describe("a PlayStation place older than the stored card", () => {
  it("saves to the card it loaded, which a state does not replace", async () => {
    await importSave(Array.from(psxCard(0xa0)));
    await saveEmulatorStopState({ data: new Uint8Array([1, 2]), gameId: SHA1, gameName: SHA1, label: "game.chd" });
    await importSave(Array.from(psxCard(0x51)));
    await markEmulatorStopStateOutdated(SHA1);
    const player = await play({ core: "psx", takeResumeState: () => new Uint8Array([1, 2]) });
    await player.checks(2);
    const saved = psxCard(0x51);
    saved[8192] = 7;
    player.saveInGame(Array.from(saved));
    await player.checks(2);
    expect(await stored()).toEqual(Array.from(saved));
  });
});

describe("save memory that no game has changed", () => {
  type Player = Awaited<ReturnType<typeof play>>;
  const writes = {
    "the Stop": () => flushEmulatorPlayerSave(SHA1),
    "the periodic write": async (player: Player) => {
      player.gameManager.saveSaveFiles();
      await settle();
    },
    "hiding the tab": (player: Player) => player.send({ kind: "visibility-pause" }),
  };

  it.each(Object.entries(writes))("is not stored by %s", async (_name, write) => {
    for (const blank of [FORMATTED, BLANK]) {
      const player = await play({ blank });
      await player.checks();
      await write(player);
      await settle();
      expect(await stored()).toBeUndefined();
    }
  });

  it("is not stored by a later run, which finds it in EmulatorJS's copy of the save", async () => {
    const browserStorage = new Map<string, string>();
    await play({ blank: FORMATTED, browserStorage });
    const player = await play({
      blank: FORMATTED,
      browserStorage,
      prepare: ({ gameManager }) => gameManager.FS.writeFile(gameManager.getSaveFilePath(), new Uint8Array(FORMATTED)),
    });
    await flushEmulatorPlayerSave(SHA1);
    await player.send({ kind: "visibility-pause" });
    expect(await stored()).toBeUndefined();
  });

  it("is stored when EmulatorJS's copy holds it from a run that did not make it", async () => {
    await play({
      prepare: ({ gameManager }) => gameManager.FS.writeFile(gameManager.getSaveFilePath(), new Uint8Array(FORMATTED)),
      blank: FORMATTED,
    });
    await flushEmulatorPlayerSave(SHA1);
    expect(await stored()).toEqual(FORMATTED);
  });

  it("does not hold back a save made before the player has its stored save", async () => {
    const player = await play({ blank: FORMATTED, onStart: ({ saveInGame }) => saveInGame([3, 4]) });
    await player.checks();
    expect(await stored()).toEqual([3, 4]);
  });

  it("is stored once a game has changed it and then changed it back", async () => {
    const player = await play({ blank: FORMATTED });
    player.saveInGame([3, 4]);
    await player.checks();
    player.saveInGame(FORMATTED);
    await player.checks();
    expect(await stored()).toEqual(FORMATTED);
  });

  it("stores no new PlayStation card that the core wrote after it started", async () => {
    const player = await play({ core: "psx" });
    player.saveInGame(psxCard(0xa0));
    await player.send({ kind: "visibility-pause" });
    await flushEmulatorPlayerSave(SHA1);
    expect(await stored()).toBeUndefined();
  });

  it("stores a PlayStation card whose save the player deleted", async () => {
    const player = await play({ core: "psx" });
    player.saveInGame(psxCard(0xa1));
    await flushEmulatorPlayerSave(SHA1);
    expect((await stored())?.[128]).toBe(0xa1);
  });
});
