// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  releaseLargeEntries,
  setMsu1Files,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
  importEmulatorSavePart,
  importPs2MemoryCard,
  listEmulatorSaves,
  PS2_MEMORY_CARD_ID,
  readEmulatorSave,
  setEmulatorSavePreview,
} from "../../../src/storage/browser/emulator-saves.ts";
import { attachPlayer, createMemoryIndexedDb } from "../emulator-player-fixture.ts";

const planPack = vi.hoisted(() => vi.fn());

vi.mock("../../../src/platform/browser/browser-msu1-api.ts", () => ({ planBrowserMsu1Pack: planPack }));
vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
}));

const SHA1 = "a".repeat(40);
const BLANK = [0xff, 0xff];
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
const openView = (saveStorage = true) =>
  render(
    <RomWeaverSettingsProvider settings={{ emulatorSaveStorageEnabled: saveStorage }}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
const store = (bytes: number[]) =>
  importEmulatorSavePart({ data: new Uint8Array(bytes), part: "sram", sha1: SHA1 }).then(() => undefined);
const stored = async (gameId = SHA1) => Array.from((await readEmulatorSave(gameId))?.sram ?? []);
const findFrame = async (fileName = "game.sfc") =>
  (await screen.findByTitle(`EmulatorJS test for ${fileName}`)) as HTMLIFrameElement;
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
const stop = () => fireEvent.click(screen.getByRole("button", { name: "Stop and unload game" }));

/** A game that is running with its stored save. */
const play = async () => {
  const frame = await findFrame();
  const player = attachPlayer(frame, BLANK);
  player.start();
  await settle();
  return { frame, player };
};

beforeEach(() => {
  storage = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", storage.factory);
  // happy-dom has no `window.origin`, which the save bridge checks on each message.
  vi.stubGlobal("origin", window.location.origin);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  // The fixture runs the player's bridge script, so the EmulatorJS loader stays out.
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
});

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  configureEmulatorSaveStorage(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the in-game save of a player that is removed", () => {
  it.each<{ leave: (view: ReturnType<typeof openView>) => void; name: string; sizeBytes?: number }>([
    { leave: stop, name: "Stop" },
    {
      leave: () => act(() => addEntry(entry({ checksum: "b".repeat(40), fileName: "next.sfc", id: "next" }))),
      name: "another ROM",
    },
    { leave: () => act(() => setMsu1Files("game", [new File(["pack"], "game.msu")])), name: "an MSU-1 pack" },
    { leave: () => act(() => releaseLargeEntries()), name: "a large run", sizeBytes: 200 * 1024 * 1024 },
    { leave: (view) => view.unmount(), name: "leaving the page" },
  ])("is stored on $name, and the frame goes at once", async ({ leave, sizeBytes = 4 }) => {
    planPack.mockReturnValue(new Promise(() => undefined));
    await store([1, 1]);
    addEntry(entry({ sizeBytes }));
    const view = openView();
    const { frame, player } = await play();
    expect(player.memory()).toEqual(new Uint8Array([1, 1]));

    player.saveInGame([2, 3]);
    leave(view);
    expect(frame.isConnected).toBe(false);
    await settle();
    expect(await stored()).toEqual([2, 3]);
  });

  it("is stored for a game that had no save, and only once it has one", async () => {
    addEntry(entry());
    openView();
    await play();
    stop();
    await settle();
    expect(await readEmulatorSave(SHA1)).toBeUndefined();

    act(() => addEntry(entry({ id: "again" })));
    (await play()).player.saveInGame([2, 3]);
    stop();
    await settle();
    expect(await readEmulatorSave(SHA1)).toMatchObject({ label: "game.sfc" });
    expect(await stored()).toEqual([2, 3]);
  });

  it("reaches the same game when it opens again before the write has finished", async () => {
    await store([1, 1]);
    addEntry(entry());
    openView();
    (await play()).player.saveInGame([2, 3]);
    storage.delayNextOpen(200);
    act(() => addEntry(entry({ id: "again" })));
    const { player } = await play();
    await waitFor(() => expect(player.memory()).toEqual(new Uint8Array([2, 3])));
  });

  it("keeps a PlayStation 2 card's last write", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    const card = (first: number) => new Uint8Array(8_650_752).fill(first, 0, 1);
    try {
      await importPs2MemoryCard(card(1));
      addEntry(entry({ core: "tabstationtoo", fileName: "game.iso" }));
      openView();
      const player = attachPlayer(await findFrame("game.iso"), [0]);
      player.start();
      await waitFor(() => expect(player.memory()[0]).toBe(1));
      player.saveInGame(card(2));
      stop();
      await waitFor(async () => expect((await readEmulatorSave(PS2_MEMORY_CARD_ID))?.sram?.[0]).toBe(2));
    } finally {
      delete document.documentElement.dataset.alphaToolsEnabled;
    }
  });
});

describe("a stored save when a player is removed", () => {
  const openGame = async (saveStorage = true) => {
    await store([7, 8]);
    addEntry(entry());
    openView(saveStorage);
  };

  it("stays when the game never started", async () => {
    await openGame();
    const frame = await findFrame();
    const player = attachPlayer(frame, BLANK);
    const write = vi.spyOn(player.gameManager, "saveSaveFiles");
    player.saveInGame([1, 2]);
    stop();
    expect(frame.isConnected).toBe(false);
    await settle();
    expect(write).not.toHaveBeenCalled();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays when the game has not loaded it yet", async () => {
    await openGame();
    const frame = await findFrame();
    const player = attachPlayer(frame, BLANK);
    // The page has answered with the save, but a busy core has not taken it.
    const answer = vi.spyOn(frame.contentWindow as Window, "postMessage").mockImplementation(() => undefined);
    player.start();
    await settle();
    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ kind: "load-sram" }), window.origin);
    player.saveInGame([1, 2]);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays, and Stop does not wait, when the player fails", async () => {
    await openGame();
    const { frame, player } = await play();
    vi.spyOn(player.gameManager, "saveSaveFiles").mockImplementation(() => {
      throw new Error("The core has crashed.");
    });
    stop();
    expect(frame.isConnected).toBe(false);
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays when the game played a preview", async () => {
    await openGame();
    setEmulatorSavePreview(SHA1, new Uint8Array([4, 5]));
    const { player } = await play();
    expect(player.memory()).toEqual(new Uint8Array([4, 5]));
    player.saveInGame([2, 3]);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it.each([true, false])("stays while save storage is off (on when the game opened: %s)", async (saveStorage) => {
    await openGame(saveStorage);
    (await play()).player.saveInGame([2, 3]);
    configureEmulatorSaveStorage(false);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it.each([
    { before: "a stored save", had: true },
    { before: "no stored save", had: false },
  ])("stays when it was imported while a game with $before ran", async ({ had }) => {
    if (had) await store([7, 8]);
    addEntry(entry());
    openView();
    (await play()).player.saveInGame([2, 3]);
    await store([5, 6]);
    stop();
    await settle();
    expect(await stored()).toEqual([5, 6]);
  });
});

describe("a save copied from another version while the game runs", () => {
  const ORIGINAL = "b".repeat(40);
  const copyOriginal = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Copy save from Imported save" }));
    await settle();
  };
  const openHack = async () => {
    await importEmulatorSavePart({ data: new Uint8Array([7, 8]), part: "sram", sha1: ORIGINAL });
    addEntry(entry({ sourceSha1: ORIGINAL }));
    openView();
    return play();
  };
  const formattedCard = () => {
    const card = new Uint8Array(128 * 1024);
    card.set([0x4d, 0x43]);
    for (let block = 1; block <= 15; block += 1) card[block * 128] = 0xa0;
    return card;
  };

  it("is not overwritten by the player that the copy replaces, whose own save is kept apart", async () => {
    (await openHack()).player.saveInGame([2, 3]);
    await copyOriginal();
    expect(await stored()).toEqual([7, 8]);
    expect(await stored(ORIGINAL)).toEqual([7, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([2, 3]);
    expect((await play()).player.memory()).toEqual(new Uint8Array([7, 8]));
  });

  it("leaves no conflicting copy of an empty memory card", async () => {
    (await openHack()).player.saveInGame(formattedCard());
    await copyOriginal();
    expect((await listEmulatorSaves()).map(({ gameId }) => gameId).sort()).toEqual([SHA1, ORIGINAL]);
    expect(await stored()).toEqual([7, 8]);
  });

  it("is offered for a game whose first save came from this session", async () => {
    const rom = new Uint8Array(0x200);
    rom.set(new TextEncoder().encode("AXVE"), 0xac);
    addEntry(entry({ blob: new Blob([rom]), core: "gba", fileName: "game.gba" }));
    openView();
    const frame = await findFrame("game.gba");
    const player = attachPlayer(frame, BLANK);
    player.start();
    await settle();
    player.saveInGame([2, 3]);
    rom[0] = 1;
    act(() =>
      addEntry(entry({ blob: new Blob([rom]), checksum: ORIGINAL, core: "gba", fileName: "hack.gba", id: "hack" })),
    );
    await screen.findByRole("button", { name: "Copy save from game.gba" });
  });
});
