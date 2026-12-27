// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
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
import { attachPlayer, createMemoryIndexedDb } from "../emulator-player-fixture.ts";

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
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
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

/** A running game whose place can be taken; `take` stands in for the frame's own function. */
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it("offers Resume when the same ROM is added again, before the game starts", async () => {
    await saveEmulatorStopState({ data: new Uint8Array([5]), gameId: SHA1, gameName: SHA1, label: "game.sfc" });
    openView();
    expect(await screen.findByText("Your place is saved, and so is the in-game save.")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Start from the beginning" }));
    expect(await findFrame()).toBeTruthy();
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
    render(<PlayerTitleRow onOpenSaves={() => undefined} saveId={SHA1} system="SNES" title="game.sfc" />);
    await waitFor(() => expect(document.querySelector(".emulator-save-age")).toBeTruthy());
    expect(storage.reads.filter(({ store }) => store === "recent-saves")).toEqual([]);
  });
});
