import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

const loadEmulatorRom = vi.hoisted(() =>
  vi.fn(
    async (
      blob: Blob,
      fileName: string,
    ): Promise<{
      blob: Blob;
      checksum: string;
      fileName: string;
      expandedSizeBytes?: number;
      release?: () => Promise<void>;
    }> => ({
      blob,
      checksum: "a".repeat(40),
      fileName,
    }),
  ),
);

vi.mock("../../src/public/react/components/emulator-load-rom.ts", () => ({
  loadEmulatorRom,
  releaseLoadedEmulatorRom: (loaded?: { release?: () => Promise<void> }) => void loaded?.release?.(),
}));

import { setWorkbenchActivity } from "../../src/lib/activity-store.ts";
import {
  configureEmulatorSaveStorage,
  PS2_MEMORY_CARD_ID,
  registerEmulatorSaveBridge,
  setEmulatorSavePreview,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  addEntry,
  applyMsu1Pack,
  clearApplyEntries,
  dismissClosedGameNotice,
  disposeAllEntries,
  disposeEntry,
  finishMsu1Pack,
  getApplyEntry,
  getClosedGameName,
  getEmulatorSessionState,
  offerApplyEntry,
  prepareEntry,
  releaseLargeEntries,
  releaseLargeEntriesOnRunStart,
  removeMsu1Pack,
  restartCurrentGameWithSave,
  setCurrentGame,
  setMsu1Files,
  type EmulatorSessionEntry,
} from "../../src/public/react/emulator-session-store.ts";

const entry = (overrides: Partial<EmulatorSessionEntry> = {}): EmulatorSessionEntry => ({
  blob: new Blob(["game"]),
  fileName: "game.nes",
  id: "game",
  sizeBytes: 3,
  source: "local",
  ...overrides,
});

/** The save a player that starts now gets from the page. */
const askForSave = async (gameId: string) => {
  const player = { postMessage: vi.fn() };
  let ask: ((event: unknown) => void) | undefined;
  const host = {
    addEventListener: (_type: string, listener: (event: unknown) => void) => {
      ask = listener;
    },
    origin: "https://app.test",
    removeEventListener: () => undefined,
  };
  const frame = {
    contentWindow: player,
    hasAttribute: () => false,
    isConnected: true,
    ownerDocument: { defaultView: host },
  } as unknown as HTMLIFrameElement;
  onTestFinished(registerEmulatorSaveBridge(frame, gameId));
  const data = { gameId, kind: "request-load-sram", source: "rom-weaver-emulator" };
  ask?.({ data, origin: host.origin, source: player });
  await vi.waitFor(() => expect(player.postMessage).toHaveBeenCalledOnce());
  return player.postMessage.mock.calls[0]?.[0].data;
};

afterEach(() => {
  while (getEmulatorSessionState().entries.length) disposeEntry(getEmulatorSessionState().entries[0].id);
});

describe("emulator session store", () => {
  it("keeps one current game and disposes its predecessor", () => {
    const firstDispose = vi.fn(async () => undefined);
    const secondDispose = vi.fn(async () => undefined);
    const first = entry({
      artifact: { dispose: firstDispose, getBlob: async () => new Blob(["one"]) },
      id: "first",
      source: "apply",
    });
    const second = entry({
      artifact: { dispose: secondDispose, getBlob: async () => new Blob(["two"]) },
      id: "second",
      source: "apply",
    });

    addEntry(first);
    addEntry(second);

    expect(firstDispose).toHaveBeenCalledOnce();
    expect(secondDispose).not.toHaveBeenCalled();
    expect(getEmulatorSessionState()).toMatchObject({ currentGameId: "second", entries: [second] });
    disposeEntry("second");
    expect(secondDispose).toHaveBeenCalledOnce();
  });

  it("ends a PS2 memory card preview with its game, so the next PS2 game plays the stored card", async () => {
    setEmulatorSavePreview(PS2_MEMORY_CARD_ID, new Uint8Array([1]));
    addEntry(entry({ checksum: "b".repeat(40), core: "tabstationtoo", fileName: "game.chd", id: "ps2" }));
    disposeEntry("ps2");
    configureEmulatorSaveStorage(false);
    onTestFinished(() => configureEmulatorSaveStorage(true));

    expect((await askForSave(PS2_MEMORY_CARD_ID)).byteLength).toBe(16_384 * 528);
  });

  it("adds and replaces an entry with the same id", () => {
    const replacement = new Blob(["two"]);
    addEntry(entry({ blob: new Blob(["one"]) }));
    addEntry(entry({ blob: replacement, fileName: "updated.nes" }));

    expect(getEmulatorSessionState()).toEqual({
      currentGameId: "game",
      entries: [entry({ blob: replacement, fileName: "updated.nes" })],
    });
  });

  it("clears the current game when its entry is disposed", () => {
    addEntry(entry());
    setCurrentGame("game");

    disposeEntry("game");

    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
  });

  it("keeps the attached pack when a replacement fails and rejects a late plan after removal", () => {
    const sources = [new File(["data"], "game.msu")];
    const dispose = vi.fn(async () => undefined);
    const pack = {
      sources,
      dispose,
      plan: {
        name: "game",
        pack_name: "game",
        output: "/",
        has_data_file: true,
        missing_tracks: [],
        bad_tracks: [],
        ignored: [],
        files: [{ source: "game.msu", name: "game.msu" }],
      },
    };
    addEntry(entry({ core: "snes", fileName: "game.sfc" }));
    setMsu1Files("game", sources);
    expect(finishMsu1Pack("game", sources, pack)).toBe(true);

    const replacement = [new File(["damaged"], "replacement.zip")];
    setMsu1Files("game", replacement);
    expect(finishMsu1Pack("game", replacement)).toBe(true);
    expect(getEmulatorSessionState().entries[0].msu1Pack).toBe(pack);
    expect(dispose).not.toHaveBeenCalled();

    setMsu1Files("game", replacement);
    removeMsu1Pack("game");
    expect(finishMsu1Pack("game", replacement, pack)).toBe(false);
    expect(getEmulatorSessionState().entries[0].msu1Pack).toBeUndefined();
    disposeEntry("game");
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("reads a pack from Apply again after a failed read", () => {
    const files = [new File(["damaged"], "game.zip")];
    addEntry(entry({ core: "snes", fileName: "game.sfc" }));
    applyMsu1Pack("game", files);
    finishMsu1Pack("game", files);

    applyMsu1Pack("game", [...files]);

    expect(getEmulatorSessionState().entries[0].pendingMsu1Files).toEqual(files);
  });

  it("releases a disc-sized game and keeps a cartridge-sized one", () => {
    const dispose = vi.fn(async () => undefined);
    addEntry(
      entry({
        artifact: { dispose, getBlob: async () => new Blob(["disc"]) },
        id: "disc",
        sizeBytes: 464 * 1024 * 1024,
      }),
    );

    releaseLargeEntries();

    expect(dispose).toHaveBeenCalledOnce();
    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
    addEntry(entry({ sizeBytes: 4 * 1024 * 1024 }));
    releaseLargeEntries();
    expect(getEmulatorSessionState()).toEqual({
      currentGameId: "game",
      entries: [entry({ sizeBytes: 4 * 1024 * 1024 })],
    });
  });

  it("names the disc-sized game it closed only when asked to", () => {
    addEntry(entry({ fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 }));
    // A replacement game is about to load, so nothing needs explaining.
    releaseLargeEntries();
    expect(getClosedGameName()).toBeNull();

    addEntry(entry({ fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 }));
    releaseLargeEntries({ announce: true });
    expect(getClosedGameName()).toBe("disc.chd");
    dismissClosedGameNotice();
    expect(getClosedGameName()).toBeNull();

    addEntry(entry({ fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 }));
    releaseLargeEntries({ announce: true });
    addEntry(entry());
    expect(getClosedGameName()).toBeNull();
  });

  it("closes a disc-sized game each time a workflow starts a run", () => {
    const unsubscribe = releaseLargeEntriesOnRunStart();
    onTestFinished(() => {
      unsubscribe();
      setWorkbenchActivity("session-store-test", { state: "idle" });
    });
    addEntry(entry({ fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 }));
    setWorkbenchActivity("session-store-test", { state: "running" });
    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
    expect(getClosedGameName()).toBe("disc.chd");

    // A game loaded during the run stays until the next run starts.
    addEntry(entry({ fileName: "disc.chd", id: "disc", sizeBytes: 464 * 1024 * 1024 }));
    setWorkbenchActivity("session-store-test", { stage: "Halfway", state: "running" });
    expect(getEmulatorSessionState().entries).toHaveLength(1);
    setWorkbenchActivity("session-store-test", { state: "done" });
    unsubscribe();
    setWorkbenchActivity("session-store-test", { state: "running" });
    expect(getEmulatorSessionState().entries).toHaveLength(1);
  });

  it("resolves and caches the retained artifact's blob", async () => {
    const retained = new Blob(["retained"]);
    const getBlob = vi.fn(async () => retained);
    addEntry(entry({ artifact: { dispose: async () => undefined, getBlob }, blob: undefined, source: "apply" }));

    expect(await prepareEntry("game")).toBe(retained);
    expect(getEmulatorSessionState().entries[0]?.blob).toBe(retained);
    expect(getEmulatorSessionState().entries[0]?.checksum).toBe("a".repeat(40));
    expect(loadEmulatorRom).toHaveBeenCalledWith(retained, "game.nes");
    expect(await prepareEntry("game")).toBe(retained);
    expect(getBlob).toHaveBeenCalledOnce();
  });

  it("plays the retained artifact from storage instead of copying it", async () => {
    const stored = new Blob(["stored"]);
    const getBlob = vi.fn(async () => new Blob(["copy"]));
    const getFile = vi.fn(async () => stored);
    addEntry(
      entry({ artifact: { dispose: async () => undefined, getBlob, getFile }, blob: undefined, source: "apply" }),
    );

    expect(await prepareEntry("game")).toBe(stored);
    expect(loadEmulatorRom).toHaveBeenCalledWith(stored, "game.nes");
    expect(getFile).toHaveBeenCalledOnce();
    expect(getBlob).not.toHaveBeenCalled();
  });

  it("frees a stored file the load made when the entry plays its own artifact", async () => {
    const release = vi.fn(async () => undefined);
    loadEmulatorRom.mockResolvedValueOnce({
      blob: new Blob(["member"]),
      checksum: "a".repeat(40),
      fileName: "game.nes",
      release,
    });
    const retained = new Blob(["game.zip"]);
    addEntry(entry({ artifact: { dispose: async () => undefined, getBlob: async () => retained }, blob: undefined }));

    expect(await prepareEntry("game")).toBe(retained);
    expect(release).toHaveBeenCalledOnce();
    expect(getEmulatorSessionState().entries[0]?.releaseRom).toBeUndefined();
  });

  it("keeps the first prepared disc bundle and frees a second one prepared at the same time", async () => {
    const firstRelease = vi.fn(async () => undefined);
    const secondRelease = vi.fn(async () => undefined);
    const firstBundle = new Blob(["first bundle"]);
    loadEmulatorRom
      .mockResolvedValueOnce({
        blob: firstBundle,
        checksum: "a".repeat(40),
        expandedSizeBytes: 10,
        fileName: "game.m3u",
        release: firstRelease,
      })
      .mockResolvedValueOnce({
        blob: new Blob(["second bundle"]),
        checksum: "a".repeat(40),
        expandedSizeBytes: 10,
        fileName: "game.m3u",
        release: secondRelease,
      });
    const getFile = vi.fn(async () => new Blob(["game.pbp"]));
    addEntry(
      entry({
        artifact: { dispose: async () => undefined, getBlob: async () => new Blob(["copy"]), getFile },
        blob: undefined,
        source: "apply",
      }),
    );

    const [first, second] = await Promise.all([prepareEntry("game"), prepareEntry("game")]);

    expect(first).toBe(firstBundle);
    expect(second).toBe(firstBundle);
    expect(secondRelease).toHaveBeenCalledOnce();
    expect(firstRelease).not.toHaveBeenCalled();
    expect(getEmulatorSessionState().entries[0]?.blob).toBe(firstBundle);
  });

  it("closes every game and frees its stored files before a reset", () => {
    const dispose = vi.fn(async () => undefined);
    const releaseRom = vi.fn(async () => undefined);
    addEntry(entry({ artifact: { dispose, getBlob: async () => new Blob(["game"]) }, releaseRom, source: "apply" }));

    disposeAllEntries();

    expect(dispose).toHaveBeenCalledOnce();
    expect(releaseRom).toHaveBeenCalledOnce();
    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
    expect(getClosedGameName()).toBeNull();
  });

  it("restarts the loaded ROM when a new test save is staged", () => {
    const blob = new Blob(["rom"]);
    addEntry(entry({ blob, checksum: "a".repeat(40) }));

    restartCurrentGameWithSave("game");
    restartCurrentGameWithSave("game");

    expect(getEmulatorSessionState()).toMatchObject({
      currentGameId: "game",
      entries: [{ blob, savePreviewRevision: 2 }],
    });
  });

  it("clears the current Apply entry", () => {
    addEntry(entry({ id: "apply", source: "apply" }));

    clearApplyEntries();

    expect(getEmulatorSessionState()).toEqual({ currentGameId: null, entries: [] });
  });

  it("keeps the open game beside a finished Apply result until that result is opened", () => {
    const disposals: string[] = [];
    const offer = (fileName: string) =>
      offerApplyEntry({
        artifact: {
          dispose: async () => void disposals.push(fileName),
          getBlob: async () => new Blob(["patched"]),
        },
        checksum: "a".repeat(40),
        core: "tabstationtoo",
        fileName,
        sizeBytes: 3,
      });
    addEntry(entry({ releaseRom: async () => void disposals.push("game") }));
    offer("first.nes");
    offer("second.nes");
    expect(getEmulatorSessionState().currentGameId).toBe("game");
    // Only the newest result is kept.
    expect(getEmulatorSessionState().entries.map(({ fileName }) => fileName)).toEqual(["game.nes", "second.nes"]);
    expect(disposals).toEqual(["first.nes"]);
    expect(getApplyEntry("second.nes")).toBe(getApplyEntry());

    setCurrentGame(getApplyEntry()?.id ?? "");
    expect(getEmulatorSessionState().entries.map(({ fileName }) => fileName)).toEqual(["second.nes"]);
    expect(disposals).toEqual(["first.nes", "game"]);

    // Opened, it is the game being played, so the next result waits beside it.
    offer("second.nes");
    expect(getEmulatorSessionState().entries).toHaveLength(2);
    expect(getEmulatorSessionState().currentGameId).not.toBe(getApplyEntry()?.id);
    expect(disposals).toEqual(["first.nes", "game"]);
  });

  it("opens a finished Apply result when no game is open", () => {
    offerApplyEntry({ core: "nes", fileName: "patched.nes", sizeBytes: 3 });
    expect(getEmulatorSessionState().currentGameId).toBe(getApplyEntry()?.id);
    offerApplyEntry({ core: "nes", fileName: "again.nes", sizeBytes: 3 });
    expect(getEmulatorSessionState()).toMatchObject({
      currentGameId: getApplyEntry("again.nes")?.id,
      entries: [{ fileName: "again.nes" }],
    });
  });

  it("keeps a preview playing when a waiting Apply result of the same game is dropped", async () => {
    addEntry(entry({ checksum: "b".repeat(40) }));
    setEmulatorSavePreview("b".repeat(40), new Uint8Array([1, 2]));
    offerApplyEntry({ checksum: "b".repeat(40), core: "nes", fileName: "patched.nes", sizeBytes: 3 });
    offerApplyEntry({ core: "nes", fileName: "again.nes", sizeBytes: 3 });
    clearApplyEntries();

    expect(await askForSave("b".repeat(40))).toEqual(new Uint8Array([1, 2]));
    disposeEntry("game");
    configureEmulatorSaveStorage(false);
    onTestFinished(() => configureEmulatorSaveStorage(true));
    expect(await askForSave("b".repeat(40))).toBeNull();
  });

  it("retains the current local entry when Apply entries are cleared", () => {
    addEntry(entry({ id: "local" }));

    clearApplyEntries();

    expect(getEmulatorSessionState().entries.map(({ id }) => id)).toEqual(["local"]);
    expect(getEmulatorSessionState().currentGameId).toBe("local");
  });
});

it("releases a small archive whose expanded game is disc-sized", () => {
  addEntry(entry({ fileName: "Game.zip", sizeBytes: 3, expandedSizeBytes: 128 * 1024 * 1024 + 1 }));
  releaseLargeEntries();
  expect(getEmulatorSessionState().entries).toEqual([]);
});

it("prepares a retained PBP using its returned bundle and expanded size", async () => {
  const bundle = new Blob(["zip"]);
  const expandedSizeBytes = 128 * 1024 * 1024 + 1;
  const release = vi.fn(async () => undefined);
  loadEmulatorRom.mockResolvedValueOnce({
    blob: bundle,
    checksum: "a".repeat(40),
    fileName: "Game.zip",
    expandedSizeBytes,
    release,
  });
  addEntry(
    entry({
      blob: undefined,
      artifact: { dispose: vi.fn(async () => undefined), getBlob: async () => new Blob(["PBP"]) },
      fileName: "Game.pbp",
    }),
  );
  expect(await prepareEntry("game")).toBe(bundle);
  expect(getEmulatorSessionState().entries[0]).toMatchObject({ blob: bundle, fileName: "Game.zip", expandedSizeBytes });
  // The bundle is read from storage, so it stays until the game is closed.
  expect(release).not.toHaveBeenCalled();
  releaseLargeEntries();
  expect(getEmulatorSessionState().entries).toEqual([]);
  expect(release).toHaveBeenCalledOnce();
});
