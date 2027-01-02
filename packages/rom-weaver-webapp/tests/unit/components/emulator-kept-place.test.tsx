// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  restartCurrentGameWithSave,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
  importEmulatorSavePart,
  keepEmulatorPlace,
  listEmulatorRecentSaves,
  readEmulatorEarlierPlace,
  readEmulatorSave,
  readEmulatorStopState,
  releaseEmulatorPlace,
} from "../../../src/storage/browser/emulator-saves.ts";
import { setEmulatorPlayerPreferences } from "../../../src/storage/browser/emulator-settings.ts";
import { attachPlayer, createMemoryIndexedDb, settle as settleTurns } from "../emulator-player-fixture.ts";

vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));

const SHA1 = "a".repeat(40);
/** More frames than a game runs before its place counts. */
const PLAYED = 700;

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
const view = (active = true, settings = {}) => (
  <RomWeaverSettingsProvider settings={settings}>
    <EmulatorTestView active={active} />
  </RomWeaverSettingsProvider>
);
const settle = () => act(() => settleTurns());
const place = async () => {
  const data = (await readEmulatorStopState(SHA1))?.data;
  return data && Array.from(data);
};

/** A running game. Its state is its frame number. */
const play = async (fileName = "game.sfc") => {
  const frame = (await screen.findByTitle(`EmulatorJS test for ${fileName}`)) as HTMLIFrameElement;
  const player = attachPlayer(frame, [0xff, 0xff]);
  player.start();
  await settle();
  const game = { frames: PLAYED, takes: 0 };
  const state = { gameLabel: fileName, gameName: SHA1, thumbnail: Promise.resolve(new Uint8Array([8])) };
  Object.assign(frame.contentWindow as Window, {
    EJS_emulator: { gameManager: { getFrameNum: () => game.frames } },
    __romWeaverGameStarted: true,
    __romWeaverPackStopState: undefined,
    __romWeaverTakeStopState: () => {
      game.takes += 1;
      return { ...state, data: new Uint8Array([game.frames & 0xff]) };
    },
  });
  return { frame, game, player, state };
};

const setHidden = (hidden: boolean) => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const resumeButton = () =>
  waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>(".emulator-stopped .btn.primary");
    expect(button?.textContent).toBe("Resume");
    return button as HTMLButtonElement;
  });
const openAgain = async () => {
  act(() => {
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  });
  await settle();
  act(() => addEntry(entry({ id: "again" })));
};

beforeEach(async () => {
  const storage = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", storage.factory);
  vi.stubGlobal("origin", window.location.origin);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
  await importEmulatorSavePart({ data: new Uint8Array([1, 9]), part: "sram", sha1: SHA1 });
  releaseEmulatorPlace(SHA1);
  addEntry(entry());
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  // The browser closes the connection that is held open for a page that leaves.
  const database = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("rom-weaver-emulator-saves", 6);
    request.onsuccess = () => resolve(request.result);
  });
  database.onclose?.(new Event("close"));
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  configureEmulatorSaveStorage(true);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("leaving a running game", () => {
  it.each([
    ["the page is hidden", () => setHidden(true)],
    ["the page closes", () => act(() => void window.dispatchEvent(new Event("pagehide")))],
  ])("keeps its place as %s, and the next visit offers to go back to it", async (_case, leave) => {
    render(view());
    const { game, player } = await play();
    player.saveInGame([2, 3]);
    leave();
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
    expect(Array.from((await readEmulatorSave(SHA1))?.sram ?? [])).toEqual([2, 3]);
    expect((await readEmulatorStopState(SHA1))?.isOutdated).toBe(false);
    expect(game.takes).toBe(1);

    await openAgain();
    const button = await resumeButton();
    expect(screen.getByRole("heading", { hidden: true, name: "Auto save" })).toBeTruthy();
    expect(screen.getByText(/^Last auto save: .+\.$/)).toBeTruthy();
    fireEvent.click(button);
    const next = await play();
    expect(Array.from(next.player.memory())).toEqual([PLAYED & 0xff]);
  });

  it("names the save after its game, not after the ID the player saves under", async () => {
    render(view());
    const { state } = await play();
    state.gameName = "ps2-memory-card";
    setHidden(true);
    await settle();
    expect((await readEmulatorSave(SHA1))?.gameName).toBe(SHA1);
  });

  it("keeps it when another workflow tab opens", async () => {
    const { rerender } = render(view());
    await play();
    rerender(view(false));
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
  });

  it("keeps it when another game takes over", async () => {
    render(view());
    await play();
    const other = "b".repeat(40);
    act(() => addEntry(entry({ checksum: other, fileName: "other.sfc", id: "other" })));
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
    expect(await readEmulatorStopState(other)).toBeUndefined();
  });

  it("keeps the last place of a game that crashes, and no later one", async () => {
    render(view());
    const { frame, game } = await play();
    setHidden(true);
    await settle();
    setHidden(false);
    game.frames += 50;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { gameId: SHA1, kind: "player-crashed", source: "rom-weaver-emulator" },
          origin: window.location.origin,
          source: frame.contentWindow,
        }),
      );
    });
    await settle();
    setHidden(true);
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
    // The game can go on from it, because nothing newer was saved since.
    expect((await readEmulatorStopState(SHA1))?.isOutdated).toBe(false);
  });

  it("takes a paused game's place only once", async () => {
    render(view());
    const { game } = await play();
    for (const hidden of [true, false, true]) setHidden(hidden);
    await settle();
    expect(game.takes).toBe(1);
    game.frames += 1;
    for (const hidden of [false, true]) setHidden(hidden);
    await settle();
    expect(game.takes).toBe(2);
  });

  it("keeps no place of a game that only just started", async () => {
    render(view());
    const { game } = await play();
    game.frames = 100;
    setHidden(true);
    await settle();
    expect(game.takes).toBe(0);
    expect(await place()).toBeUndefined();
  });

  it.each([
    ["the visitor turned it off", () => void setEmulatorPlayerPreferences({ autoSave: false }), {}],
    ["save storage is off", () => undefined, { emulatorSaveStorageEnabled: false }],
  ])("keeps no place while %s", async (_case, prepare, settings) => {
    prepare();
    render(view(true, settings));
    const { game } = await play();
    setHidden(true);
    await settle();
    expect(game.takes).toBe(0);
  });

  it.each([
    ["the page stays hidden", () => setHidden(true), () => setHidden(false)],
    [
      "another workflow tab stays open",
      (show: (active: boolean) => void) => show(false),
      (show: (active: boolean) => void) => show(true),
    ],
  ])("keeps a compressed place while %s", async (_case, leave, comeBack) => {
    const { rerender } = render(view());
    const show = (active: boolean) => rerender(view(active));
    const { frame, state } = await play();
    let isWanted: (() => boolean) | undefined;
    Object.assign(frame.contentWindow as Window, {
      __romWeaverPackStopState: (wanted: () => boolean) => {
        isWanted = wanted;
        return { ...state, data: Promise.resolve(new Uint8Array([7, 7])) };
      },
      __romWeaverTakeStopState: () => null,
    });
    leave(show);
    await settle();
    expect(isWanted?.()).toBe(true);
    expect(await place()).toEqual([7, 7]);
    comeBack(show);
    expect(isWanted?.()).toBe(false);
  });

  it("takes no large state on a phone, whose browser could close the page for it", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query === "(pointer: coarse)" }) as never);
    act(() => {
      disposeEntry("game");
      addEntry(entry({ core: "psp", fileName: "game.iso", id: "psp" }));
    });
    render(view());
    const { game } = await play("game.iso");
    setHidden(true);
    await settle();
    expect(game.takes).toBe(0);
  });

  it("takes one of a Nintendo 3DS game as the visitor leaves", async () => {
    act(() => {
      disposeEntry("game");
      addEntry(entry({ core: "3ds", fileName: "game.3ds", id: "3ds" }));
    });
    render(view());
    const { game } = await play("game.3ds");
    await settle();
    expect(game.takes).toBe(0);
    setHidden(true);
    await settle();
    expect(game.takes).toBe(1);
  });
});

describe("a game started over from its kept place", () => {
  it("leaves that place readable once it has one of its own", async () => {
    await keepEmulatorPlace({
      data: new Uint8Array([5]),
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      saveId: SHA1,
    });
    render(view());
    fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Start from the beginning" }));
    await play();
    setHidden(true);
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
    expect((await readEmulatorEarlierPlace(SHA1))?.data).toEqual(new Uint8Array([5]));
  });

  it("leaves that place readable when a resumed game starts again from boot", async () => {
    await keepEmulatorPlace({
      data: new Uint8Array([5]),
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      saveId: SHA1,
    });
    render(view());
    fireEvent.click(await resumeButton());
    await play();
    // As a loaded save file does. A retry and new settings also add a player that holds no state.
    act(() => restartCurrentGameWithSave(getEmulatorSessionState().currentGameId as string));
    await settle();
    await play();
    setHidden(true);
    await settle();
    expect(await place()).toEqual([PLAYED & 0xff]);
    expect((await readEmulatorEarlierPlace(SHA1))?.data).toEqual(new Uint8Array([5]));
  });

  it("replaces that place when it went on from it", async () => {
    await keepEmulatorPlace({
      data: new Uint8Array([5]),
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      saveId: SHA1,
    });
    render(view());
    fireEvent.click(await resumeButton());
    const { game } = await play();
    game.frames = 10;
    setHidden(true);
    await settle();
    expect(await place()).toEqual([10]);
    expect(await readEmulatorEarlierPlace(SHA1)).toBeUndefined();
  });
});

describe("the offer to go back", () => {
  it("says when the in-game save is newer, and when the emulator was updated", async () => {
    vi.stubGlobal("__EMULATORJS_BUILD__", "old");
    await keepEmulatorPlace({
      data: new Uint8Array([5]),
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      saveId: SHA1,
    });
    await importEmulatorSavePart({ data: new Uint8Array([3, 3]), part: "sram", sha1: SHA1 });
    vi.stubGlobal("__EMULATORJS_BUILD__", "new");
    render(view());
    await resumeButton();
    expect(screen.getByText(/Your in-game save is newer than this place/)).toBeTruthy();
    expect(screen.getByText(/The emulator was updated since then/)).toBeTruthy();
  });
});

describe("a running game", () => {
  /** Runs the page's own checks for this long, without the real wait. */
  const pass = async (ms: number) => {
    for (let at = 0; at < ms; at += 5000) {
      await act(async () => {
        vi.setSystemTime(Date.now() + 5000);
        for (const tick of ticks) tick();
      });
    }
    await settle();
  };
  let ticks: (() => void)[] = [];
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    ticks = [];
    const original = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((callback: () => void, ms: number) => {
      if (ms !== 5000) return original(callback, ms);
      ticks.push(callback);
      return 0;
    }) as never);
  });

  it("has its place kept about once a minute, with its picture", async () => {
    render(view());
    const { game } = await play();
    await pass(5000);
    expect(game.takes).toBe(1);
    expect(await readEmulatorStopState(SHA1)).toMatchObject({ thumbnail: new Uint8Array([8]) });
    game.frames += 1;
    await pass(50_000);
    expect(game.takes).toBe(1);
    await pass(10_000);
    expect(game.takes).toBe(2);
  });

  it("lists no recent save at a timed auto save, and lists it as the visitor leaves", async () => {
    render(view());
    const { game, player } = await play();
    const listed = async () => (await listEmulatorRecentSaves(SHA1)).map(({ data }) => Array.from(data));
    player.saveInGame([4, 5]);
    await pass(5000);
    expect(game.takes).toBe(1);
    expect(Array.from((await readEmulatorSave(SHA1))?.sram ?? [])).toEqual([4, 5]);
    expect(await listed()).not.toContainEqual([4, 5]);
    game.frames += 1;
    setHidden(true);
    await settle();
    expect(await listed()).toContainEqual([4, 5]);
  });

  it("has it kept as often as the visitor chose", async () => {
    setEmulatorPlayerPreferences({ autoSaveMinutes: 5 });
    render(view());
    const { game, player } = await play();
    await pass(5000);
    game.frames += 1;
    await pass(290_000);
    expect(game.takes).toBe(1);
    await pass(10_000);
    expect(game.takes).toBe(2);
    // An in-game save still makes the next one come soon.
    game.frames += 1;
    player.saveInGame([4, 5]);
    player.check();
    await settle();
    await pass(20_000);
    expect(game.takes).toBe(3);
  });

  it("has it kept sooner once it saves inside the game", async () => {
    render(view());
    const { game, player } = await play();
    await pass(5000);
    game.frames += 1;
    player.saveInGame([4, 5]);
    player.check();
    await settle();
    expect((await readEmulatorStopState(SHA1))?.isOutdated).toBe(true);
    await pass(20_000);
    expect(game.takes).toBe(2);
    expect((await readEmulatorStopState(SHA1))?.isOutdated).toBe(false);
  });

  it.each([
    ["gives no state", 0, "no state"],
    ["takes long over one", 100, undefined],
  ])("is left alone once its core %s", async (_case, haltMs, failure) => {
    render(view());
    const { frame, game, state } = await play();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    (frame.contentWindow as Window & Record<string, unknown>).__romWeaverTakeStopState = () => {
      game.takes += 1;
      game.frames += 1;
      now += haltMs;
      if (failure) throw new Error(failure);
      return { ...state, data: new Uint8Array([1]) };
    };
    await pass(150_000);
    expect(game.takes).toBe(1);
    // It is still asked as the visitor leaves.
    setHidden(true);
    expect(game.takes).toBe(2);
  });
});
