// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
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
const openView = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));
const findFrame = async () => (await screen.findByTitle("EmulatorJS test for game.sfc")) as HTMLIFrameElement;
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
const play = async (take?: () => unknown) => {
  const frame = await findFrame();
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

  it("offers no Resume when the place cannot be written", async () => {
    failStopWrite.reason = new Error("full");
    openView();
    await play();
    pressStop();
    expect(await screen.findByText(/Your place could not be saved/)).toBeTruthy();
    expect(document.querySelector(".emulator-stopped")?.textContent).not.toContain("Resume");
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
});
