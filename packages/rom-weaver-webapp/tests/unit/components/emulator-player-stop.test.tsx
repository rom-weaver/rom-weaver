// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  finishMsu1Pack,
  getEmulatorSessionState,
  restartCurrentGameWithSave,
  setMsu1Files,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { publishSaveSyncNotice } from "../../../src/lib/remote/save-sync-state.ts";
import { useStoppedGame } from "../../../src/public/react/emulator-stopped-game.ts";
import { usePlayerToast } from "../../../src/public/react/emulator-player-toast.tsx";
import { usePlayerSaves } from "../../../src/public/react/emulator-player-saves.ts";
import { PlayerTitleRow } from "../../../src/public/react/emulator-player-title.tsx";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  addEmulatorRecentSave,
  configureEmulatorSaveStorage,
  deleteEmulatorSave,
  importEmulatorSavePart,
  readEmulatorSave,
  readEmulatorStopState,
  saveEmulatorStopState,
} from "../../../src/storage/browser/emulator-saves.ts";
import { setEmulatorOption, setEmulatorPlayerPreferences } from "../../../src/storage/browser/emulator-settings.ts";
import { attachPlayer, createMemoryIndexedDb, settle as settleTurns } from "../emulator-player-fixture.ts";

const exportedSave = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../src/public/react/emulator-download.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/emulator-download.ts")>()),
  exportSaveBytes: exportedSave,
}));
// The real conversion runs in the WASM worker.
vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({
  convertSaves: async ({ files }: { files: File[] }) => ({ files, warnings: [] }),
}));
const failStopWrite = vi.hoisted(() => ({ reason: undefined as Error | undefined }));
vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
  saveEmulatorStopState: async (update: Parameters<typeof saveEmulatorStopState>[0]) => {
    if (failStopWrite.reason) throw failStopWrite.reason;
    const saves = await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>();
    return saves.saveEmulatorStopState(update);
  },
}));

const SHA1 = "a".repeat(40);
let storage: ReturnType<typeof createMemoryIndexedDb>;

const entry = (overrides: Partial<EmulatorSessionEntry> = {}): EmulatorSessionEntry => ({
  blob: new Blob(["game"]),
  checksum: SHA1,
  core: "snes",
  fileName: "game.sfc",
  id: "game",
  sizeBytes: 4,
  source: "local",
  ...overrides,
});
const view = (settings: { emulatorSaveStorageEnabled?: boolean } = {}) => (
  <RomWeaverSettingsProvider settings={settings}>
    <EmulatorTestView />
  </RomWeaverSettingsProvider>
);
const openView = (settings?: Parameters<typeof view>[0]) => render(view(settings));
const settle = () => act(() => settleTurns());
const findFrame = async (fileName = "game.sfc") =>
  (await screen.findByTitle(`EmulatorJS test for ${fileName}`)) as HTMLIFrameElement;
const pressStop = () => fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
/** The Resume on the stopped view; the bar has one too. */
const findResume = () =>
  waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>(".emulator-stopped .btn.primary");
    expect(button?.textContent).toBe("Resume");
    return button as HTMLButtonElement;
  });
const storedSave = async () => Array.from((await readEmulatorSave(SHA1))?.sram ?? []);

/** A running game whose place can be taken. `take` stands in for the frame's own function. */
const play = async (take?: () => unknown, fileName?: string) => {
  const frame = await findFrame(fileName);
  const player = attachPlayer(frame, [0xff, 0xff]);
  player.start();
  await settle();
  const frameWindow = frame.contentWindow as Window & Record<string, unknown>;
  frameWindow.__romWeaverGameStarted = true;
  frameWindow.__romWeaverTakeStopState =
    take ??
    (() => ({
      data: new Uint8Array([5, 6, 7]),
      gameLabel: "game.sfc",
      gameName: SHA1,
      thumbnail: Promise.resolve(undefined),
    }));
  return { frame, player };
};

beforeEach(async () => {
  exportedSave.mockClear();
  storage = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", storage.factory);
  vi.stubGlobal("origin", window.location.origin);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
  await importEmulatorSavePart({ data: new Uint8Array([1, 9]), part: "sram", sha1: SHA1 });
  addEntry(entry());
});

afterEach(() => {
  failStopWrite.reason = undefined;
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  configureEmulatorSaveStorage(true);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("exports", () => {
  it.each([
    ["ngp", "asteroids.ngp", "asteroids.flash"],
    ["snes", "game.sfc", "game.srm"],
  ])("names a %s save with the extension its core reads", async (core, fileName, expected) => {
    const context = {
      core,
      fileName,
      frameRef: { current: null },
      onFailed: vi.fn(),
      onRestartWithSave: vi.fn(),
      resumeWith: vi.fn(),
      saveId: SHA1,
      showToast: vi.fn(),
    };
    const { result } = renderHook(() => usePlayerSaves(context), {
      wrapper: ({ children }) => <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>,
    });
    const bytes = new Uint8Array([1, 2, 3]);
    result.current.exportBytes(bytes);
    expect(exportedSave).toHaveBeenCalledWith(bytes, expected);
  });
});

const tellPage = (frame: HTMLIFrameElement, kind: string, details: Record<string, unknown> = {}) =>
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { ...details, gameId: SHA1, kind, source: "rom-weaver-emulator" },
        origin: window.location.origin,
        source: frame.contentWindow,
      }),
    );
  });
/** The player of `frame` says that it could not load the stored save. */
const failSaveLoad = (frame: HTMLIFrameElement) => tellPage(frame, "sram-load-failed");
const findSaveFailure = () => screen.queryByText(/EmulatorJS could not load the save bytes/);

describe("a save that failed to load", () => {
  it("is not reported for the player that Stop restarts, which reports its own failure", async () => {
    openView();
    const { frame } = await play();
    failSaveLoad(frame);
    await settle();
    expect(findSaveFailure()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Dismiss" }));
    expect(findSaveFailure()).toBeNull();

    pressStop();
    await settle();
    fireEvent.click(await findResume());
    const next = await findFrame();
    expect(findSaveFailure()).toBeNull();

    failSaveLoad(next);
    expect(findSaveFailure()).toBeTruthy();
  });

  it("is not reported after the same ROM is loaded again", async () => {
    openView();
    const { frame } = await play();
    failSaveLoad(frame);
    expect(findSaveFailure()).toBeTruthy();

    act(() => disposeEntry("game"));
    act(() => {
      addEntry(entry({ id: "game-again" }));
    });
    await waitFor(async () => expect(await findFrame()).not.toBe(frame));
    expect(findSaveFailure()).toBeNull();
  });
});

describe("Stop", () => {
  it("removes the player only after the last save and the place are stored, then resumes there", async () => {
    let finishPicture: (picture: undefined) => void = () => undefined;
    openView();
    const { frame, player } = await play(() => ({
      data: new Uint8Array([5, 6, 7]),
      gameLabel: "game.sfc",
      gameName: SHA1,
      thumbnail: new Promise((resolve) => (finishPicture = resolve)),
    }));
    player.saveInGame([2, 3]);
    pressStop();
    await settle();
    // Still waiting for the picture.
    expect(frame.isConnected).toBe(true);
    expect(screen.queryByRole("button", { hidden: true, name: "Start from the beginning" })).toBeNull();

    await act(async () => finishPicture(undefined));
    await settle();
    expect(frame.isConnected).toBe(false);
    expect(await storedSave()).toEqual([2, 3]);
    expect(Array.from((await readEmulatorStopState(SHA1))?.data ?? [])).toEqual([5, 6, 7]);
    // The ROM stays, so Resume needs no new file.
    expect(getEmulatorSessionState().entries).toHaveLength(1);

    fireEvent.click(await findResume());
    const next = await findFrame();
    const nextPlayer = attachPlayer(next, [0xff, 0xff]);
    nextPlayer.start();
    await settle();
    expect(Array.from(nextPlayer.memory())).toEqual([5, 6, 7]);
  });

  it("still resumes from this page when the place cannot be written", async () => {
    failStopWrite.reason = new Error("full");
    openView();
    const { player } = await play();
    player.saveInGame([5, 6, 7]);
    pressStop();
    expect(await screen.findByText(/Your place could not be saved/)).toBeTruthy();
    expect(screen.getByText("You can still resume until you close this page.")).toBeTruthy();
    fireEvent.click(await findResume());
    const nextPlayer = attachPlayer(await findFrame(), [0xff, 0xff]);
    nextPlayer.start();
    await settle();
    expect(Array.from(nextPlayer.memory())).toEqual([5, 6, 7]);
  });

  it("says that the place could not be saved, and keeps the in-game save", async () => {
    openView();
    const { frame, player } = await play(() => {
      throw new Error("no state");
    });
    player.saveInGame([2, 3]);
    pressStop();
    expect(await screen.findByText(/Your place could not be saved/)).toBeTruthy();
    expect(frame.isConnected).toBe(false);
    expect(await storedSave()).toEqual([2, 3]);
    expect(document.querySelector(".emulator-stopped")?.textContent).not.toContain("Resume");
    expect(screen.getByRole("button", { hidden: true, name: "Start from the beginning" })).toBeTruthy();
  });

  it.each([
    [
      "written",
      () => {
        failStopWrite.reason = new Error("full");
        return undefined;
      },
    ],
    [
      "taken",
      () => () => {
        throw new Error("no state");
      },
    ],
  ])("marks the earlier place outdated when a new one cannot be %s", async (_case, fail) => {
    await saveEmulatorStopState({ data: new Uint8Array([9]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    openView();
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Start from the beginning" }));
    const { player } = await play(fail());
    player.saveInGame([2, 3]);
    pressStop();
    expect(await screen.findByText(/Your place could not be saved/)).toBeTruthy();
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
  });

  it("marks the earlier place outdated when the in-game save cannot be stored", async () => {
    await saveEmulatorStopState({ data: new Uint8Array([9]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    openView();
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Start from the beginning" }));
    const { frame, player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    expect(await screen.findByText("The game is still running.")).toBeTruthy();
    storage.failOpens(1);
    pressStop();
    await waitFor(() => expect(frame.isConnected).toBe(false));
    expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true);
  });

  describe("after a crash of a game that was resumed", () => {
    const crashResumedGame = async () => {
      await saveEmulatorStopState({ data: new Uint8Array([9]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
      openView();
      fireEvent.click(await findResume());
      const { frame } = await play();
      (frame.contentWindow as Window & Record<string, unknown>).__romWeaverGameStarted = false;
      tellPage(frame, "player-crashed");
      await waitFor(async () => expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBe(true));
      return frame;
    };

    it("closes the game", async () => {
      await crashResumedGame();
      pressStop();
      await waitFor(() => expect(getEmulatorSessionState().entries).toEqual([]));
    });

    it("does not go back to the place it left when Stop is pressed while it starts again", async () => {
      const crashed = await crashResumedGame();
      fireEvent.click(screen.getByRole("button", { hidden: true, name: "Start again" }));
      await waitFor(async () => expect(await findFrame()).not.toBe(crashed));
      pressStop();
      await waitFor(() => expect(getEmulatorSessionState().entries).toEqual([]));
    });
  });

  describe("while a fresh player of a game that was resumed loads", () => {
    const restartFromMenu = (frame: HTMLIFrameElement) => {
      tellPage(frame, "player-state", { state: { canSaveState: true, disc: 0, discCount: 1, rewind: false } });
      fireEvent.click(screen.getByRole("button", { hidden: true, name: "Menu" }));
      act(() => {
        setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "enabled" });
      });
      fireEvent.click(screen.getByRole("button", { hidden: true, name: "Restart to apply" }));
    };
    const addMsu1Pack = () => {
      const files = [new File(["track"], "game-1.pcm")];
      const pack = {
        dispose: async () => undefined,
        plan: {
          bad_tracks: [],
          files: [],
          ignored: [],
          missing_tracks: [],
          name: "game",
          output: "game",
          pack_name: "game",
          skipped: [],
        },
        sources: [],
      };
      act(() => {
        setMsu1Files("game", files);
        finishMsu1Pack("game", files, pack);
      });
    };
    const resumeAndReplacePlayer = async (
      replace: (frame: HTMLIFrameElement) => void,
      { hasReachedPlace }: { hasReachedPlace: boolean },
    ) => {
      fireEvent.click(await findResume());
      const { frame } = await play();
      const frameWindow = frame.contentWindow as Window & Record<string, unknown>;
      frameWindow.__romWeaverCanStop = () => hasReachedPlace;
      replace(frame);
      await waitFor(async () => expect(await findFrame()).not.toBe(frame));
    };
    const replaceResumedPlayer = async (
      replace: (frame: HTMLIFrameElement) => void,
      { hasReachedPlace }: { hasReachedPlace: boolean },
    ) => {
      await saveEmulatorStopState({ data: new Uint8Array([9]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
      openView();
      await resumeAndReplacePlayer(replace, { hasReachedPlace });
    };

    it.each([
      ["the menu restarted it", restartFromMenu],
      ["it got an MSU-1 pack", addMsu1Pack],
    ])("Stop does not go back to the place the game ran on from when %s", async (_case, replace) => {
      await replaceResumedPlayer(replace, { hasReachedPlace: true });
      // The open menu has a Stop too.
      fireEvent.click(screen.getAllByRole("button", { hidden: true, name: "Stop" })[0] as HTMLElement);
      await waitFor(() => expect(getEmulatorSessionState().entries).toEqual([]));
    });

    it("Stop goes back to the place that the replaced player had not reached yet", async () => {
      await replaceResumedPlayer(addMsu1Pack, { hasReachedPlace: false });
      pressStop();
      await findResume();
    });

    it("Stop goes back to a place that only this page holds", async () => {
      openView({ emulatorSaveStorageEnabled: false });
      await play();
      pressStop();
      await resumeAndReplacePlayer(addMsu1Pack, { hasReachedPlace: true });
      pressStop();
      await findResume();
    });
  });

  describe("on PlayStation 2, where all games share one memory card", () => {
    const CARD = "ps2-memory-card";
    /** Stops a game whose core saves states in its own way. */
    const stopPs2 = async (place: unknown) => {
      act(() => addEntry(entry({ core: "tabstationtoo", fileName: "game.iso", id: "ps2" })));
      openView();
      const { frame } = await play(() => null, "game.iso");
      Object.assign(frame.contentWindow as Window, {
        EJS_emulator: { gameManager: { supportsStates: () => false } },
        __romWeaverOwnStates: {},
        __romWeaverPackStopState: () => place,
      });
      pressStop();
      await waitFor(() => expect(frame.isConnected).toBe(false));
    };

    it("keeps the place under the disc, not under the card", async () => {
      await stopPs2({
        data: Promise.resolve(new Uint8Array([5, 6])),
        gameLabel: "game.iso",
        gameName: CARD,
        thumbnail: Promise.resolve(undefined),
      });
      expect(await findResume()).toBeTruthy();
      expect(await readEmulatorStopState(SHA1)).toMatchObject({ data: new Uint8Array([5, 6]) });
      expect((await readEmulatorSave(SHA1))?.gameName).not.toBe(CARD);
      expect((await readEmulatorSave(CARD))?.stop).toBeUndefined();
    });

    it("does not say that the system keeps no places when the core was not ready for one", async () => {
      await stopPs2(null);
      await waitFor(() => expect(document.querySelector(".emulator-stopped")).toBeTruthy());
      expect(screen.queryByText(/This system cannot save your place/)).toBeNull();
    });
  });

  it("keeps the game running when its in-game save cannot be stored, until Stop is pressed again", async () => {
    openView();
    const { frame, player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    expect(await screen.findByText("The game is still running.")).toBeTruthy();
    expect(frame.isConnected).toBe(true);
    pressStop();
    await waitFor(() => expect(frame.isConnected).toBe(false));
  });

  it("shows a still picture and says that it saves while the place takes a while", async () => {
    let endPlace: (place: Uint8Array) => void = () => undefined;
    openView();
    const { frame } = await play(() => null);
    Object.assign(frame.contentWindow as Window, {
      __romWeaverPackStopState: () => ({
        data: new Promise((resolve) => (endPlace = resolve)),
        gameLabel: "game.sfc",
        gameName: SHA1,
        thumbnail: Promise.resolve(new Uint8Array([1])),
      }),
    });
    expect(screen.queryByText("Saving your place")).toBeNull();
    pressStop();
    await settle();
    expect(document.querySelector(".emulator-saving[role=status]")?.textContent).toContain("Saving your place");
    expect(document.querySelector(".emulator-saving > img")).toBeTruthy();
    expect(frame.isConnected).toBe(true);
    endPlace(new Uint8Array([5]));
    expect(await findResume()).toBeTruthy();
    expect(document.querySelector(".emulator-saving")).toBeNull();
  });

  describe("when another game replaces one that still compresses its place", () => {
    /** Leaves the first game's Stop waiting, and plays the next game. */
    const replaceStoppingGame = async () => {
      let failPlace: (reason: Error) => void = () => undefined;
      const place = new Promise((_, reject) => (failPlace = reject));
      openView();
      const { frame } = await play(() => null);
      Object.assign(frame.contentWindow as Window, {
        __romWeaverPackStopState: () => ({
          data: place,
          gameLabel: "game.sfc",
          gameName: SHA1,
          thumbnail: Promise.resolve(undefined),
        }),
      });
      pressStop();
      await settle();
      act(() => addEntry(entry({ checksum: "b".repeat(40), fileName: "next.sfc", id: "next" })));
      const next = await play(undefined, "next.sfc");
      return { endFirstStop: () => act(async () => failPlace(new Error("The player is gone."))), next };
    };

    it("leaves a place stored after that Stop as current", async () => {
      const { endFirstStop } = await replaceStoppingGame();
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
      await saveEmulatorStopState({ data: new Uint8Array([9]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
      await endFirstStop();
      await settle();
      expect((await readEmulatorSave(SHA1))?.stop?.outdated).toBeUndefined();
    });

    it("stops the next game at once", async () => {
      const { next } = await replaceStoppingGame();
      expect(document.querySelector(".emulator-saving")).toBeNull();
      pressStop();
      expect(await findResume()).toBeTruthy();
      expect(next.frame.isConnected).toBe(false);
    });

    it("still stops the next game on the second press after its in-game save could not be stored", async () => {
      const { endFirstStop, next } = await replaceStoppingGame();
      next.player.saveInGame([2, 3]);
      storage.failOpens(1);
      pressStop();
      expect(await screen.findByText("The game is still running.")).toBeTruthy();
      await endFirstStop();
      await settle();
      storage.failOpens(1);
      pressStop();
      await waitFor(() => expect(next.frame.isConnected).toBe(false));
    });
  });

  it("offers Resume when the same ROM is added again, before the game starts", async () => {
    await saveEmulatorStopState({ data: new Uint8Array([5]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    openView();
    expect(await screen.findByText("Your place is saved, and so is the in-game save.")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Start from the beginning" }));
    expect(await findFrame()).toBeTruthy();
  });

  it.each([
    {
      change: "a save state is imported",
      run: () => importEmulatorSavePart({ data: new Uint8Array([4]), part: "state", sha1: SHA1, slot: 2 }),
    },
    {
      change: "a save from the editor restarts the game",
      run: async () => restartCurrentGameWithSave("game"),
    },
    {
      change: "the same game is loaded again",
      run: async () => addEntry(entry({ id: "again" })),
    },
    {
      change: "a dropped save restarts the game",
      run: async () => {
        const input = document.querySelector('.emulator-test-view input[type="file"]') as HTMLInputElement;
        const files = [new File([new Uint8Array([4, 5])], "game.srm")];
        fireEvent.change(input, { target: { files } });
      },
    },
  ])("drops an Undo from before $change", async ({ run }) => {
    openView();
    const { frame } = await play();
    act(() => {
      const state = { canSaveState: true, disc: 0, discCount: 1 };
      const data = { gameId: SHA1, kind: "player-state", source: "rom-weaver-emulator", state };
      window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow }));
    });
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Restart" }));
    const findUndo = () => screen.queryByRole("button", { hidden: true, name: "Undo" });
    expect(findUndo()).toBeTruthy();
    await act(async () => {
      await run();
    });
    await waitFor(() => expect(findUndo()).toBeNull());
  });

  it("keeps a failed sync on screen when the same game is loaded again", async () => {
    openView();
    await play();
    act(() => publishSaveSyncNotice({ kind: "error", messageId: "ui.saveSync.failed", saveId: SHA1 }));
    const findWarning = () => screen.queryByText("Could not sync with your server.");
    expect(findWarning()).toBeTruthy();
    await act(async () => addEntry(entry({ id: "again" })));
    expect(findWarning()).toBeTruthy();
    act(() => publishSaveSyncNotice(null));
  });

  it("applies restart-only settings on Start from the beginning after Stop", async () => {
    openView();
    const { frame } = await play();
    expect(frame.srcdoc).not.toContain('"rewindEnabled":"enabled"');

    pressStop();
    const startOver = await findStartOver();
    act(() => {
      setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "enabled" });
    });
    fireEvent.click(startOver);

    expect((await findFrame()).srcdoc).toContain('"rewindEnabled":"enabled"');
  });

  it("keeps a running player when save storage is turned on in Settings", async () => {
    const rendered = openView({ emulatorSaveStorageEnabled: false });
    const { frame } = await play();
    await saveEmulatorStopState({ data: new Uint8Array([5]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    rendered.rerender(view({ emulatorSaveStorageEnabled: true }));
    await settle();
    expect(frame.isConnected).toBe(true);
    expect(screen.queryByRole("button", { hidden: true, name: "Start from the beginning" })).toBeNull();
  });

  it.each([
    { leave: "is stopped before it starts", stops: true },
    { leave: "is replaced before it starts", stops: false },
  ])("gives no other game the place of a resumed game that $leave", async ({ stops }) => {
    openView();
    await play();
    pressStop();
    fireEvent.click(await findResume());
    await findFrame();
    if (stops) pressStop();
    await settle();
    act(() => addEntry(entry({ checksum: "b".repeat(40), fileName: "other.sfc", id: "other" })));
    const { player } = await play(undefined, "other.sfc");
    expect(Array.from(player.memory())).toEqual([0xff, 0xff]);
  });

  it.each([
    { paused: false, resumed: 1 },
    { paused: true, resumed: 0 },
  ])("leaves a game whose Stop failed as it was (paused: $paused)", async ({ paused, resumed }) => {
    openView();
    const { frame, player } = await play();
    const emulator = { pause: vi.fn(), paused, play: vi.fn() };
    (frame.contentWindow as Window & Record<string, unknown>).EJS_emulator = emulator;
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    await screen.findByText("The game is still running.");
    expect(emulator.play).toHaveBeenCalledTimes(resumed);
  });

  it("says after a second failed Stop that the in-game save was not stored", async () => {
    openView();
    const { frame, player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    await screen.findByText("The game is still running.");
    storage.failOpens(1);
    pressStop();
    expect(await screen.findByText("The in-game save could not be stored.")).toBeTruthy();
    expect(screen.getByText("You can still resume until you close this page.")).toBeTruthy();
    expect(await findResume()).toBeTruthy();
    expect(frame.isConnected).toBe(false);
    expect(screen.queryByText("The game is still running.")).toBeNull();
  });

  it("keeps the report that the game still runs while the player tries to store the save again", async () => {
    openView();
    const { player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    await screen.findByText("The game is still running.");
    storage.failOpens(1);
    player.saveInGame([2, 4]);
    player.check();
    await settle();
    expect(player.posted("save-sram").length).toBeGreaterThan(0);
    expect(screen.getByText("The game is still running.")).toBeTruthy();
  });

  it("removes the report that the game still runs once its save is stored after all", async () => {
    openView();
    const { player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    await screen.findByText("The game is still running.");
    player.check();
    await waitFor(() => expect(screen.queryByText("The game is still running.")).toBeNull());
    expect(await storedSave()).toEqual([2, 3]);
  });

  it("lists the running game's saves after they moved to a conflicting copy", async () => {
    openView();
    const { player } = await play();
    // A second copy of the storage module stands for another browser tab.
    vi.resetModules();
    const otherTab = await import("../../../src/storage/browser/emulator-saves.ts");
    await otherTab.importEmulatorSavePart({ data: new Uint8Array([8, 9]), part: "sram", sha1: SHA1 });
    player.saveInGame([2, 3]);
    player.check();
    await settle();
    expect(await storedSave()).toEqual([8, 9]);
    const context = {
      core: "snes",
      fileName: "game.sfc",
      frameRef: { current: null },
      onFailed: vi.fn(),
      onRestartWithSave: vi.fn(),
      resumeWith: vi.fn(),
      saveId: SHA1,
      showToast: vi.fn(),
    };
    const { result } = renderHook(() => usePlayerSaves(context), {
      wrapper: ({ children }) => <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>,
    });
    await waitFor(() => expect(Array.from(result.current.sram ?? [])).toEqual([2, 3]));
    player.check();
    const listed = () => result.current.recent.map((save) => Array.from(save.data));
    await waitFor(() => expect(listed()).toContainEqual([2, 3]));
    const older = result.current.recent.find((save) => save.data[0] === 1);
    if (!older) throw new Error("The copy lost the save it started from.");

    // Undo returns to the save that the game was running, not to the other tab's.
    await act(() => result.current.pick(older.data));
    expect(await storedSave()).toEqual([1, 9]);
    await act(async () => context.showToast.mock.lastCall?.[1]());
    await waitFor(async () => expect(await storedSave()).toEqual([2, 3]));

    await act(() => result.current.remove(older));
    await waitFor(() => expect(listed()).not.toContainEqual([1, 9]));
  });

  it("keeps the Undo of the older save that restarted the game", async () => {
    const context = {
      core: "snes",
      fileName: "game.sfc",
      frameRef: { current: null },
      onFailed: vi.fn(),
      onRestartWithSave: () => restartCurrentGameWithSave("game"),
      resumeWith: vi.fn(),
      saveId: SHA1,
    };
    const { result } = renderHook(
      () => {
        const toast = usePlayerToast(SHA1);
        return { saves: usePlayerSaves({ ...context, showToast: toast.showToast }), toast };
      },
      {
        wrapper: ({ children }) => <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>,
      },
    );
    await act(() => result.current.saves.pick(new Uint8Array([2, 3])));
    expect(getEmulatorSessionState().entries[0]?.savePreviewRevision).toBe(1);
    expect(result.current.toast.toast?.undo).toBeTruthy();
  });

  it("removes the report that the game still runs once a Stop succeeds", async () => {
    openView();
    const { frame, player } = await play();
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    pressStop();
    await screen.findByText("The game is still running.");
    pressStop();
    await waitFor(() => expect(frame.isConnected).toBe(false));
    expect(screen.queryByText("The game is still running.")).toBeNull();
  });

  it("speaks only of the place when the game has no in-game save", async () => {
    await deleteEmulatorSave(SHA1);
    openView();
    await play();
    pressStop();
    expect(await screen.findByText("Your place is saved.")).toBeTruthy();
  });

  it("speaks only of the place for a stored one whose game has no in-game save", async () => {
    await deleteEmulatorSave(SHA1);
    await saveEmulatorStopState({ data: new Uint8Array([5]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    openView();
    expect(await screen.findByText("Your place is saved.")).toBeTruthy();
  });

  it("reads no listed save for the age in the title row", async () => {
    await addEmulatorRecentSave(SHA1, { data: new Uint8Array([1, 9]), savedAt: Date.now() });
    storage.reads.length = 0;
    render(<PlayerTitleRow hasSaveList onOpenSaves={() => undefined} saveId={SHA1} system="SNES" title="game.sfc" />);
    await waitFor(() => expect(document.querySelector(".emulator-save-age")).toBeTruthy());
    expect(storage.reads.filter(({ store }) => store === "recent-saves")).toEqual([]);
  });
});

/** A stopped game whose place `take` gives, or has none to give. */
const stopGame = async (take?: () => unknown, settings?: Parameters<typeof view>[0]) => {
  openView(settings);
  const { player } = await play(take);
  player.saveInGame([2, 3]);
  pressStop();
  await findStartOver();
  // The stopped view takes the focus in an effect. That effect MUST run before a test moves the focus.
  await settle();
};
const findStartOver = () => screen.findByRole("button", { hidden: true, name: "Start from the beginning" });
const dialog = () => screen.queryByRole("dialog", { hidden: true, name: "Close this game?" });
const askToClose = async () => {
  pressStop();
  await settle();
  return dialog() as HTMLElement;
};
const pressInDialog = (name: string) => fireEvent.click(within(dialog() as HTMLElement).getByText(name));

describe("Stop on a stopped game", () => {
  it("closes the game once confirmed, and the same ROM offers Resume again", async () => {
    await stopGame();
    expect((await askToClose()).textContent).toContain("Your place stays saved.");
    pressInDialog("Close game");
    await settle();
    expect(getEmulatorSessionState().entries).toEqual([]);
    act(() => addEntry(entry({ id: "again" })));
    expect(await findResume()).toBeTruthy();
  });

  it.each(["Cancel", "Escape", "outside"])("keeps the stopped game on %s, with its Resume", async (way) => {
    await stopGame();
    const stopButton = screen.getByRole("button", { hidden: true, name: "Stop" });
    stopButton.focus();
    await askToClose();
    if (way === "Cancel") pressInDialog("Cancel");
    else if (way === "Escape") fireEvent.keyDown(document, { key: "Escape" });
    else fireEvent.click(document.querySelector(".rw-modal-backdrop") as HTMLElement);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(stopButton);
    expect(getEmulatorSessionState().entries).toHaveLength(1);
    fireEvent.click(await findResume());
    const next = attachPlayer(await findFrame(), [0xff, 0xff]);
    next.start();
    await settle();
    expect(Array.from(next.memory())).toEqual([5, 6, 7]);
  });

  it("says that a place only this page holds is lost", async () => {
    failStopWrite.reason = new Error("full");
    await stopGame();
    expect((await askToClose()).textContent).toContain("Only this page holds your place.");
  });

  it("promises no stored place once it has been deleted", async () => {
    await stopGame();
    await deleteEmulatorSave(SHA1);
    expect((await askToClose()).textContent).toContain("Only this page holds your place.");
  });

  it("says only that the game closes when there is no place to resume", async () => {
    await stopGame(() => null);
    const text = (await askToClose()).textContent;
    expect(text).toContain("The game closes.");
    expect(text).not.toContain("place");
  });

  it("asks from the menu's Stop row too, and keeps the menu", async () => {
    await stopGame();
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Menu" }));
    const panel = screen.getByRole("tabpanel", { hidden: true });
    fireEvent.click(within(panel).getByRole("button", { hidden: true, name: "Stop" }));
    await settle();
    pressInDialog("Cancel");
    expect(screen.queryByRole("tabpanel", { hidden: true })).toBeTruthy();
  });

  it("lets no dropped file reach the page behind the dialog", async () => {
    await stopGame();
    const dropped = vi.fn();
    document.addEventListener("drop", dropped);
    await askToClose();
    fireEvent.drop(document.querySelector(".rw-modal-card") as HTMLElement);
    expect(dropped).not.toHaveBeenCalled();
    document.removeEventListener("drop", dropped);
  });

  it("shows the dialog inside the fullscreen player, and leaves fullscreen on close", async () => {
    let full: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => full });
    const exitFullscreen = vi.fn(async () => {
      full = null;
    });
    Object.assign(document, { exitFullscreen });
    await stopGame();
    const shell = document.querySelector<HTMLElement>(".emulator-player-shell") as HTMLElement;
    shell.requestFullscreen = async () => undefined;
    full = shell;
    act(() => void document.dispatchEvent(new Event("fullscreenchange")));
    expect(shell.contains(await askToClose())).toBe(true);
    pressInDialog("Close game");
    expect(exitFullscreen).toHaveBeenCalledOnce();
    // The browser reports it after the player has gone.
    act(() => void document.dispatchEvent(new Event("fullscreenchange")));
    act(() => addEntry(entry({ id: "again" })));
    await findResume();
    expect(document.querySelector(".emulator-player-shell")?.className).not.toContain("is-fullscreen");
    Reflect.deleteProperty(document, "fullscreenElement");
  });

  it("asks nothing for a running game", async () => {
    openView();
    await play();
    pressStop();
    expect(dialog()).toBeNull();
    await findStartOver();
    expect(dialog()).toBeNull();
  });
});

describe("Stop with its auto save turned off", () => {
  const place = async () => Array.from((await readEmulatorStopState(SHA1))?.data ?? []);

  it("stores the in-game save alone, and offers the last auto save", async () => {
    setEmulatorPlayerPreferences({ stopSave: "no" });
    openView();
    const { player } = await play();
    await saveEmulatorStopState({ data: new Uint8Array([4, 4]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    player.saveInGame([2, 3]);
    pressStop();
    await findStartOver();
    expect(screen.getByText("This Stop was not auto saved. The in-game save is kept.")).toBeTruthy();
    expect(screen.getByText(/^Last auto save: /)).toBeTruthy();
    expect(screen.getByText(/Your in-game save is newer than this place/)).toBeTruthy();
    expect(await storedSave()).toEqual([2, 3]);
    expect(await place()).toEqual([4, 4]);
    fireEvent.click(await findResume());
    const next = attachPlayer(await findFrame(), [0xff, 0xff]);
    next.start();
    await settle();
    expect(Array.from(next.memory())).toEqual([4, 4]);
  });

  it("offers only the start when there is no auto save", async () => {
    setEmulatorPlayerPreferences({ stopSave: "no" });
    await stopGame();
    expect(document.querySelector(".emulator-stopped .btn.primary")?.textContent).toBe("Start from the beginning");
    expect(await storedSave()).toEqual([2, 3]);
    expect(await place()).toEqual([]);
  });
});

describe("Stop that asks about its auto save", () => {
  const question = () => screen.queryByRole("dialog", { hidden: true, name: "Auto save before you stop?" });
  const ask = async (emulator: Record<string, unknown> = {}) => {
    setEmulatorPlayerPreferences({ stopSave: "ask" });
    openView();
    const { frame } = await play();
    const game = { pause: vi.fn(), paused: false, play: vi.fn(), ...emulator };
    (frame.contentWindow as Window & Record<string, unknown>).EJS_emulator = game;
    pressStop();
    await settle();
    return game;
  };
  const answer = (name: string) => fireEvent.click(within(question() as HTMLElement).getByText(name));

  it.each([
    ["Auto save and stop", "Resume", "Your place is saved"],
    ["Stop without it", "Start from the beginning", "This Stop was not auto saved."],
  ])("pauses the game, and stops it on %s", async (button, main, text) => {
    const game = await ask();
    expect(game.pause).toHaveBeenCalledOnce();
    expect(document.querySelector(".emulator-stopped")).toBeNull();
    answer(button);
    await findStartOver();
    expect(document.querySelector(".emulator-stopped .btn.primary")?.textContent).toBe(main);
    expect(document.querySelector(".emulator-stopped")?.textContent).toContain(text);
    expect(question()).toBeNull();
  });

  it.each([
    ["goes on", false, 1],
    ["stays paused", true, 0],
  ])("a game %s on Cancel", async (_case, paused, plays) => {
    const game = await ask({ paused });
    answer("Cancel");
    await settle();
    expect(question()).toBeNull();
    expect(game.play).toHaveBeenCalledTimes(plays);
    expect(document.querySelector(".emulator-stopped")).toBeNull();
  });

  it("lets the game run on when its Stop fails after the answer", async () => {
    setEmulatorPlayerPreferences({ stopSave: "ask" });
    openView();
    const { frame, player } = await play();
    const game = {
      paused: false,
      pause: () => {
        game.paused = true;
      },
      play: () => {
        game.paused = false;
      },
    };
    (frame.contentWindow as Window & Record<string, unknown>).EJS_emulator = game;
    player.saveInGame([2, 3]);
    pressStop();
    await settle();
    storage.failOpens(1);
    answer("Auto save and stop");
    expect(await screen.findByText("The game is still running.")).toBeTruthy();
    expect(game.paused).toBe(false);
  });

  it("asks nothing when the core has no save states", async () => {
    await ask({ gameManager: { supportsStates: () => false } });
    expect(question()).toBeNull();
    await findStartOver();
  });
});

describe("a pending Resume", () => {
  it("goes back to the stopped view when Stop is pressed before the game is at its place again", async () => {
    openView({ emulatorSaveStorageEnabled: false });
    await play();
    pressStop();
    fireEvent.click(await findResume());
    await findFrame();
    pressStop();
    fireEvent.click(await findResume());
    // This time the player has started, but it has no place to give yet.
    await play(() => null);
    pressStop();
    fireEvent.click(await findResume());
    const next = attachPlayer(await findFrame(), [0xff, 0xff]);
    next.start();
    await settle();
    expect(Array.from(next.memory())).toEqual([5, 6, 7]);
  });

  it("stores the place when only the list of recent saves cannot be written", async () => {
    openView();
    const { player } = await play();
    player.saveInGame([2, 3]);
    player.check();
    await settle();
    storage.refuseWrites("recent-saves");
    pressStop();
    expect(await screen.findByText("Your place is saved, and so is the in-game save.")).toBeTruthy();
    expect(await storedSave()).toEqual([2, 3]);
  });

  it("gives way to a save chosen before the game starts", async () => {
    await stopGame();
    fireEvent.click(await findResume());
    await findFrame();
    await importEmulatorSavePart({ data: new Uint8Array([8, 8]), part: "sram", sha1: SHA1 });
    act(() => restartCurrentGameWithSave("game"));
    await settle();
    const next = attachPlayer(await findFrame(), [0xff, 0xff]);
    next.start();
    await settle();
    expect(Array.from(next.memory())).toEqual([8, 8]);
  });

  const options = {
    busy: false,
    checksum: SHA1,
    core: "snes",
    entryId: "game",
    frameRef: { current: null },
    onLeave: () => undefined,
    onStopFailed: () => undefined,
    onStopped: () => undefined,
    onUnload: () => undefined,
    saveId: SHA1,
    storageEnabled: false,
  };

  it("stays with a state whose save restarts the player, also from an older callback", () => {
    const hook = renderHook((revision) => useStoppedGame({ ...options, revision }), { initialProps: 0 });
    const older = hook.result.current.resumeWith;
    hook.rerender(1);
    act(() => older(new Uint8Array([4]), { restarts: true }));
    hook.rerender(2);
    expect(hook.result.current.takeResumeState("game")).toEqual(new Uint8Array([4]));
  });

  it("goes back to the stopped view when Stop follows the Undo of an earlier action at once", async () => {
    await saveEmulatorStopState({ data: new Uint8Array([5]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    const onUnload = vi.fn();
    const hook = renderHook(() => useStoppedGame({ ...options, onUnload, revision: 0, storageEnabled: true }));
    // An Undo keeps the function from before the Stop.
    const older = hook.result.current.resumeWith;
    await waitFor(() => expect(hook.result.current.stopped?.kind).toBe("saved"));
    act(() => older(new Uint8Array([4])));
    expect(hook.result.current.stopped).toBeUndefined();
    await act(() => hook.result.current.stop());
    expect(hook.result.current.stopped?.kind).toBe("saved");
    expect(onUnload).not.toHaveBeenCalled();
  });
});

describe("the title row", () => {
  it("shows no save age for a system without a list of saves", async () => {
    await addEmulatorRecentSave(SHA1, { data: new Uint8Array([1, 9]), savedAt: Date.now() });
    render(
      <PlayerTitleRow hasSaveList={false} onOpenSaves={() => undefined} saveId={SHA1} system="PSP" title="game.iso" />,
    );
    await settle();
    expect(document.querySelector(".emulator-save-age")).toBeNull();
  });
});
